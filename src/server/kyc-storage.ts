import "server-only";
import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { decryptKycDocument, encryptKycDocument } from "@/lib/kyc-document-crypto";

const storageKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getStoragePath(storageKey: string): string {
  if (!storageKeyPattern.test(storageKey)) {
    throw new Error("Invalid KYC document storage key.");
  }
  return path.join(process.cwd(), ".kyc-private", storageKey);
}

function getEncryptionKey(): string {
  const key = process.env.KYC_ENCRYPTION_KEY;
  if (!key) {
    throw new Error("KYC_ENCRYPTION_KEY is required for document storage.");
  }
  return key;
}

export async function writeKycDocument(
  storageKey: string,
  content: Uint8Array,
): Promise<void> {
  const filePath = getStoragePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await chmod(path.dirname(filePath), 0o700);
  const encrypted = encryptKycDocument(content, getEncryptionKey());
  await writeFile(filePath, encrypted, { flag: "wx", mode: 0o600 });
}

export async function readKycDocument(storageKey: string): Promise<Buffer> {
  const encrypted = await readFile(getStoragePath(storageKey));
  return decryptKycDocument(encrypted, getEncryptionKey());
}

export async function removeKycDocument(storageKey: string): Promise<void> {
  const filePath = getStoragePath(storageKey);
  await unlink(filePath);
}
