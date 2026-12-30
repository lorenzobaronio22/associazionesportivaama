import { isLocalAppUrl } from "./domain/access";
import type { Env } from "./env";
import { localEmailEndpoint } from "../src/local";
import { errorName, log, spanTraceparent, withSpan } from "../src/observability";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type SendOutcome =
  | { delivered: true }
  | { delivered: false; reason: "local" | "no-key" | "error" };

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/**
 * Sends through the Resend REST API with `RESEND_API_KEY`.
 *
 * The sending domain must be verified in Resend; the recipient can be any
 * address, because Resend has no destination allowlist. A failure is logged and
 * reported, never thrown: the caller is a password reset request that must
 * answer the same way whether or not the address exists, and whether or not
 * the mail actually left.
 */
export async function sendEmail(env: Env, message: OutgoingEmail, tracing?: Tracing): Promise<SendOutcome> {
  return await withSpan(tracing, "email.send", { "email.kind": "password_reset" }, async (span, trace) => {
    if (isLocalAppUrl(env.APP_URL) && !env.LOCAL_API_ORIGIN) {
      log("info", "email.skipped", {
        ...trace,
        reason: "local",
        message: "email non inviata: origine locale senza inbox; avvia npm run dev:api",
      });
      return { delivered: false, reason: "local" };
    }

    if (!env.RESEND_API_KEY && !env.LOCAL_API_ORIGIN) {
      log("info", "email.skipped", {
        ...trace,
        reason: "no-key",
        message: "email non inviata: secret RESEND_API_KEY assente",
      });
      return { delivered: false, reason: "no-key" };
    }

    try {
      const inbox = localEmailEndpoint(env);
      const traceparent = spanTraceparent(span);
      const response = await fetch(inbox ?? RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          ...(!inbox ? { Authorization: `Bearer ${env.RESEND_API_KEY}` } : {}),
          "Content-Type": "application/json",
          ...(traceparent ? { traceparent } : {}),
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      span?.setAttribute("http.response.status_code", response.status);

      if (!response.ok) {
        span?.setStatus({ code: "error" });
        log("error", "email.send_failed", {
          ...trace,
          reason: "http",
          http_status: response.status,
          message: `invio non riuscito (HTTP ${response.status}).`,
        });
        return { delivered: false, reason: "error" };
      }

      return { delivered: true };
    } catch (error) {
      span?.setStatus({ code: "error" });
      const detail = errorName(error);
      log("error", "email.send_failed", {
        ...trace,
        reason: "network",
        error_name: detail,
        message: `invio non riuscito (${detail}).`,
      });
      return { delivered: false, reason: "error" };
    }
  });
}
