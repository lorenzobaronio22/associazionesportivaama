import { createAuthClient } from "better-auth/react";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { API_ORIGIN } from "./api-origin";

// The API's host-only session cookie belongs to api.*, not the Pages client.
// Cross-origin browser requests must explicitly carry credentials.
export const authClient = createAuthClient({
  baseURL: API_ORIGIN,
  fetchOptions: { credentials: "include" },
  plugins: [oauthProviderClient()],
});
