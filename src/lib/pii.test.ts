import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptPii, encryptPii } from "./pii";

describe("encrypted profile data", () => {
  it("round-trips contact data without storing the plaintext", () => {
    const key = randomBytes(32).toString("base64");
    const phone = "+15551234567";
    const encrypted = encryptPii(phone, key);

    expect(encrypted).not.toContain(phone);
    expect(decryptPii(encrypted, key)).toBe(phone);
  });

  it("rejects tampered encrypted values and invalid keys", () => {
    const key = randomBytes(32).toString("base64");
    const encrypted = encryptPii("private value", key);
    const tampered = `${encrypted.slice(0, -2)}AA`;

    expect(() => decryptPii(tampered, key)).toThrow();
    expect(() => encryptPii("private value", "not-a-key")).toThrow();
  });
});
