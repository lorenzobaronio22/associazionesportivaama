import { Hono, type Context } from "hono";

const app = new Hono();

const FORM_PATH = "/api/forms/trasformazioni-in-movimento";
const PAGE_PATH = "/trasformazioni-in-movimento/";
const THANK_YOU_PATH = "/trasformazioni-in-movimento/grazie/";
const SITE_ORIGIN = "https://projects.associazionesportivaama.org";
const LOCAL_ORIGIN_PATTERN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
const CITIES = ["Solo online, per ora", "Modena", "Bologna", "Milano", "Varese"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 100;
const MAX_EMAIL = 254;

function text(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value.trim() : "";
}

// The site and the API are separate apps, so redirects need the full site URL.
// In local dev the page sends its own localhost origin: send the user back to
// it. Any other request goes to the production site.
function siteOrigin(c: Context): string {
  const origin = c.req.header("origin");
  return origin && LOCAL_ORIGIN_PATTERN.test(origin) ? origin : SITE_ORIGIN;
}

app.get("/api/health", (c) => c.json({ ok: true }));

app.post(FORM_PATH, async (c) => {
  const body = await c.req.parseBody();

  const nome = text(body, "nome");
  const email = text(body, "email").toLowerCase();
  const citta = text(body, "citta");
  const privacy = body.privacy === "on";

  const nomeOk = nome.length > 0 && nome.length <= MAX_NAME;
  const emailOk = email.length <= MAX_EMAIL && EMAIL_PATTERN.test(email);
  const cittaOk = citta === "" || CITIES.includes(citta);

  const target = (path: string) => new URL(path, siteOrigin(c)).toString();

  if (!nomeOk || !emailOk || !cittaOk || !privacy) {
    return c.redirect(target(`${PAGE_PATH}?errore=campi#iscrizione`), 303);
  }

  return c.redirect(target(THANK_YOU_PATH), 303);
});

export default app;
