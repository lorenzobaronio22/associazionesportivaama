# IAM · Gestione associazione

Minimal management system for a sports association. Today it does one thing
well: the **member register** (identity, birthplace, contacts, role and tessere).
Everything is designed
so that the same operations are available to a human through the web UI and to
an AI assistant (ChatGPT, Claude) through MCP.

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

## Member fields

The register is permanent (no seasons) and covers everyone involved in the
association, not only athletes:

| Field | Notes |
| --- | --- |
| `name` | required, free text: two people can share a name |
| `birthDate` | ISO date; `gg/mm/aaaa` is accepted from the UI and the assistant |
| `birthPlace` | comune or locality, also abroad |
| `birthProvince` | two-letter province, Italy only |
| `birthCountry` | ISO code or name: members can be born abroad |
| `email` | lowercased, **not** unique (families share one address) |
| `phone` | free text |
| `codiceFiscale` | 16 chars, **unique**: the reliable way to tell same-named people apart |
| `ruolo` | socio, tesserato, volontario, professionista, sponsor, associato — one per member |
| `status` | active, suspended, former |
| `whatsappGroup` | true once the person is in the association's WhatsApp group |
| `welcomeEmailSentAt` | ISO date the welcome email was sent; empty when not sent yet |
| `joinedAt` | ISO date, **empty when unknown** |
| `notes` | free text, max 500 chars |

### Tessere

Cards live in `member_cards` and belong to the member aggregate. Every row is one
issued card, so a renewal adds a row instead of overwriting the previous one and
the whole history stays readable.

| Field | Notes |
| --- | --- |
| `type` | `csen_member`, `csen_technician`, `ama` (needs `tier` gold/silver) |
| `cardNumber` | opaque text: numbering changes every year and per issuer |
| `issuedOn` / `expiresOn` | ISO dates; the expiry is always present |
| `amountCents` | amount printed on the card, in euro cents; `0` means omaggio |
| `feeCents` | mora charged with that renewal, at most one fee per card renewal |

Two rules keep the history honest: a card always has an expiry (when it is not
given, it is derived as issue date + 365 years), and a card of the same type may
not overlap another card's validity period. The renewal state shown in the UI
(*da tesserare*, *in corso*, *in scadenza*, *da rinnovare*) is derived from the
latest `expiresOn` of the **AMA** card — cards of other types do not affect it —
and is never stored. The members list lets you choose which card type drives that
column (AMA by default); the choice is remembered in the browser, and
`?tipo=ama`, `?tipo=csen_member` or `?tipo=csen_technician` opens the list
directly on a type, so a link can be shared.

The API also returns `missingFields` (which of birth date, birthplace, email,
phone and fiscal code are still empty), so both the UI and the assistant can
nudge toward a complete record.

Deliberately **not** stored: medical data, certificates, diagnoses, allergies
and any other art. 9 GDPR category, plus payments and attendance. The domain
file `worker/domain/member-fields.ts` holds the shared vocabulary, so the API,
the MCP tools and the UI cannot drift apart.

## Architecture: one write path, two front doors

```
browser ──► /api/members ─┐
                          ├──► worker/domain/members.ts ──► D1
assistant ─► /mcp tools ──┘        (+ audit_log row)
```

`worker/domain/members.ts` is the only code that writes members. Validation,
timestamps and the audit trail live there, so the web UI and an assistant
cannot drift apart. Every mutation appends a row to `audit_log` recording who
did it (`web` vs `mcp`) and a field-by-field diff of what changed
(`Email: — → marco@mail.it; Ruolo: Socio → Professionista`).

### MCP surface

| Tool | Scope | Notes |
| --- | --- | --- |
| `members_list` | `members:read` | optional `query`; `includeFormer` includes cessati and archiviati |
| `members_get` | `members:read` | by id, cards included |
| `members_create` | `members:write` | name required, everything else optional |
| `members_update` | `members:write` | partial update by id; `null` clears a value |
| `members_delete` | `members:write` | archives the member: reversible |
| `members_restore` | `members:write` | brings an archived member back |
| `member_cards_list` | `members:read` | card history of a member |
| `member_card_add` | `members:write` | a renewal is a new card, never an edit |
| `member_card_update` | `members:write` | fixes a card entered wrongly |
| `member_card_delete` | `members:write` | removes a card entered by mistake |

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
  legitimately share a name, which is why `codiceFiscale` is unique when set.
- **Soft delete**: `members_delete` sets `deletedAt` and `status = former`; the
member and their cards are never removed. Lists hide former members unless
`includeFormer` (the «Cessati» toggle in the UI) is used, which is also the
recovery path.
- `notes` is free text and the assistant is instructed not to put sensitive
  data there, but nothing prevents a human from typing it: treat the field as
  personal data when exporting or deleting records.
- **Migrations that rename a column** (`0002`, `qualifica` → `ruolo`) are
  hand-written: `drizzle-kit generate` cannot know the value mapping. The
  snapshot in `drizzle/migrations/meta` is kept in sync, so later `db:generate`
  runs still diff correctly.
