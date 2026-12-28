/**
 * Copy for the transactional emails the app sends.
 *
 * Pure data in, pure data out: no env, no I/O, no clock. The Italian text is
 * part of the product, so it lives here (and in its test) instead of being
 * buried in the sender.
 */

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/** Kept next to the sender so "the link expires" and the token lifetime agree. */
export const RESET_TOKEN_MINUTES = 60;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function validityLabel(minutes: number): string {
  return minutes === 60 ? "un'ora" : `${minutes} minuti`;
}

/**
 * The reset email. `url` is the link Better Auth generated, which already
 * carries the single-use token; it is only quoted here, never rewritten.
 */
export function resetPasswordEmail(url: string, minutes: number = RESET_TOKEN_MINUTES): EmailContent {
  const validity = validityLabel(minutes);
  const escapedUrl = escapeHtml(url);

  return {
    subject: "Reimposta la password di Gest",
    text: [
      "Ciao,",
      "",
      "hai chiesto di reimpostare la password del tuo account Gest (gestione associazione).",
      "",
      `Apri questo link per scegliere una nuova password: ${url}`,
      "",
      `Il link scade tra ${validity} e può essere usato una sola volta.`,
      "Se non hai chiesto tu il cambio, ignora questa email: la password attuale resta valida.",
    ].join("\n"),
    html: [
      '<div style="font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;font-size:15px;line-height:1.6;color:#111">',
      "<p>Ciao,</p>",
      "<p>hai chiesto di reimpostare la password del tuo account <strong>Gest</strong> (gestione associazione).</p>",
      `<p><a href="${escapedUrl}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#111;color:#fff;text-decoration:none">Scegli una nuova password</a></p>`,
      `<p style="color:#555">Il link scade tra ${validity} e può essere usato una sola volta.</p>`,
      '<p style="color:#555">Se non hai chiesto tu il cambio, ignora questa email: la password attuale resta valida.</p>',
      `<p style="color:#888;font-size:12px;word-break:break-all">${escapedUrl}</p>`,
      "</div>",
    ].join("\n"),
  };
}
