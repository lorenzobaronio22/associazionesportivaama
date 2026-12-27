# IAM · Gestione associazione

Minimal management system for a sports association. It does two things well:
the **member register** (identity, birthplace, contacts, role and tessere) and
the **service catalogue** (services, their dated editions and who is registered,
with the contribution and the VAT regime of each participation).
Everything is designed
so that the same operations are available to a human through the web UI and to
an AI assistant (Claude or another MCP-capable assistant) through MCP.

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
| `ruolo` | <!-- ruoli:start -->socio, tesserato, atleta, volontario, professionista, sponsor, associato<!-- ruoli:end --> — one per member |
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
and any other art. 9 GDPR category. The domain file
`worker/domain/member-fields.ts` holds the shared vocabulary, so the API, the
MCP tools and the UI cannot drift apart.

## Servizi, edizioni e iscrizioni

Three levels, three aggregates:

| Object | Table | What it is |
| --- | --- | --- |
| `Service` | `services` | a catalogue entry: name, category (`event`, `retreat`, `training`, `team_building`), description |
| `Edition` | `editions` | when and where a service happens: `startsOn` (required), optional `title`, `endsOn`, `location`, `issuer` (AMA/CSEN/CSI/altro), `priceCents` |
| `EditionLink` | `edition_links` | one web link of an edition: `name`, optional `description`, `url` (http/https) |
| `Participation` | `participations` | one member in one edition: contribution kind, amount, VAT regime and its basis |

A service has no price: how much one edition costs is decided on the edition, and
what a person actually owes is on their participation. An edition may carry an
optional title and any number of web links (zero included), each with a name, an
optional description and a validated http/https URL. Links live in their own
table so the count has no upper bound; they are archived (`deletedAt`) and can be
restored, with every change appended to `audit_log`. Deleting is conservative
because the past is history: a service with editions is refused, an edition is
archived (`deletedAt`) and can be restored, and a cancellation (`cancelledAt`) is
reversible instead of a delete. Archiving an edition with active registrations
needs a second confirmation: the same call cancels them first, so the roster
keeps their history.

### Contribuzione

`contributionKind` says what the money is, `amountCents` how much (euro cents):

| Kind | Meaning |
| --- | --- |
| `standard` | quota di partecipazione |
| `donation` | donazione: outside the scope, never counted as a fee to collect |
| `free` | gratuito: forces amount 0 and carries no VAT regime |

An empty amount means "not decided yet", which is different from zero.

### Regime IVA

`worker/domain/participation-rules.ts` derives the regime from what the register
can prove, and never guesses:

- an active member with a card valid on the edition's `startsOn` → `not_subject`,
  with the card quoted in `vatBasis` (e.g. «Tessera AMA Gold n. 123 valida al
  14/03/2027»);
- `donation` → `not_subject` by nature, `free` → no regime;
- anything else (no valid card, member not active on that date) → `null`, shown
  as **Da determinare** until a person decides.

The decision is **frozen** on the participation: correcting an old card cannot
rewrite a past registration. A regime changes only through `decideVat` — a
recompute, or an explicit override that requires a note and is recorded in
`vatBasis` as «Forzato: …». The association's accountant remains the only source
of the legal basis; the app records the outcome.

## Architecture: one write path, two front doors

```
browser ──► /api/members ───────┐
          /api/services ────────┤──► worker/domain/{members,catalog,participations}.ts ──► D1
          /api/editions ────────┤              (+ audit_log row)
          /api/participations ──┘
assistant ─► /mcp tools ────────┘
```

`worker/domain/members.ts`, `worker/domain/catalog.ts` and
`worker/domain/participations.ts` are the only code that writes their own
aggregate. Validation, timestamps and the audit trail live there, so the web UI
and an assistant cannot drift apart. Every mutation appends a row to `audit_log` recording who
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
| `services_list` | `members:read` | catalogue with category and description |
| `service_create` / `service_update` / `service_delete` | `members:write` | catalogue entries (`service_delete` archives; `service_restore` brings one back) |
| `editions_list` | `members:read` | dated editions, optional `serviceId` / `upcoming` / `includeArchived` |
| `edition_create` / `edition_update` | `members:write` | when, where and the optional title |
| `edition_delete` / `edition_restore` | `members:write` | archive (cancelling active registrations with `cascade`) and restore |
| `edition_links_list` | `members:read` | links of an edition, `includeArchived` for the archived ones |
| `edition_link_create` / `edition_link_update` | `members:write` | add or edit a web link (`name`, `description`, `url`) |
| `edition_link_delete` / `edition_link_restore` | `members:write` | archive a link and bring it back |
| `participations_list` | `members:read` | roster by `editionId` or history by `memberId` |
| `participation_add` / `participation_update` | `members:write` | registration, contribution, cancellation |
| `participation_vat` | `members:write` | recompute the regime, or freeze an override with its note |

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

## Reimpostazione della password

`/login` → **Password dimenticata?** → `/password-dimenticata` → email →
`/reimposta-password`.

Better Auth owns the token: `POST /api/auth/request-password-reset` writes a
`verification` row `reset-password:<24 caratteri>`, valid for one hour and spent
on the first successful reset. The link it mails points at
`/api/auth/reset-password/<token>?callbackURL=…`; that route validates the token
and forwards to the SPA page given as `redirectTo`, which is why the page has to
exist. An address with no account gets exactly the same answer as one that
exists.

`worker/email.ts` sends through the Workers `send_email` binding (`EMAIL`), from
`EMAIL_FROM`. A failure is logged (`E_SENDER_DOMAIN_NOT_AVAILABLE`,
`E_RECIPIENT_PLAN_RESTRICTED`, …) and never changes the reply. On a local origin
the message — link included — is printed to the `npm run dev` terminal instead of
being sent, so the flow is testable without mail.

### Primo deploy

`wrangler` can declare the binding but cannot onboard the domain, so the sending
subdomain is one API call (or the dashboard: **Compute → Email Service → Email
Sending → Onboard Domain**). Cloudflare writes the MX/SPF/DKIM/DMARC records
itself, there is nothing to copy.

The zone ID is in the dashboard, on the domain's **Overview** page: right-hand
sidebar, **Zone ID**, with a copy button. (Looking a zone up over the API instead
would need *Zone → Zone → Read* on the token, which this one does not have.)

```bash
ZONE_ID=<paste the Zone ID>

curl -X POST "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/email/sending/subdomains" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"mail.example.com"}'
```

`$CLOUDFLARE_API_TOKEN` is **not** something `wrangler login` leaves in the
repository: that command stores an OAuth credential outside the project
(`~/.config/.wrangler/config/default.toml`, or `default.enc` with `--use-keyring`).
Create a token in **My Profile → API Tokens → Create Token** — custom token,
*Zone → Email Sending → Edit* plus *Zone → DNS → Edit*, scoped to that one zone,
short expiry. `npx wrangler auth token` prints the OAuth one instead, if you would
rather reuse the login. Either way keep it out of the repo and out of `.dev.vars`,
and do not leave it exported for `npm run deploy`: Wrangler prefers
`CLOUDFLARE_API_TOKEN` over the login, and this token cannot deploy Workers.

Then:

1. set `EMAIL_FROM` in `wrangler.jsonc` to an address of that subdomain, e.g.
   `IAM <no-reply@mail.example.com>`;
2. `npm run types`, then commit `worker-configuration.d.ts`;
3. `npm run deploy` — there is no new secret;
4. on the **Free** plan, add every recipient under **Compute → Email Service →
   Email Routing → Destination Addresses** and click the link in the verification
   email Cloudflare sends. Sending to an unverified address fails with
   `E_RECIPIENT_PLAN_RESTRICTED`; Workers Paid removes the restriction.

Adding someone to `ALLOWED_EMAILS` later means adding the address there too,
otherwise their reset email fails (logged, and the person sees the generic
reply).

Changing the password drops the browser sessions. It does **not** delete the
MCP refresh tokens of connected assistants: their `session_id` is set to `NULL`
instead of being deleted. The page has no revoke button: to revoke an assistant,
follow the revocation step in **Connecting an AI assistant** below, if that is
why the password is being changed.

## Connecting an AI assistant

Under **Connessioni AI** the page shows one read-only prompt and a **Copia
prompt** button. The prompt names the production MCP endpoint
(`https://iam-app.lorenzo-baronio.workers.dev/mcp`) and asks the assistant to
add the server, or to explain step by step how to do it and how to check that
it works. Paste it into the assistant's chat: Claude (web or desktop) is the
most supported option, and any other MCP-capable assistant works too.

The server speaks OAuth 2.1 with PKCE and publishes RFC 9728 protected resource
metadata, so the assistant discovers the authorization server on its own:

- `GET /.well-known/oauth-protected-resource/mcp`
- `GET /.well-known/oauth-authorization-server/api/auth`

Client registration: **CIMD** (Client ID Metadata Documents, MCP 2026-07-28)
is the primary path via `@better-auth/cimd`; RFC 7591 dynamic registration is
also enabled as a fallback for clients that do not implement CIMD yet. Either
way the user must sign in and approve the requested scopes on `/consent`, and
the granted scopes are bound into the access token.

The prompt is hardcoded in `src/pages/connections.tsx` and names the
production endpoint. If `APP_URL` changes (for example to a custom domain),
update the prompt text there too.

To revoke an assistant, remove its row from `oauth_client` (or clear
`oauth_consent` for that client) and its refresh tokens stop working. The page
has no revoke button yet.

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

- `APP_URL` — the exact public origin, here `https://gest.associazionesportivaama.org`.
  It must match the `routes` custom domain entry in `wrangler.jsonc`. This is
  the OAuth **issuer** and the token audience base; changing it invalidates
  existing assistant connections, and browser sessions must sign in again on
  the new origin.

The Worker is served only from the custom domain (`workers_dev: false`), so
`associazionesportivaama.org` must be an active zone in the same Cloudflare
account, and `gest.associazionesportivaama.org` must have no existing CNAME,
A or AAAA record. `npm run deploy` creates the DNS record and the certificate.
- `ALLOWED_EMAILS` — comma-separated addresses allowed to sign up (yours and
  your wife's). Leave it empty only while testing.

First deployment:

```bash
npm run db:migrate:remote   # applies drizzle/migrations to the remote D1
npm run deploy              # builds the SPA + Worker and uploads them
```

The only required Worker secret is `BETTER_AUTH_SECRET`; everything else is
non-secret configuration in `wrangler.jsonc`.

The catalogue added in `0003` is additive: it creates `services`, `editions` and
`participations` and touches nothing that already existed.

After any schema change: `npm run db:generate`, then `db:migrate:local` and
`db:migrate:remote`. Re-run `npm run types` whenever `wrangler.jsonc` bindings
change.

## Recovery

**A bad deploy.** Go back to the version you had before. Traffic switches at once.

```bash
npm run rollback                     # the version before the current one, 100% of traffic
npm run rollback -- <VERSION_ID>     # a specific older version; IDs are in `npx wrangler deployments list`
```

**A bad migration or a bad bulk write.** `npm run db:migrate:remote` prints the bookmark before it migrates, and stops if it cannot read one. Copy it from the output. `npm run db:bookmark` does the same read on its own.

```bash
npm run db:migrate:remote                                     # bookmark first, then the migrations
npm run db:bookmark                                           # the read alone, e.g. before a hand-run SQL change
npx wrangler d1 time-travel restore iam-app --bookmark=<BOOKMARK>
npx wrangler d1 time-travel restore iam-app --timestamp=2026-12-09T09:00:00Z
```

The window is 7 days on Workers Free and 30 days on Workers Paid. The restore overwrites this database in place, so it stays a `wrangler` command. `time-travel` has no `--remote` flag: it always acts on the remote database.

**A weekly copy you own.** Use it when the account itself is lost or suspended, which Time Travel cannot cover. Run it off hours: an export blocks queries while it runs.

```bash
npm run db:backup                  # writes backups/iam-app-<date>.sql
npm run db:check-backup            # loads the newest dump into backups/<same name>.sqlite and prints the row count of every table
npm run db:check-backup -- --dev   # also replaces the local dev database and warns about pending migrations
npm run db:check-backup -- --clear-keys   # drop the production `jwks` rows already in the local dev database
```

`db:check-backup` takes a dump path and `--out <file>`, both optional, and never uses the network. It leaves `.wrangler/state` alone unless you pass `--dev`. **`--dev` replaces your local data with no undo: stop `npm run dev` first.**

`--dev` also clears the `jwks` table it just loaded. Better Auth encrypts that private key with `BETTER_AUTH_SECRET`, and the production key cannot be read on your machine: without this, sign-in fails with `Failed to decrypt private key`. A fresh key pair is made on the next request, so passwords work; access tokens your assistants already hold do not. If the dump predates a migration, the script names the pending files and asks you to run `npm run db:migrate:local` before `npm run dev`.

If you loaded a production dump another way and sign-in fails with that message, run `npm run db:check-backup -- --clear-keys`: it deletes only the `jwks` rows in `.wrangler/state`, and needs no dump. Stop `npm run dev` first, the same as `--dev`.

The dump holds personal data. `backups/` is gitignored; delete old copies.

## Notes and known limits

- **CIMD fetching**: `@better-auth/cimd/node` cannot run on Workers (no
  `getaddrinfo` pinning). `worker/mcp/cimd-fetch.ts` enforces HTTPS, port 443,
  no credentials, no private/link-local or single-label hosts, and never
  follows redirects. DNS rebinding remains the residual risk that the Node
  transport closes by pinning the resolved IP.
- **Auth instance per request**: it is memoised per HTTP request (WeakMap), not
  per isolate. workerd refuses to settle a promise in a later request than the
  one that created it, so a cross-request singleton throws.
- **No email verification** yet: accounts are created by the two people who run
  the association, and sign-up is allowlisted. Password reset is implemented
  (see above) and needs the sending domain plus, on the Free plan, a verified
  destination address per recipient.
- `member.name` is free text with no uniqueness constraint: two people can
  legitimately share a name, which is why `codiceFiscale` is unique when set.
- **VAT regimes are recorded, not advised**: the derived value is a bookkeeping
  helper built from cards and membership, `null` when it cannot be proven, and
  the override note is the only place the reasoning lives.
- **No receipts, invoices, online payments or attendance**: a participation is
  the agreed contribution, not a proof of payment.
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
