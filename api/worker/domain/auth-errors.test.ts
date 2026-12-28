import { describe, expect, it } from "vite-plus/test";

import {
  authErrorMessage,
  EMAIL_ALREADY_USED,
  EMAIL_REQUIRED,
  emailFieldError,
  INVALID_CREDENTIALS,
  SIGN_IN_FAILED,
  SIGN_UP_FAILED,
  TOO_MANY_ATTEMPTS,
} from "./auth-errors";
import { PASSWORD_TOO_SHORT } from "./password-rules";

describe("authErrorMessage", () => {
  it("keeps the Italian copy for every refusal", () => {
    expect(INVALID_CREDENTIALS).toBe("Email o password non corretti.");
    expect(EMAIL_ALREADY_USED).toBe(
      "Esiste già un account con questa email. Accedi oppure usa un altro indirizzo.",
    );
    expect(TOO_MANY_ATTEMPTS).toBe("Troppe richieste. Riprova tra qualche minuto.");
    expect(SIGN_IN_FAILED).toBe("Accesso non riuscito. Riprova più tardi.");
    expect(SIGN_UP_FAILED).toBe("Registrazione non riuscita. Riprova più tardi.");
  });

  it("translates a wrong email or password on sign-in", () => {
    const error = { status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" };

    expect(authErrorMessage(error, "signin")).toBe(INVALID_CREDENTIALS);
    expect(authErrorMessage({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: null }, "signin")).toBe(
      INVALID_CREDENTIALS,
    );
  });

  it("translates the other credential codes on sign-in", () => {
    for (const code of ["INVALID_PASSWORD", "USER_NOT_FOUND", "INVALID_EMAIL", "CREDENTIAL_ACCOUNT_NOT_FOUND"]) {
      expect(authErrorMessage({ status: 400, code, message: "Invalid password" }, "signin")).toBe(
        INVALID_CREDENTIALS,
      );
    }
  });

  it("uses the generic sign-in message for an unknown or missing code", () => {
    expect(authErrorMessage({ status: 500, code: "INTERNAL_SERVER_ERROR" }, "signin")).toBe(SIGN_IN_FAILED);
    expect(authErrorMessage({ status: 401 }, "signin")).toBe(SIGN_IN_FAILED);
  });

  it("explains an email that already has an account on sign-up", () => {
    for (const code of ["USER_ALREADY_EXISTS", "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"]) {
      expect(authErrorMessage({ status: 422, code }, "signup")).toBe(EMAIL_ALREADY_USED);
    }
  });

  it("shows the shared password floor message on sign-up", () => {
    expect(authErrorMessage({ status: 400, code: "PASSWORD_TOO_SHORT", message: "Password too short" }, "signup")).toBe(
      PASSWORD_TOO_SHORT,
    );
  });

  it("passes through the Italian allowlist refusal from worker/auth.ts", () => {
    const error = { status: 403, message: "Registrazione non consentita per questo indirizzo email." };

    expect(authErrorMessage(error, "signup")).toBe(error.message);
  });

  it("asks to wait on 429, in both modes", () => {
    expect(authErrorMessage({ status: 429, code: "TOO_MANY_REQUESTS" }, "signin")).toBe(TOO_MANY_ATTEMPTS);
    expect(authErrorMessage({ status: 429, code: "TOO_MANY_REQUESTS" }, "signup")).toBe(TOO_MANY_ATTEMPTS);
  });

  it("uses the generic sign-up message for anything else", () => {
    expect(authErrorMessage({ status: 500, code: "INTERNAL_SERVER_ERROR", message: "Boom" }, "signup")).toBe(
      SIGN_UP_FAILED,
    );
  });
});

describe("emailFieldError", () => {
  it("requires an email with an Italian message", () => {
    expect(EMAIL_REQUIRED).toBe("Inserisci la tua email.");
    expect(emailFieldError("")).toBe(EMAIL_REQUIRED);
    expect(emailFieldError("   ")).toBe(EMAIL_REQUIRED);
  });

  it("uses the member email rule for a malformed address", () => {
    expect(emailFieldError("non-una-email")).toBe("Email non valida.");
    expect(emailFieldError("a@b")).toBe("Email non valida.");
  });

  it("keeps the length limit message", () => {
    expect(emailFieldError(`${"a".repeat(155)}@example.com`)).toBe("Email: massimo 160 caratteri.");
  });

  it("accepts a valid email, with or without surrounding spaces", () => {
    expect(emailFieldError("qa@example.test")).toBeNull();
    expect(emailFieldError("  qa@example.test  ")).toBeNull();
  });
});
