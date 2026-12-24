# Feature map — iam-app

One file per user-facing feature, written from the user's point of view. The
journeys here are the verification source: when the app changes, the matching
file changes in the same commit (see the `AGENTS.md` table).

| Feature | File | Entry point | Smallest proof |
| --- | --- | --- | --- |
| Associati | [`associati.md`](associati.md) | sidebar **Associati** (`/`) | register a member, see the row, `audit_log` gains `members.create` |
| Tessere | [`tessere.md`](tessere.md) | **Modifica …** on a member, section **Tessere** | add an AMA card, see *in corso* instead of *senza tessera* |
| Servizi | [`servizi.md`](servizi.md) | sidebar **Servizi** (`/servizi`) | add an edition to a service and enrol a member; archive the edition, then the service, and restore it from **Archiviati** |
| Numeratori | [`numeratori.md`](numeratori.md) | sidebar **Numeratori** (`/numeratori`) | create a counter, see it in the list, consume it from a card |
| Connessioni AI | [`connessioni-ai.md`](connessioni-ai.md) | sidebar **Connessioni AI** (`/connessioni`) | the prompt names the production endpoint and recent activity lists your own write |

Prerequisites for every feature: Launch + Doctor from `../SKILL.md`, and a
session (on a local origin, sign-up accepts any address while `ALLOWED_EMAILS`
is empty).

`.last-reviewed` holds `<sha> <date>`: the code revision this map was last
confirmed against. It names the revision that was reviewed, not the commit that
contains the file, so it can be written before committing. Advance it only when
every file here matched the code at that revision.

Not covered by a UI journey today: the `/mcp` tool surface (needs an external
MCP client that completes OAuth — `connessioni-ai.md` records the prerequisite),
the sign-in and password-reset screens (`/login`, `/password-dimenticata`,
`/reimposta-password`: sign-up is the shared prerequisite in `../SKILL.md`, and
the reset link is printed to the dev log instead of being delivered), and the
SPA's mobile-only layout beyond the members list.
