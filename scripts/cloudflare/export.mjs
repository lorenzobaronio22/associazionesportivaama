const FAILED = "D1 export failed; local data was not replaced.";

/** Read-only SQL dump of a remote D1 database, as text. Never print the result:
 * it is production data, and the download URL is a temporary credential.
 */
export async function exportDatabase(
  cf,
  databaseId,
  { fetch = globalThis.fetch, attempts = 600 } = {},
) {
  let bookmark;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const status = await cf.mutate("POST", cf.accountPath(`/d1/database/${databaseId}/export`), {
      output_format: "polling",
      ...(bookmark ? { current_bookmark: bookmark } : {}),
    });
    if (status?.success === false || status?.status === "error") throw new Error(FAILED);
    if (status?.status === "complete") {
      if (!status.result?.signed_url) throw new Error(FAILED);
      // The signed URL carries its own authorization; never send the API token to it.
      let response;
      try {
        response = await fetch(status.result.signed_url, { signal: AbortSignal.timeout(300_000) });
      } catch {
        throw new Error(FAILED);
      }
      if (!response.ok) throw new Error(FAILED);
      return response.text();
    }
    bookmark = status?.at_bookmark ?? bookmark;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(FAILED);
}
