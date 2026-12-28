// The SPA is static; only this client-side API origin changes between local
// development and production. Allow an explicit override for preview builds.
export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ??
  (import.meta.env.DEV ? "http://127.0.0.1:8787" : "https://api.associazionesportivaama.org");
