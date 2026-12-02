import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "./email";
import type { Env } from "./env";

/** Only the members `sendEmail` reads; the binding is a stub, never the network. */
function env(overrides: Partial<Env> = {}): Env {
  return {
    APP_URL: "https://iam.example.com",
    EMAIL_FROM: "IAM <no-reply@mail.example.com>",
    ...overrides,
  } as Env;
}

function binding(send: ReturnType<typeof vi.fn>): SendEmail {
  return { send } as unknown as SendEmail;
}

const MESSAGE = { to: "socio@example.com", subject: "Reimposta la password di IAM", text: "Apri il link." };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendEmail", () => {
  it("hands the message to the send_email binding", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "1" });

    const outcome = await sendEmail(env({ EMAIL: binding(send) }), { ...MESSAGE, html: "<p>Apri il link.</p>" });

    expect(outcome).toEqual({ delivered: true });
    expect(send).toHaveBeenCalledWith({
      to: "socio@example.com",
      from: "IAM <no-reply@mail.example.com>",
      subject: "Reimposta la password di IAM",
      text: "Apri il link.",
      html: "<p>Apri il link.</p>",
    });
  });

  it("logs the body instead of sending from a local origin", async () => {
    const send = vi.fn();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    const outcome = await sendEmail(env({ APP_URL: "http://127.0.0.1:5173", EMAIL: binding(send) }), MESSAGE);

    expect(outcome).toEqual({ delivered: false, reason: "local" });
    expect(send).not.toHaveBeenCalled();
    expect(String(log.mock.calls[0]?.[0])).toContain("Apri il link.");
  });

  it("reports a missing binding without throwing", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    expect(await sendEmail(env(), MESSAGE)).toEqual({ delivered: false, reason: "no-binding" });
  });

  it("reports a binding failure without throwing", async () => {
    const send = vi.fn().mockRejectedValue(Object.assign(new Error("dominio non configurato"), { code: "E_SENDER_DOMAIN_NOT_AVAILABLE" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await sendEmail(env({ EMAIL: binding(send) }), MESSAGE)).toEqual({ delivered: false, reason: "error" });
    expect(String(error.mock.calls[0]?.[0])).toContain("E_SENDER_DOMAIN_NOT_AVAILABLE");
  });
});
