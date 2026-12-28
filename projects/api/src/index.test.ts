import { describe, expect, it } from "vitest";
import app from "./index";

const FORM = "/api/forms/trasformazioni-in-movimento";
const SITE = "https://projects.associazionesportivaama.org";
const LOCAL_SITE = "http://127.0.0.1:4321";
const THANKS = `${SITE}/trasformazioni-in-movimento/grazie/`;
const BACK = `${SITE}/trasformazioni-in-movimento/?errore=campi#iscrizione`;
const VALID = {
  nome: "Giulia",
  email: "giulia@example.com",
  citta: "Modena",
  privacy: "on",
};

function postForm(fields: Record<string, string>, origin: string | null = SITE) {
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
  };
  if (origin) headers.origin = origin;
  return app.request(FORM, {
    method: "POST",
    headers,
    body: new URLSearchParams(fields).toString(),
  });
}

describe("GET /api/health", () => {
  it("answers ok", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
  });
});

describe("POST /api/forms/trasformazioni-in-movimento", () => {
  it("redirects to the thank-you page on valid data", async () => {
    const res = await postForm(VALID);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(THANKS);
  });

  it("accepts a valid email without the optional fields", async () => {
    const res = await postForm({
      nome: VALID.nome,
      email: VALID.email,
      privacy: VALID.privacy,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(THANKS);
  });

  it("redirects back to the form when the name is missing", async () => {
    const res = await postForm({ ...VALID, nome: "   " });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });

  it("redirects back to the form when the email is not valid", async () => {
    const res = await postForm({ ...VALID, email: "non-una-email" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });

  it("redirects back to the form when privacy is not accepted", async () => {
    const res = await postForm({ ...VALID, privacy: "" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });

  it("redirects back to the form when the city is not in the list", async () => {
    const res = await postForm({ ...VALID, citta: "Roma" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });

  it("redirects to the local dev site when called from the local page", async () => {
    const res = await postForm(VALID, LOCAL_SITE);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(
      `${LOCAL_SITE}/trasformazioni-in-movimento/grazie/`,
    );
  });

  it("ignores an origin that is not the site", async () => {
    const res = await postForm(VALID, "https://example.com");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(THANKS);
  });

  it("falls back to the site when the origin is missing", async () => {
    const res = await postForm(VALID, null);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(THANKS);
  });
});
