import { isLocalAppUrl } from "./domain/access";
import type { Env } from "./env";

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
 * Prints the message instead of sending it. Local development needs the reset
 * link, and the only place it can appear is the `wrangler dev` terminal.
 */
function logUndelivered(reason: string, message: OutgoingEmail): void {
  console.log(`[email] non inviata (${reason}): ${message.subject} → ${message.to}\n${message.text}`);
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
  if (isLocalAppUrl(env.APP_URL)) {
    logUndelivered("origine locale", message);
    return { delivered: false, reason: "local" };
  }

  if (!env.RESEND_API_KEY) {
    logUndelivered("secret RESEND_API_KEY assente", message);
    return { delivered: false, reason: "no-key" };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
    });

    if (!response.ok) {
      // Resend answers a failure with `{ statusCode, name, message }`. The
      // message names the setup step that is missing (`domain is not verified`,
      // `API key is invalid`, …), so it is worth keeping in the log.
      const detail = await response.text().catch(() => "");
      console.error(`[email] invio non riuscito (HTTP ${response.status}): ${message.subject} → ${message.to}${detail ? ` ${detail}` : ""}`);
      return { delivered: false, reason: "error" };
    }

    return { delivered: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "sconosciuto";
    console.error(`[email] invio non riuscito (${detail}): ${message.subject} → ${message.to}`);
    return { delivered: false, reason: "error" };
  }
}
