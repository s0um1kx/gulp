import { describe, expect, it } from "vitest";
import {
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  parseCookies,
  verifyPassword,
} from "./auth.ts";

describe("worker auth helpers", () => {
  it("hashes and verifies passwords with per-user salts", async () => {
    const { hashHex, saltHex } = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", hashHex, saltHex)).toBe(true);
    expect(await verifyPassword("wrong password", hashHex, saltHex)).toBe(false);
  });

  it("normalizes emails and parses session cookies", async () => {
    expect(isValidEmail(normalizeEmail("  User@Example.COM "))).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);

    const { token, tokenHash } = await generateSessionToken();
    expect(token).toHaveLength(64);
    expect(tokenHash).toHaveLength(64);
    expect(token).not.toBe(tokenHash);

    const cookie = buildSessionCookie(token, 3600, true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(parseCookies(`other=1; gulp_session=${token}`).gulp_session).toBe(token);
  });
});
