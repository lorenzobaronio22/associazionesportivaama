/**
 * The auth error messages are defined next to the domain code, so the API and
 * this UI cannot drift apart. The SPA imports them through this shim, never
 * from the worker directory directly.
 */
export * from "../../../api/worker/domain/auth-errors";
