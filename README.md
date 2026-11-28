# IAM · Gestione associazione

Minimal management system for a sports association. Today it does one thing
well: the **member register** (name only). Everything is designed so that the
same operations are available to a human through the web UI and to an AI
assistant (ChatGPT, Claude) through MCP.

Italian UI copy, English code.

## Stack

| Layer | Choice |
| --- | --- |
| Runtime | Cloudflare Workers (your own account, Wrangler IaC) |
| API | Hono |
| UI | Vite + React SPA, Tailwind v4, shadcn/ui |
| Database | Cloudflare D1 + Drizzle ORM |
| Auth | Better Auth (email + password) |
| Assistant access | `@better-auth/mcp` (OAuth 2.1 AS, RFC 9728) + MCP SDK v2 |

One Worker serves three things from one origin: the SPA assets, the REST API
(`/api/*`) and the MCP endpoint (`/mcp`).

## Architecture: one write path, two front doors

```
browser ──► /api/members ─┐
                          ├──► worker/domain/members.ts ──► D1
assistant ─► /mcp tools ──┘        (+ audit_log row)
```

`worker/domain/members.ts` is the only code that writes members. Validation,
timestamps and the audit trail live there, so the web UI and an assistant
cannot drift apart. Every mutation appends a row to `audit_log` recording who
did it (`web` vs `mcp`), which tool, and what changed.

### MCP surface

| Tool | Scope | Notes |
| --- | --- | --- |
| `members_list` | `members:read` | optional `query` filter |
| `members_get` | `members:read` | by id |
| `members_create` | `members:write` | name only |
| `members_update` | `members:write` | rename by id |
| `members_delete` | `members:write` | destructive hint set |

The endpoint requires `members:read` to be reachable at all; every write tool
re-checks `members:write` and returns an error result when the token lacks it.

## Local development

```bash
npm install
npm run db:migrate:local   # create the local D1 schema
npm run dev                # http://127.0.0.1:5173
```

`npm run dev` runs the SPA and the Worker together in workerd. Local D1 data
lives in `.wrangler/state`; delete that folder to start from zero.

Secrets for local dev live in `.dev.vars` (gitignored). `APP_URL` and
`ALLOWED_EMAILS` are non-secret `vars` in `wrangler.jsonc`.

**Sign-up policy** (`worker/domain/access.ts`): on `http://localhost` /
`http://127.0.0.1` any email can register; anywhere else only the addresses in
`ALLOWED_EMAILS` can, and an empty list closes sign-up completely.

## Connecting an AI assistant

The connection URL is shown in the app under **Connessioni AI**:

```
https://<your-worker>/mcp
```

It speaks OAuth 2.1 with PKCE and publishes RFC 9728 protected resource
metadata, so ChatGPT and Claude discover the authorization server on their own:

- `GET /.well-known/oauth-protected-resource/mcp`
- `GET /.well-known/oauth-authorization-server/api/auth`

Client registration: **CIMD** (Client ID Metadata Documents, MCP 2026-07-28)
is the primary path via `@better-auth/cimd`; RFC 7591 dynamic registration is
also enabled as a fallback for clients that do not implement CIMD yet. Either
way the user must sign in and approve the requested scopes on `/consent`, and
the granted scopes are bound into the access token.

To revoke an assistant, remove its row from `oauth_client` (or clear
`oauth_consent` for that client) and its refresh tokens stop working.

## Deploy to your own Cloudflare account

All infrastructure is declared in `wrangler.jsonc`; there is no other hosting
involved and a single environment describes production. `.dev.vars` (gitignored)
overrides `APP_URL`, `ALLOWED_EMAILS` and the auth secret for `npm run dev`, so
the same config file is never edited back and forth between local and prod.

Run these once:

```bash
npx wrangler login
npx wrangler d1 create iam-app          # copy database_id into wrangler.jsonc
npx wrangler secret put BETTER_AUTH_SECRET   # paste `openssl rand -base64 32`
```

Then set two values in `wrangler.jsonc` → `vars`:

- `APP_URL` — the exact public origin, e.g. `https://iam-app.<subdomain>.workers.dev`
  or your custom domain. This is the OAuth **issuer** and the token audience
  base; changing it invalidates existing assistant connections.
- `ALLOWED_EMAILS` — comma-separated addresses allowed to sign up (yours and
  your wife's). Leave it empty only while testing.

First deployment:

```bash
npm run db:migrate:remote   # applies drizzle/migrations to the remote D1
npm run deploy              # builds the SPA + Worker and uploads them
```

The only required Worker secret is `BETTER_AUTH_SECRET`; everything else is
non-secret configuration in `wrangler.jsonc`.

After any schema change: `npm run db:generate`, then `db:migrate:local` and
`db:migrate:remote`. Re-run `npm run types` whenever `wrangler.jsonc` bindings
change.

## Notes and known limits

- **CIMD fetching**: `@better-auth/cimd/node` cannot run on Workers (no
  `getaddrinfo` pinning). `worker/mcp/cimd-fetch.ts` enforces HTTPS, port 443,
  no credentials, no private/link-local or single-label hosts, and never
  follows redirects. DNS rebinding remains the residual risk that the Node
  transport closes by pinning the resolved IP.
- **Auth instance per request**: it is memoised per HTTP request (WeakMap), not
  per isolate. workerd refuses to settle a promise in a later request than the
  one that created it, so a cross-request singleton throws.
- **No email verification / password reset** yet: accounts are created by the
  two people who run the association, and sign-up is allowlisted.
- `member.name` is free text with no uniqueness constraint: two people can
  legitimately share a name.
