# Servizi

The catalogue of services, their dated editions, and who is enrolled. Three
levels: service → edition → participation.

## Sub-features

- Service list (left column at `lg`, stacked below) with category badge and
  edition count; selecting one shows its detail.
- Create/edit/delete a service. A service with editions is refused — the past is
  history.
- Editions tab and archived-editions tab; create/edit, archive with
  confirmation when registrations are active, restore.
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
   **Salva**.
3. Select the service card in the left column → the detail card with
   **Modifica <nome>** / **Elimina <nome>** and the **Edizioni** /
   **Archiviate** tabs.
4. **Nuova edizione** → dialog **Nuova edizione**: `#edition-start` (required),
   `#edition-end`, `#edition-location`, `#edition-issuer`, `#edition-price` →
   **Salva**.
5. On an edition row, **Iscritti** opens the roster dialog **Iscritti — <service>**.
   Tab **Iscrivi** → `#enrol-member` (combobox), `#enrol-kind`, `#enrol-amount`,
   `#enrol-notes` → **Iscrivi**.

## Driving it with the browser harness

1. `preview_open http://localhost:5173/servizi`; wait for the heading **Servizi**.
2. **Nuovo servizio** → fill `#service-name` = `Collaudo Servizio` and
   `#service-category` = `event` → **Salva**. Assert the left column lists it
   with `0 edizioni`.
3. Select it, click **Nuova edizione**, set `#edition-start` to a date and
   `#edition-price` to `45,00` → **Salva**. Assert the row carries the date in
   the **Data** column, `—` in **Luogo**/**Ente** where empty, `45,00 €` in
   **Prezzo**, and an **Iscritti** button. The edition row has no registrant
   count — the count lives in the roster dialog's tab.
4. Click **Iscritti** on that edition → tab **Iscrivi** → choose a member in
   `#enrol-member` (type to filter), keep `standard`, amount `45,00` →
   **Iscrivi** → the dialog's tab now reads `Iscritti (1)` and the roster lists
   the name.
5. Assert the VAT cell: `Not subject` (the domain's `not_subject`) when the
   member has a valid card on that date, **Da determinare** otherwise. Do not
   accept a guess.
6. Cleanup: cancel the participation, archive the edition, then archive the
   service — in that order, because a service with editions is refused.

## Gotchas

- **Elimina <nome>** on a service with editions fails on purpose; the message is
  in the toast. Archive the editions first.
- Archiving an edition with active registrations opens a second confirmation and
  cancels them in the same call — the roster keeps their history.
- `#edition-price` is euro text parsed to cents (`readCents`); the price is a
  proposal, the participation amount is what a person owes.
- `#enrol-member` is a combobox: typing filters, an empty list says **Nessun
  associato trovato.** Deleted members are not offered.
- VAT is frozen on the participation: correcting a card later does not rewrite
  it. The only way to change it is **decideVat**, which demands a note for an
  override.
- `free` forces amount 0 and carries no regime; `donation` is `not_subject` by
  nature and is never counted as a fee to collect.
- Everything here writes `audit_log` with `source = web`; enrolling from an
  assistant shows the same rows with `source = mcp`.
