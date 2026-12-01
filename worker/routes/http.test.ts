import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";
import { DomainError, NotFoundError } from "../domain/errors";
import app from "../index";
import type { AppContext } from "../types";
import { toHttpError } from "./http";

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

function thrownBy(work: () => void): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

describe("toHttpError", () => {
  it("maps a missing aggregate to a 404 with its Italian message", async () => {
    const caught = thrownBy(() => toHttpError(new NotFoundError("Associato non trovato.")));

    expect(caught).toBeInstanceOf(HTTPException);
    const error = caught as HTTPException;
    expect(error.status).toBe(404);
    expect(error.res?.headers.get("content-type")).toContain("application/json");
    expect(await (error.res as Response).json()).toEqual({ message: "Associato non trovato." });
  });

  it("maps any other domain failure to a 400 with its Italian message", async () => {
    const caught = thrownBy(() => toHttpError(new DomainError("Il nome è obbligatorio.")));

    expect(caught).toBeInstanceOf(HTTPException);
    const error = caught as HTTPException;
    expect(error.status).toBe(400);
    expect(error.res?.headers.get("content-type")).toContain("application/json");
    expect(await (error.res as Response).json()).toEqual({ message: "Il nome è obbligatorio." });
  });

  it("rethrows anything that is not a domain error untouched", () => {
    const boom = new Error("boom");

    expect(thrownBy(() => toHttpError(boom))).toBe(boom);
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

  it("keeps serving the SPA shell for non-API paths", async () => {
    const response = await app.request("/nope", {}, testEnv());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("asset");
  });

  it("pins Better Auth's own 404 for an unknown /api/auth path", async () => {
    // FIXME: Better Auth answers an unknown /api/auth path with a bare 404 and
    // no content type, so this one API response is not JSON `{ message }`.
    // Fixing it means rewriting an OAuth library's response and needs its own
    // decision; this test pins today's behavior instead.
    const response = await app.request("/api/auth/nope", {}, testEnv());

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBeNull();
    expect(await response.text()).toBe("");
  });
});
