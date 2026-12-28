/**
 * The catalogue rules are defined next to the domain code, so the API, the MCP
 * tools and this UI cannot drift apart. The SPA imports them through this shim,
 * never from the worker directory directly.
 */
export { normalizeEditionStart, normalizeServiceName } from "../../../api/worker/domain/catalog-rules";
