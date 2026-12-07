import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../password";

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const hash = await hashPassword("Kovács-Eszter-2026");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("Kovács-Eszter-2026", hash)).toBe(true);
    expect(await verifyPassword("kovács-eszter-2026", hash)).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashPassword("ugyanaz-a-jelszo")).not.toBe(await hashPassword("ugyanaz-a-jelszo"));
  });

  it("rejects malformed stored values", async () => {
    expect(await verifyPassword("x", "plain-text")).toBe(false);
  });
});
