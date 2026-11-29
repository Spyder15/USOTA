import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptKycDocument,
  encryptKycDocument,
} from "./kyc-document-crypto";

describe("encrypted KYC documents", () => {
  it("encrypts document bytes and decrypts only with the correct key", () => {
    const key = randomBytes(32).toString("base64");
    const contents = Buffer.from("%PDF-synthetic test document");
    const envelope = encryptKycDocument(contents, key);

    expect(envelope.includes(contents)).toBe(false);
    expect(decryptKycDocument(envelope, key)).toEqual(contents);
    expect(() =>
      decryptKycDocument(envelope, randomBytes(32).toString("base64")),
    ).toThrow();
  });

  it("rejects malformed or truncated document envelopes", () => {
    const key = randomBytes(32).toString("base64");
    expect(() => decryptKycDocument(Buffer.from("invalid"), key)).toThrow();
  });
});
