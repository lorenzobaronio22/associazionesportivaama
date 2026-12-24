# Connessioni AI

The page that hands a person the MCP endpoint and shows every recorded write,
whoever made it.

## Sub-features

- Read-only prompt field labelled **Prompt per l'assistente** that names the
  MCP endpoint, with **Copia prompt**.
- Copy: recommends Claude (web or desktop) as the most supported; works
  with any other MCP-capable assistant.
- **Attività recente**: a list, newest first. Each row shows the actor and the
  date on its first line, then the badge **Sito** or **Assistente AI** beside the
  **Dettaglio**. Read from `/api/audit`.
- Consent screen at `/consent` (scope approval) is part of the OAuth flow.

## How to get to it (user POV)

1. Sidebar **Connessioni AI** → `/connessioni`, heading **Connessioni AI**.
2. The prompt is in the field labelled **Prompt per l'assistente**; **Copia prompt**
   puts it on the clipboard.
3. Scroll to **Attività recente**: every mutation from the SPA or an assistant.

## Driving it with the browser harness

1. `preview {action:"open", url:"http://localhost:5173/connessioni"}`; wait for the
   heading.
2. Assert the prompt field contains `https://iam-app.lorenzo-baronio.workers.dev/mcp`
   (`preview_debug {action:"evaluate"}` on
   `document.querySelector('textarea[aria-label="Prompt per l\'assistente"]').value`).
3. Assert the activity list contains the write you made in another journey
   (e.g. `Creato: …`) with the badge **Sito**, the actor email and the detail.
4. Nothing on this page writes state: an empty activity list is legal for a
   fresh local D1 (`Nessuna attività registrata.`).

## Gotchas

- The prompt names the production endpoint
  (`https://iam-app.lorenzo-baronio.workers.dev/mcp`), not the current origin.
- **The MCP tool surface is `verified-unreachable` from the browser alone.** It
  needs a real MCP client that completes OAuth 2.1 + PKCE with consent; do not
  synthesize a token, hit `/mcp` with a hand-made header, or call the tool
  handlers directly and call that a pass. Record the prerequisite instead.
- `/mcp` answers every non-POST method with 405 and `Allow: POST` — that is the
  `/api` contract's sibling and is covered by `worker/routes/http.test.ts`, not
  by a browser journey.
- The endpoint shown is the **current origin**, so on a preview deployment it
  reads that deployment's host: comparing it to `wrangler.jsonc`'s `APP_URL` on
  localhost is a mistake.
- Copy uses the clipboard API; a headless context may refuse it. A refused
  write shows the toast *Copia non riuscita. Seleziona il testo e copialo a
  mano.* and the button does not switch to **Copiato**
  (`src/pages/connections.tsx`). Verify the field's value, not the toast.
- `/consent` is session-protected and normally reached only by an assistant's
  authorization request; opening it directly is not proof of the flow.
