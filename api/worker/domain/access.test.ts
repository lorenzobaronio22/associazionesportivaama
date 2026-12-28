import { describe, expect, it } from "vite-plus/test";
import type { Env } from "../env";
import { isSignupAllowed } from "./access";

/** Local sign-up policy only reads these two variables; nothing else is touched. */
function env(APP_URL: string, ALLOWED_EMAILS: string): Env {
  return { APP_URL, ALLOWED_EMAILS } as unknown as Env;
}

describe("isSignupAllowed", () => {
  it("accepts a listed address on the production origin", () => {
    expect(isSignupAllowed(env("https://iam.example.com", "lorenzo.baronio@gmail.com"), "lorenzo.baronio@gmail.com")).toBe(
      true,
    );
  });

  it("compares addresses case-insensitively after trimming", () => {
    expect(isSignupAllowed(env("https://iam.example.com", "lorenzo.baronio@gmail.com"), "  LORENZO.BARONIO@Gmail.com  ")).toBe(
      true,
    );
  });

  it("rejects an unlisted address", () => {
    expect(isSignupAllowed(env("https://iam.example.com", "lorenzo.baronio@gmail.com"), "altro@example.com")).toBe(false);
  });

  it("closes sign-up when the list is empty outside localhost", () => {
    expect(isSignupAllowed(env("https://iam.example.com", ""), "lorenzo.baronio@gmail.com")).toBe(false);
  });

  it.each(["http://localhost:5173", "http://127.0.0.1:8787"])(
    "keeps sign-up open locally on %s with an empty list",
    (APP_URL) => {
      expect(isSignupAllowed(env(APP_URL, ""), "chiunque@example.com")).toBe(true);
    },
  );

  it("treats a list of only separators as empty", () => {
    expect(() => isSignupAllowed(env("https://iam.example.com", " , "), "lorenzo.baronio@gmail.com")).not.toThrow();
    expect(isSignupAllowed(env("https://iam.example.com", " , "), "lorenzo.baronio@gmail.com")).toBe(false);
    expect(isSignupAllowed(env("http://localhost:5173", " , "), "chiunque@example.com")).toBe(true);
  });
});
