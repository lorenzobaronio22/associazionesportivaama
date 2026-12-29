import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { sendEmail } from "./email";
import type { Env } from "./env";

/** Only the members `sendEmail` reads; `fetch` is stubbed, never the network. */
function env(overrides: Partial<Env> = {}): Env {
  return {
    APP_URL: "https://iam.example.com",
    EMAIL_FROM: "IAM <no-reply@mail.example.com>",
    RESEND_API_KEY: "re_test_key",
    ...overrides,
  } as Env;
}

function resendResponse(status = 200, body: unknown = { id: "1" }): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const MESSAGE = { to: "socio@example.com", subject: "Reimposta la password di Gest", text: "Apri il link." };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sendEmail", () => {
  it("captures reset mail locally without leaking a provider key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resendResponse());
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendEmail(env({
      APP_URL: "http://127.0.0.1:8787",
      LOCAL_API_ORIGIN: "http://127.0.0.1:8787",
      LOCAL_EMAIL_ORIGIN: "http://127.0.0.1:8790",
    }), MESSAGE)).toEqual({ delivered: true });
    expect(fetchMock.mock.calls[0][0]).toBe("http://127.0.0.1:8790/api/messages");
    expect(new Headers(fetchMock.mock.calls[0][1].headers).has("authorization")).toBe(false);
  });
  it("does not fall back to external mail when the local inbox is unconfigured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendEmail(env({
      APP_URL: "http://127.0.0.1:8787",
      LOCAL_API_ORIGIN: "http://127.0.0.1:8787",
    }), MESSAGE)).toEqual({ delivered: false, reason: "error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("posts the message to the Resend API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resendResponse());
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await sendEmail(env(), { ...MESSAGE, html: "<p>Apri il link.</p>" });

    expect(outcome).toEqual({ delivered: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer re_test_key",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      from: "IAM <no-reply@mail.example.com>",
      to: ["socio@example.com"],
      subject: "Reimposta la password di Gest",
      text: "Apri il link.",
      html: "<p>Apri il link.</p>",
    });
  });

  it("omits html when the message has none", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resendResponse());
    vi.stubGlobal("fetch", fetchMock);

    await sendEmail(env(), MESSAGE);

    const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
    expect(body).not.toHaveProperty("html");
  });

  it("reports an unconfigured local inbox without sending or logging personal data", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    const outcome = await sendEmail(env({ APP_URL: "http://127.0.0.1:5173" }), MESSAGE);

    expect(outcome).toEqual({ delivered: false, reason: "local" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(String(log.mock.calls[0]?.[0])).toContain("npm run dev:api");
    expect(String(log.mock.calls[0]?.[0])).not.toContain(MESSAGE.to);
    expect(String(log.mock.calls[0]?.[0])).not.toContain(MESSAGE.text);
  });

  it("reports a missing API key without throwing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    expect(await sendEmail(env({ RESEND_API_KEY: undefined }), MESSAGE)).toEqual({
      delivered: false,
      reason: "no-key",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(String(log.mock.calls[0]?.[0])).toContain("RESEND_API_KEY");
  });

  it("reports a Resend error response without throwing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      resendResponse(403, {
        statusCode: 403,
        name: "validation_error",
        message: "The example.com domain is not verified. Please, add and verify your domain on https://resend.com/domains",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await sendEmail(env(), MESSAGE)).toEqual({ delivered: false, reason: "error" });
    expect(String(error.mock.calls[0]?.[0])).toContain("HTTP 403");
    expect(String(error.mock.calls[0]?.[0])).not.toContain(MESSAGE.to);
    expect(String(error.mock.calls[0]?.[0])).not.toContain("domain is not verified");
  });

  it("reports a network failure without throwing", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await sendEmail(env(), MESSAGE)).toEqual({ delivered: false, reason: "error" });
    expect(String(error.mock.calls[0]?.[0])).toContain("invio non riuscito");
  });
});
