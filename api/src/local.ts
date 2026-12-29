import { isLocalOrigin } from "./origins";

export interface LocalBindings {
  LOCAL_API_ORIGIN?: string;
  LOCAL_EMAIL_ORIGIN?: string;
}

export const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";

export function isLocalRuntime(env: LocalBindings): boolean {
  return !!env.LOCAL_API_ORIGIN && isLocalOrigin(env.LOCAL_API_ORIGIN);
}

export function localEmailEndpoint(env: LocalBindings): string | null {
  if (!isLocalRuntime(env)) return null;
  if (env.LOCAL_EMAIL_ORIGIN !== "http://127.0.0.1:8790") {
    throw new Error("Local email inbox is not configured; refusing external delivery");
  }
  return `${env.LOCAL_EMAIL_ORIGIN}/api/messages`;
}
