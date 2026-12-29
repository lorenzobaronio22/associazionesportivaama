export const API_ORIGIN = "https://api.associazionesportivaama.org";
export const GEST_ORIGIN = "https://gest.associazionesportivaama.org";
export const PROJECTS_ORIGIN = "https://projects.associazionesportivaama.org";
export const EMAIL_FROM = "Associazione Sportiva AMA <no-reply@mail.associazionesportivaama.org>";

export function isLocalOrigin(origin: string): boolean {
  const url = new URL(origin);
  return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
}

export function managementOrigin(apiOrigin: string): string {
  return isLocalOrigin(apiOrigin) ? `http://${new URL(apiOrigin).hostname}:5173` : GEST_ORIGIN;
}

export function trustedManagementOrigins(apiOrigin: string): string[] {
  return [apiOrigin, managementOrigin(apiOrigin)];
}

export function allowedBrowserOrigin(origin: string, url: URL): boolean {
  const local = isLocalOrigin(url.origin);
  const management = managementOrigin(url.origin);
  if (origin === management || origin === (local ? url.origin : API_ORIGIN)) return true;
  const project = local ? `http://${url.hostname}:4321` : PROJECTS_ORIGIN;
  return origin === project && url.pathname.startsWith("/api/forms/");
}
