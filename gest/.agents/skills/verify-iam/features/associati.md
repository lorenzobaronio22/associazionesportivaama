# Associati

The member register: the list, the create/edit dialog, archiving and restoring.
This is the primary surface of the app and the first thing a session sees.

## Sub-features

- List, newest additions appended sorted by name (`it` locale).
- Search by name, email or codice fiscale (200 ms debounce).
- **Cessati** toggle: include archived/former members.
- Role filter (every value of `RUOLI`) — client-side on the loaded list.
- **Calcola su**: which card type drives the renewal column. Persisted per
  browser (`localStorage["iam-app.cardTypeView"]`) and mirrored in the URL as
  `?tipo=ama|csen_member|csen_technician`.
- Create member (only the name is required) and edit every field.
- Archive (**Archivia**) and restore from **Cessati**.
- Per-row derived state: role badge, renewal badge + expiry, missing-fields hint.

## How to get to it (user POV)

1. Sign in (see `../SKILL.md`, Drive) → the app opens on `/`, titled **Associati**.
2. Or click **Associati** in the sidebar. The sidebar is collapsed to an icon
   rail on narrow screens; **Apri o chiudi il menu** toggles it.
3. **Aggiungi associato** (the `+` button, aria-label always present) opens the
   **Nuovo associato** dialog. The icon-only button is the same control the
   empty state offers as **Aggiungi associato**.
4. Edit: **Modifica <nome>** on a row. Archive: **Archivia <nome>**, then
   confirm **Archivia** in the dialog **Archiviare l'associato?**.

## Driving it with the browser harness

1. `preview {action:"open", url:"http://localhost:5173/"}` and wait for the heading
   **Associati**.
2. Read the count line: `N associati.` (`1 associato` in the singular), with
   ` (inclusi cessati)` while **Cessati** is pressed and ` · filtrato per ruolo`
   while a role is chosen. Note it before creating anything.
3. Click **Aggiungi associato**; wait for `role=dialog[name="Nuovo associato"]`.
4. `preview_page {action:"type"}` into `#member-name` (`Nome e cognome`) and, optionally,
   `#member-email`. Leave the rest at defaults: ruolo **Socio**, stato **Attivo**,
   paese **IT**.
5. Click **Registra**. Wait for the dialog to disappear.
6. Assert on a fresh snapshot: the count line went up by one, and a row with the
   name and the email shows `Socio`, `Senza tessera` and the `N dati mancanti: …`
   hint. The row is the same markup at every width: an `<li>` in the list card,
   with the name, the contact line and the badges wrapped under it (measured
   2026-12-12 at 1281 px: the page has no `<table>`). Match on text and
   aria-labels.
7. `preview_debug {action:"screenshot", savePath:".verification/<date>-associati/<name>.png"}`.
8. Prove the write in D1: `audit_log` has `members.create`, `source = web`,
   `actor_label` = the signed-in email, `detail` = `Creato: <nome> (Socio)`.
9. Cleanup: **Archivia <nome>** → **Archivia**, then assert the row is gone from
   the default list and present after pressing **Cessati** (aria-label **Mostra
   i cessati** while unpressed). The archive
   writes `members.delete` (a soft delete, `detail` starting `Archiviato: …`);
   **Ripristina <nome>** writes `members.restore`.

## Gotchas

- The list is one `<ul>` of `<li>` rows at every width — name on top, contact
  line, then role, renewal, birth and the missing-fields hint on a wrapped line.
  There is no table header and no `<tr>`; assert on names and aria-labels.
- Both the row action and the dialog's destructive button are called
  **Archivia**; wait for the dialog before clicking the second one, or the click
  lands on the row button instead.
- Search is debounced 200 ms: after typing, wait for the count line to change
  before asserting.
- `?tipo=` wins over `localStorage`, which wins over AMA. An unknown value falls
  back to the stored choice; there is no error.
- Archiving is a soft delete: the member and cards stay, `status` becomes
  `former`, and **Cessati** is the recovery path. A second archive is not a
  delete.
- The name is free text (max 80, whitespace collapsed). Two people may share a
  name; `codiceFiscale` is the unique field when set.
- Empty optional fields are sent as `null` (see `toPayload` in
  `src/lib/member-form.ts`) — an empty date is "unknown", not "today".
- The form is `noValidate`: the email is checked in the browser with the API's
  own rule before submit, and a bad address shows the message under
  `#member-email` (`#member-email-error`), not a browser bubble.
