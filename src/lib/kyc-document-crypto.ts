import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const HEADER = Buffer.from("USOTAKYC1");
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

function getEncryptionKey(encodedKey: string): Buffer {
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== KEY_LENGTH || key.toString("base64") !== encodedKey) {
    throw new Error("KYC_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
}

export function encryptKycDocument(
  content: Uint8Array,
  encodedKey: string,
): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(encodedKey), iv);
  const encrypted = Buffer.concat([cipher.update(content), cipher.final()]);
  return Buffer.concat([HEADER, iv, cipher.getAuthTag(), encrypted]);
}

export function decryptKycDocument(
  envelope: Uint8Array,
  encodedKey: string,
): Buffer {
  const buffer = Buffer.from(envelope);
  const minimumLength = HEADER.length + IV_LENGTH + TAG_LENGTH;
  if (buffer.length < minimumLength || !buffer.subarray(0, HEADER.length).equals(HEADER)) {
    throw new Error("KYC document envelope is invalid.");
  }

  const ivStart = HEADER.length;
  const tagStart = ivStart + IV_LENGTH;
  const encryptedStart = tagStart + TAG_LENGTH;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(encodedKey),
    buffer.subarray(ivStart, tagStart),
  );
  decipher.setAuthTag(buffer.subarray(tagStart, encryptedStart));
  return Buffer.concat([
    decipher.update(buffer.subarray(encryptedStart)),
    decipher.final(),
  ]);
}
