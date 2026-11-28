import { createAuthClient } from "better-auth/react";

/**
 * Same-origin client: the SPA and the auth endpoints are served by the same
 * Worker, so no base URL or CORS configuration is needed.
 */
export const authClient = createAuthClient();
