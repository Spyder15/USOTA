import type { PoolClient } from "pg";
import type { Connection, RowDataPacket } from "mysql2/promise";

const tables = ["user", "account", "twoFactor", "rateLimit", "session", "verification"] as const;

type Field = string | readonly [column: string, sourceField: string];
const identityFields: Record<"user" | "account" | "twoFactor" | "rateLimit", readonly Field[]> = {
  user: [
    "id", "name", "email", "emailVerified", "twoFactorEnabled", "image", "role",
    "referral_code", "referred_by_id", "account_status", "kyc_status", "phone",
    ["createdAt", "created_mysql"], ["updatedAt", "updated_mysql"],
  ],
  account: [
    "id", "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken",
    ["accessTokenExpiresAt", "access_expires_mysql"], ["refreshTokenExpiresAt", "refresh_expires_mysql"],
    "scope", "password", ["createdAt", "created_mysql"], ["updatedAt", "updated_mysql"],
  ],
  twoFactor: [
    "id", "secret", "backupCodes", "userId", "verified", "failedVerificationCount", ["lockedUntil", "locked_mysql"],
  ],
  rateLimit: ["id", "key", "count", "lastRequest"],
};

async function verifyCopiedRows(
  target: Connection,
  table: keyof typeof identityFields,
  sourceRows: Record<string, unknown>[],
) {
  const [counts] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
  if (counts[0].count !== sourceRows.length) throw new Error("Identity import verification failed.");
  const fields = identityFields[table];
  const selections = fields.map((field, index) => {
    const column = typeof field === "string" ? field : field[0];
    return typeof field === "string"
      ? `CAST(\`${column}\` AS CHAR CHARACTER SET utf8mb4) AS c${index}`
      : `DATE_FORMAT(\`${column}\`, '%Y-%m-%d %H:%i:%s.%f') AS c${index}`;
  });
  for (const source of sourceRows) {
    if (typeof source.id !== "string") throw new Error("Identity import verification failed.");
    const [rows] = await target.execute<RowDataPacket[]>(
      `SELECT ${selections.join(", ")} FROM \`${table}\` WHERE id = ?`,
      [source.id],
    );
    if (rows.length !== 1 || fields.some((field, index) => {
      const sourceField = typeof field === "string" ? field : field[1];
      const value = source[sourceField];
      const expected = value == null ? null : typeof value === "boolean" ? (value ? "1" : "0") : String(value);
      return rows[0][`c${index}`] !== expected;
    })) throw new Error("Identity import verification failed.");
  }
}

export async function transferMysqlIdentities(source: PoolClient, target: Connection) {
  const [modes] = await target.query<RowDataPacket[]>("SELECT @@SESSION.sql_mode AS mode");
  if (!String(modes[0].mode).split(",").some((mode) => mode === "STRICT_TRANS_TABLES" || mode === "STRICT_ALL_TABLES")) {
    throw new Error("Identity import requires strict MySQL SQL mode.");
  }
  const [engines] = await target.query<RowDataPacket[]>(
    "SELECT TABLE_NAME AS name, ENGINE AS engine FROM information_schema.tables WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?, ?, ?, ?, ?)",
    [...tables],
  );
  if (tables.some((table) => !engines.some((row) => row.name === table && row.engine === "InnoDB"))) {
    throw new Error("Identity import requires all target tables to use InnoDB.");
  }

  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const [features] = (await source.query<{ has_factor_table: boolean; has_factor_flag: boolean }>(`
      SELECT to_regclass('public."twoFactor"') IS NOT NULL AS has_factor_table,
        EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'user' AND column_name = 'twoFactorEnabled') AS has_factor_flag
    `)).rows;
    if (!features || features.has_factor_table !== features.has_factor_flag) {
      throw new Error("Identity source has an incomplete MFA schema.");
    }
    const users = await source.query(`
      SELECT *${features.has_factor_flag ? "" : ', false AS "twoFactorEnabled"'}, to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_mysql,
        to_char("updatedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS updated_mysql
      FROM public."user" ORDER BY id
    `);
    const accounts = await source.query(`
      SELECT *, to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_mysql,
        to_char("updatedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS updated_mysql,
        to_char("accessTokenExpiresAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS access_expires_mysql,
        to_char("refreshTokenExpiresAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS refresh_expires_mysql
      FROM public.account ORDER BY id
    `);
    const factors = features.has_factor_table
      ? await source.query(`
        SELECT *, to_char("lockedUntil" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS locked_mysql
        FROM public."twoFactor" ORDER BY id
      `)
      : { rows: [], rowCount: 0 };
    const limits = await source.query('SELECT * FROM public."rateLimit" ORDER BY id');

    await target.beginTransaction();
    try {
      for (const table of tables) {
        const [rows] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
        if (rows[0].count !== 0) throw new Error("Identity target must be empty.");
      }

      for (const user of users.rows) {
        await target.execute(
          "INSERT INTO `user` (id, name, email, emailVerified, twoFactorEnabled, image, role, referral_code, referred_by_id, account_status, kyc_status, phone, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)",
          [user.id, user.name, user.email, user.emailVerified, user.twoFactorEnabled, user.image, user.role, user.referral_code, user.account_status, user.kyc_status, user.phone, user.created_mysql, user.updated_mysql],
        );
      }
      for (const user of users.rows) {
        if (user.referred_by_id) {
          await target.execute("UPDATE `user` SET referred_by_id = ? WHERE id = ?", [user.referred_by_id, user.id]);
        }
      }
      for (const account of accounts.rows) {
        await target.execute(
          "INSERT INTO `account` (id, accountId, providerId, userId, accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt, scope, password, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [account.id, account.accountId, account.providerId, account.userId, account.accessToken, account.refreshToken, account.idToken, account.access_expires_mysql, account.refresh_expires_mysql, account.scope, account.password, account.created_mysql, account.updated_mysql],
        );
      }
      for (const factor of factors.rows) {
        await target.execute(
          "INSERT INTO `twoFactor` (id, secret, backupCodes, userId, verified, failedVerificationCount, lockedUntil) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [factor.id, factor.secret, factor.backupCodes, factor.userId, factor.verified, factor.failedVerificationCount, factor.locked_mysql],
        );
      }
      for (const limit of limits.rows) {
        await target.execute(
          "INSERT INTO `rateLimit` (id, `key`, count, lastRequest) VALUES (?, ?, ?, ?)",
          [limit.id, limit.key, limit.count, limit.lastRequest],
        );
      }

      await verifyCopiedRows(target, "user", users.rows);
      await verifyCopiedRows(target, "account", accounts.rows);
      await verifyCopiedRows(target, "twoFactor", factors.rows);
      await verifyCopiedRows(target, "rateLimit", limits.rows);
      for (const table of ["session", "verification"]) {
        const [rows] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
        if (rows[0].count !== 0) throw new Error("Identity import verification failed.");
      }

      await source.query("COMMIT");
      await target.commit();
    } catch (error) {
      await target.rollback().catch(() => undefined);
      throw error;
    }
    return { users: users.rowCount, accounts: accounts.rowCount, factors: factors.rowCount, limits: limits.rowCount };
  } catch (error) {
    await source.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
