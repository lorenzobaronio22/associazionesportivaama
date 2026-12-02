import type { Env } from "./env";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type SendOutcome =
  | { delivered: true }
  | { delivered: false; reason: "local" | "no-binding" | "error" };

/** Same switch `isSignupAllowed` uses: a local origin is not the deployed app. */
function isLocalAppUrl(appUrl: string): boolean {
  return appUrl.startsWith("http://localhost") || appUrl.startsWith("http://127.0.0.1");
}

/**
 * Prints the message instead of sending it. Local development needs the reset
 * link, and the only place it can appear is the `wrangler dev` terminal.
 */
function logUndelivered(reason: string, message: OutgoingEmail): void {
  console.log(`[email] non inviata (${reason}): ${message.subject} → ${message.to}\n${message.text}`);
}

/**
 * Sends through the Workers `send_email` binding.
 *
 * A failure is logged and reported, never thrown: the caller is a password
 * reset request that must answer the same way whether or not the address
 * exists, and whether or not the mail actually left.
 */
export async function sendEmail(env: Env, message: OutgoingEmail): Promise<SendOutcome> {
  if (isLocalAppUrl(env.APP_URL)) {
    logUndelivered("origine locale", message);
    return { delivered: false, reason: "local" };
  }

  if (!env.EMAIL) {
    logUndelivered("binding EMAIL assente", message);
    return { delivered: false, reason: "no-binding" };
  }

  try {
    await env.EMAIL.send({
      to: message.to,
      from: env.EMAIL_FROM,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { delivered: true };
  } catch (error) {
    // Email Service errors carry a `code` (`E_SENDER_DOMAIN_NOT_AVAILABLE`,
    // `E_RECIPIENT_PLAN_RESTRICTED`, …) that points straight at the setup step
    // that is missing, so it is worth keeping in the log.
    const code = error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : "sconosciuto";
    console.error(`[email] invio non riuscito (${code}): ${message.subject} → ${message.to}`);
    return { delivered: false, reason: "error" };
  }
}
