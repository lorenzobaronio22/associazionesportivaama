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

1. `preview_open http://localhost:5173/` and wait for the heading **Associati**.
2. Read the count line: `N associati.` (`1 associato` in the singular). Note it
   before creating anything.
3. Click **Aggiungi associato**; wait for `role=dialog[name="Nuovo associato"]`.
4. `preview_type` into `#member-name` (`Nome e cognome`) and, optionally,
   `#member-email`. Leave the rest at defaults: ruolo **Socio**, stato **Attivo**,
   paese **IT**.
5. Click **Registra**. Wait for the dialog to disappear.
6. Assert on a fresh snapshot: the count line went up by one, and a row with the
   name and the email shows `Socio`, `Senza tessera` and the `N dati mancanti: …`
   hint. At this width the record is a `<tr>`; below 768 px the same record is a
   card `<li>` (measured 2026-12-09: the `tr` is visible at 1280, the `li` at
   600), so match on text and aria-labels, not on either tag.
7. `preview_screenshot` into `.verification/<date>-associati/`.
8. Prove the write in D1: `audit_log` has `members.create`, `source = web`,
   `actor_label` = the signed-in email, `detail` = `Creato: <nome> (Socio)`.
9. Cleanup: **Archivia <nome>** → **Archivia**, then assert the row is gone from
   the default list and present with **Mostra i cessati** pressed. The archive
   writes `members.delete` (a soft delete, `detail` starting `Archiviato: …`);
   **Ripristina <nome>** writes `members.restore`.

## Gotchas

- The list renders **cards below 768 px and a table above**, from the same state.
  Assert on names and aria-labels, never on `<td>`/`<li>`.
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
