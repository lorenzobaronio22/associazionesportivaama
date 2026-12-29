# Servizi

The catalogue of services, their dated editions, and who is enrolled. Three
levels: service → edition → participation.

## Sub-features

- Service list with category badge and edition count (catalogue editions only).
  From `lg` up it is the left column and selecting one shows its detail beside
  it. Below `lg` the two are one screen each: the list is the page, a row opens
  the detail, and **Tutti i servizi** (top of the detail) comes back to the
  list.
- Create, edit and archive a service; **Archiviati** in the left column lists
  archived services and **Ripristina <nome>** brings one back. An archive is
  refused while the service has an edition still in the catalogue — an archived
  edition does not block it.
- Editions tab and archived-editions tab; create/edit, archive with
  confirmation when registrations are active, restore. An edition has an
  optional **Titolo** shown under the date row when present; the dialog field is
  `#edition-title`.
- Links per edition: **Link** on the edition row opens **Link — <service>**
  with `#link-name`, `#link-description`, `#link-url` and **Aggiungi link**.
  **Modifica link <name>** edits a link in place (**Aggiorna link**);
  **Archiviati** toggles archived links, each with **Ripristina link <name>**;
  archiving asks **Archiviare questo link?**. Links are validated as http/https
  URLs and an edition can have zero or many. Every update appends
  `edition_links.update` to `audit_log` with the field diff.
- Roster per edition: **Iscritti** list and **Iscrivi** tab (member combobox,
  contribution kind, amount, notes).
- Contribution kinds: `standard`, `donation`, `free` (free forces amount 0).
- VAT regime derived from a valid card on the edition's `startsOn`, frozen on
  the participation; `decideVat` recomputes or overrides with a note.
- Activity feed on `/connessioni` shows these writes.

## How to get to it (user POV)

1. Sidebar **Servizi** → `/servizi`, heading **Servizi**.
2. **Nuovo servizio** (top right, or in the empty state) → dialog **Nuovo
   servizio**: `#service-name`, `#service-category`, `#service-description` →
   **Salva**. An empty name shows **Il nome del servizio è obbligatorio.** inline
   under `#service-name` (`aria-invalid`, `aria-describedby`
   `service-name-error`), not as a toast.
3. Select the service card → the detail card with **Modifica <nome>** /
   **Archivia <nome>** and the **Edizioni** / **Archiviate** tabs. In a narrow
   window the detail replaces the list and **Tutti i servizi** returns to it.
   **Archivia <nome>** opens **Archiviare il servizio dal catalogo?** with
   **Archivia servizio**; the **Archiviati** toggle lists archived services
   (aria-label **Mostra i servizi archiviati**, **Nascondi i servizi archiviati**
   while pressed), each with **Ripristina <nome>**.
4. **Nuova edizione** → dialog **Nuova edizione**: `#edition-title` (optional),
   `#edition-start` (required), `#edition-end`, `#edition-location`,
   `#edition-issuer`, `#edition-price` → **Salva**. An empty `#edition-start`
   shows **Indica la data dell'edizione.** inline under the field (`aria-invalid`,
   `aria-describedby` `edition-start-error`), not as a toast.
5. On an edition row, **Iscritti** opens the roster dialog **Iscritti — <service>**.
   Tab **Iscrivi** → `#enrol-member` (combobox), `#enrol-kind`, `#enrol-amount`,
   `#enrol-notes` → **Iscrivi**.

## Driving it with the browser harness

1. `preview {action:"open", url:"http://localhost:5173/servizi"}`; wait for the heading
   **Servizi**.
2. **Nuovo servizio** → fill `#service-name` = `Collaudo Servizio` and
   `#service-category` = `event` → **Salva**. Assert the left column lists it
   with `0 edizioni`.
3. Select it, click **Nuova edizione**, set `#edition-start` to a date and
   `#edition-price` to `45,00` → **Salva**. Assert the new row: the date leads,
   `45,00 €` sits beside it, and the line under them carries `location ·
   issuer`, or `—` when both are empty. There are no **Data**/**Luogo**/
   **Prezzo** columns, and the row ends with an **Iscritti** button. The edition
   row has no registrant count — the count lives in the roster dialog's tab.
4. On the edition row, **Link** → **Aggiungi link** → fill `#link-name`,
   `#link-description`, `#link-url` → **Salva link**. Click **Modifica link
   <name>**, change the name, description and URL, then **Aggiorna link**.
   Assert the row shows the new values. Check the audit trail:
   from `api/`,
   `npx cf d1 raw 00000000-0000-4000-8000-000000000000 --local --persist-to
   .cloudflare/state --sql "select action, detail from audit_log where action =
   'edition_links.update' order by created_at desc limit 1"` returns `edition_links.update` with the diff
   (`Nome: <old> → <new>; Descrizione: <old> → <new>; URL: <old> → <new>`).
5. Click **Iscritti** on that edition → tab **Iscrivi** → choose a member in
   `#enrol-member` (type to filter), keep `standard`, amount `45,00` →
   **Iscrivi** → the dialog's tab now reads `Iscritti (1)` and the roster lists
   the name.
6. Assert the VAT badge on the roster row: **Fuori campo** (the domain's
   `not_subject`) when the member is active and holds a card valid on the
   edition's first day, **Da determinare** otherwise — also when the member is
   suspended, former or archived. The badge's tooltip carries the basis, and the
   row's muted line repeats it next to the amount. Do not accept a guess.
7. Cleanup: cancel the participation, then archive the edition. Archive the
   service too: an edition still in the catalogue blocks it, an archived one does
   not. The service is soft-deleted and comes back from **Archiviati** in the
   left column, next to the catalogue.

## Gotchas

- While the service has an edition still in the catalogue, the dialog says
  *"<nome>" ha un'edizione non archiviata: archivia prima quelle, poi il servizio
  può essere archiviato.* (plural: *N edizioni non archiviate*) and **Archivia
  servizio** is disabled. The API's own refusal message is *Il servizio ha
  edizioni non archiviate: archivia o elimina prima quelle.* With archived
  editions only the archive succeeds: the toast is **Servizio archiviato: lo
  trovi in «Archiviati».** and **Ripristina <nome>** brings it back
  (**Servizio ripristinato.**).
- A service is never removed: `DELETE /api/services/:id` sets `deletedAt`, and
  `POST /api/services/:id/restore` clears it. An archived service cannot get a
  new edition and cannot be edited until it is restored.
- Archiving an edition with active registrations opens a second confirmation and
  cancels them in the same call — the roster keeps their history.
- `#edition-price` is euro text parsed to cents (`readCents`); the price is a
  proposal, the participation amount is what a person owes.
- `#enrol-member` is a combobox: typing filters, an empty list says **Nessun
  associato trovato.** Deleted members are not offered. It starts empty on
  every open (placeholder **Scegli…**): choose a member before **Iscrivi**, or
  the field shows **Scegli l'associato da iscrivere.**
- VAT is frozen on the participation: correcting a card later does not rewrite
  it. The only way to change it is **decideVat**, which demands a note for an
  override.
- `free` forces amount 0 and carries no regime; `donation` is `not_subject` by
  nature and is never counted as a fee to collect.
- Everything here writes `audit_log` with `source = web`; enrolling from an
  assistant shows the same rows with `source = mcp`.
