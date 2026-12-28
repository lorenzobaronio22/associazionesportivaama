import { Hono } from "hono";
import { describe, expect, it } from "vite-plus/test";
import { DomainError, NotFoundError } from "../domain/errors";
import app, { onError } from "../index";
import type { AppContext } from "../types";

/**
 * The auth middleware builds Better Auth (and touches D1) on every `/api`
 * request, so the app needs bindings even for paths that never read data.
 * This stub answers every query with an empty result.
 */
function testEnv(): AppContext["Bindings"] {
  const statement = {
    bind: () => statement,
    first: async () => null,
    all: async () => ({ success: true, results: [], meta: {} }),
    run: async () => ({ success: true, results: [], meta: {} }),
    raw: async () => [],
  };

  return {
    DB: {
      prepare: () => statement,
      batch: async () => [],
      exec: async () => ({ count: 0, duration: 0 }),
    },
    ASSETS: { fetch: async () => new Response("asset") },
    APP_URL: "http://localhost:3000",
    ALLOWED_EMAILS: "",
    BETTER_AUTH_SECRET: "test-secret-not-used-by-these-routes",
  } as unknown as AppContext["Bindings"];
}

/**
 * Bindings that fail on first use. This is how a real `/api` request reaches
 * `onError` with something that is not a domain failure, without adding a
 * throwing route to production code.
 */
function brokenEnv(): AppContext["Bindings"] {
  return {
    get DB(): D1Database {
      throw new Error("boom");
    },
    ASSETS: { fetch: async () => new Response("asset") },
    APP_URL: "http://localhost:3000",
    ALLOWED_EMAILS: "",
    BETTER_AUTH_SECRET: "test-secret-not-used-by-these-routes",
  } as unknown as AppContext["Bindings"];
}

/**
 * A probe app that uses the real `onError`, so the domain-failure contract is
 * tested through the handler the API runs. `app` itself cannot be used here:
 * every `/api` route asks for a session before the domain code runs, so a
 * missing or invalid record is never reached without a real D1 and login.
 */
const probe = new Hono<AppContext>();
probe.onError(onError);
probe.get("/missing", () => {
  throw new NotFoundError("Associato non trovato.");
});
probe.get("/invalid", () => {
  throw new DomainError("Il nome è obbligatorio.");
});
probe.get("/boom", () => {
  throw new Error("boom");
});

describe("the domain failure contract", () => {
  it("maps a missing aggregate to a 404 with its Italian message", async () => {
    const response = await probe.request("/missing");

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Associato non trovato." });
  });

  it("maps any other domain failure to a 400 with its Italian message", async () => {
    const response = await probe.request("/invalid");

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Il nome è obbligatorio." });
  });

  it("keeps any other error a generic JSON 500 that leaks nothing", async () => {
    const response = await probe.request("/boom");

    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("application/json");
    const text = await response.text();
    expect(text).not.toContain("boom");
    expect(JSON.parse(text)).toEqual({ message: "Errore interno del server." });
  });
});

describe("the app error contract", () => {
  it("answers an unknown /api path with a JSON 404", async () => {
    const response = await app.request("/api/does-not-exist", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });

  it("turns an unexpected error into a generic JSON 500 that leaks nothing", async () => {
    const response = await app.request("/api/health", {}, brokenEnv());

    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("application/json");
    const text = await response.text();
    expect(text).not.toContain("boom");
    expect(JSON.parse(text)).toEqual({ message: "Errore interno del server." });
  });

  it("answers an HTTPException without a response body with JSON, not text", async () => {
    const response = await app.request("/api/audit", {}, testEnv());

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Autenticazione richiesta." });
  });

  it("keeps /api/health answering 200", async () => {
    const response = await app.request("/api/health", {}, testEnv());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("serves the public origin from /api/config", async () => {
    const response = await app.request("/api/config", {}, testEnv());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ appUrl: "http://localhost:3000" });
  });
});

describe("routing", () => {
  it("answers the bare /api prefix with a JSON 404", async () => {
    const response = await app.request("/api", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });

  it("keeps /api/ a JSON 404", async () => {
    const response = await app.request("/api/", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });

  it("answers a wrong method on an API path with 405 and Allow", async () => {
    const response = await app.request("/api/members", { method: "PUT" }, testEnv());

    expect(response.status).toBe(405);
    expect(response.headers.get("content-type")).toContain("application/json");
    // Only the methods registered on this exact path: PATCH and DELETE live on
    // /api/members/:id, and advertising them here would list methods that 404.
    expect(response.headers.get("allow")).toBe("GET,POST");
    expect(await response.json()).toEqual({ message: "Metodo non consentito." });
  });

  it("derives Allow through a parameterised path", async () => {
    const response = await app.request("/api/members/abc", { method: "PUT" }, testEnv());

    expect(response.status).toBe(405);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("allow")).toBe("DELETE,PATCH");
    expect(await response.json()).toEqual({ message: "Metodo non consentito." });
  });

  it("answers a wrong method on /api/health with 405 and Allow: GET", async () => {
    const response = await app.request("/api/health", { method: "PATCH" }, testEnv());

    expect(response.status).toBe(405);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("allow")).toBe("GET");
    expect(await response.json()).toEqual({ message: "Metodo non consentito." });
  });

  it("keeps an unknown API path a 404, not a 405", async () => {
    const response = await app.request("/api/does-not-exist", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("allow")).toBeNull();
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });

  it("answers every non-POST method on /mcp with 405 and Allow: POST", async () => {
    for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
      const response = await app.request("/mcp", { method }, testEnv());

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expect(await response.text()).toBe("Metodo non consentito: usa POST.");
    }
  });

  it("does not serve client pages from the API Worker", async () => {
    const response = await app.request("/nope", {}, testEnv());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });

  it("keeps the JSON 404 contract for an unknown /api/auth path", async () => {
    // Better Auth answers the unknown path with an empty 404, which the Worker
    // turns into the same JSON body every other API failure uses.
    const response = await app.request("/api/auth/nope", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ message: "Risorsa non trovata." });
  });
});
