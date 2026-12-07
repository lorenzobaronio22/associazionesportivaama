# Feature map — iam-app

One file per user-facing feature, written from the user's point of view. The
journeys here are the verification source: when the app changes, the matching
file changes in the same commit (see the `AGENTS.md` table).

| Feature | File | Entry point | Smallest proof |
| --- | --- | --- | --- |
| Associati | [`associati.md`](associati.md) | sidebar **Associati** (`/`) | register a member, see the row, `audit_log` gains `members.create` |
| Tessere | [`tessere.md`](tessere.md) | **Modifica …** on a member, section **Tessere** | add an AMA card, see *in corso* instead of *senza tessera* |
| Servizi | [`servizi.md`](servizi.md) | sidebar **Servizi** (`/servizi`) | create a service, an edition, and enrol a member |
| Numeratori | [`numeratori.md`](numeratori.md) | sidebar **Numeratori** (`/numeratori`) | create a counter, see it in the table, consume it from a card |
| Connessioni AI | [`connessioni-ai.md`](connessioni-ai.md) | sidebar **Connessioni AI** (`/connessioni`) | the endpoint string is right and recent activity lists your own write |

Prerequisites for every feature: Launch + Doctor from `../SKILL.md`, and a
session (sign-up on a local origin accepts any address).

`.last-reviewed` holds `<sha> <date>`: the code revision this map was last
confirmed against. It names the revision that was reviewed, not the commit that
contains the file, so it can be written before committing. Advance it only when
every file here matched the code at that revision.

Not covered by a UI journey today: the `/mcp` tool surface (needs an external
MCP client), `/api/auth/*` password reset (the link is printed to the dev log;
see `connessioni-ai.md` for the note), and the SPA's mobile-only layout beyond
the members list.
