// Only the signed authorize parameters may be returned as oauth_query.
// App-owned query parameters (such as `next`) are not part of the signature.
export function signedOAuthQuery(search: URLSearchParams): string {
  if (!search.has("sig") || !search.has("ba_param")) return "";
  const names = new Set(["sig", "ba_param", ...search.getAll("ba_param")]);
  return new URLSearchParams([...search].filter(([key]) => names.has(key))).toString();
}
