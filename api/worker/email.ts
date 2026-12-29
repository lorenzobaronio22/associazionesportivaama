import { isLocalAppUrl } from "./domain/access";
import type { Env } from "./env";
import { localEmailEndpoint } from "../src/local";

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

function logUndelivered(reason: string): void {
  console.log(`[email] non inviata (${reason}).`);
}

/**
 * Sends through the Resend REST API with `RESEND_API_KEY`.
 *
 * The sending domain must be verified in Resend; the recipient can be any
 * address, because Resend has no destination allowlist. A failure is logged and
 * reported, never thrown: the caller is a password reset request that must
 * answer the same way whether or not the address exists, and whether or not
 * the mail actually left.
 */
export async function sendEmail(env: Env, message: OutgoingEmail): Promise<SendOutcome> {
  if (isLocalAppUrl(env.APP_URL) && !env.LOCAL_API_ORIGIN) {
    logUndelivered("origine locale senza inbox: avvia npm run dev:api");
    return { delivered: false, reason: "local" };
  }

  if (!env.RESEND_API_KEY && !env.LOCAL_API_ORIGIN) {
    logUndelivered("secret RESEND_API_KEY assente");
    return { delivered: false, reason: "no-key" };
  }

  try {
    const inbox = localEmailEndpoint(env);
    const response = await fetch(inbox ?? RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        ...(!inbox ? { Authorization: `Bearer ${env.RESEND_API_KEY}` } : {}),
        "Content-Type": "application/json",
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

    if (!response.ok) {
      console.error(`[email] invio non riuscito (HTTP ${response.status}).`);
      return { delivered: false, reason: "error" };
    }

    return { delivered: true };
  } catch (error) {
    const detail = error instanceof Error ? error.name : "sconosciuto";
    console.error(`[email] invio non riuscito (${detail}).`);
    return { delivered: false, reason: "error" };
  }
}
