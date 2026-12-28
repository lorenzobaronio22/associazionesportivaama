import { describe, expect, it } from "vite-plus/test";

import { isPasswordLongEnough, PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT } from "./password-rules";

describe("password rules", () => {
  it("keeps the floor and the message in one place", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_TOO_SHORT).toBe("La password deve avere almeno 8 caratteri.");
  });

  it("accepts the password at the floor and rejects one character less", () => {
    expect(isPasswordLongEnough("12345678")).toBe(true);
    expect(isPasswordLongEnough("1234567")).toBe(false);
    expect(isPasswordLongEnough("")).toBe(false);
  });
});
