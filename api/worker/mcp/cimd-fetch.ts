import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

/**
 * Transport used by the CIMD plugin to fetch a client's metadata document.
 *
 * The Node helper from `@better-auth/cimd/node` cannot run on Workers: it pins
 * the resolved IP with `getaddrinfo`, which workerd does not expose. Workers
 * resolves DNS inside `fetch`, so this implementation enforces everything that
 * is enforceable at this boundary: HTTPS only, default port only, no embedded
 * credentials, no single-label or private/link-local hosts, and redirects are
 * never followed. A DNS-rebinding attacker would still need to control the
 * client_id hostname, which is the residual risk documented in the README.
 */
export const clientMetadataFetch: ClientMetadataResourceFetch = async (input, init) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(raw);

  if (url.protocol !== "https:") {
    throw new Error("CIMD: sono ammessi solo documenti metadata in HTTPS.");
  }
  if (url.port && url.port !== "443") {
    throw new Error("CIMD: sono ammessi solo connessioni sulla porta 443.");
  }
  if (url.username || url.password) {
    throw new Error("CIMD: l'URL del client non può contenere credenziali.");
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") || /\.(local|localhost|internal|home|lan)$/.test(host)) {
    throw new Error("CIMD: host non pubblico.");
  }
  if (isPrivateAddress(host)) {
    throw new Error("CIMD: indirizzo IP non pubblico.");
  }

  return fetch(url.toString(), {
    ...init,
    redirect: "manual",
    headers: {
      accept: "application/json",
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
};

function isPrivateAddress(host: string): boolean {
  if (host.includes(":")) {
    // IPv6 literals: loopback, unique-local and link-local ranges.
    return (
      host === "::1" ||
      host === "::" ||
      /^f[cd][0-9a-f]{2}:/.test(host) ||
      /^fe[89ab][0-9a-f]:/.test(host)
    );
  }
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
