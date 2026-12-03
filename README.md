# quality-event-tracker

[![ci](https://github.com/andrew-myers-collab/quality-event-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/quality-event-tracker/actions/workflows/ci.yml)

## Problem

Small teams often track nonconformances (NC), CAPAs, and complaints in spreadsheets with no workflow rules. Records skip steps, and due dates pass without notice. This tool keeps these records in one local JSON file. It enforces a state workflow per record type, runs due-date clocks, and reports overdue items and effectiveness checks. It is a light tracker and a teaching model. It uses Node.js only, with no npm packages.

## Quick start

Requires Node 20 or later.

```sh
node bin/qet.js sample-data                 # writes ./qet-store.json (synthetic)
node bin/qet.js overdue --today 2026-03-01  # exit code 1 when items are OVERDUE
node bin/qet.js serve --today 2026-03-01    # read-only page on http://127.0.0.1:8080/
node demo.js                                # full demo on a temp copy
node demo.js --extended                     # also shows SCAR, lock, attachments and audit
node --test                                 # run the tests
```

Other commands:

```sh
node bin/qet.js init
node bin/qet.js new CAPA --title "Label smear on DEMO-1001" --owner "QE Lead" --priority high
node bin/qet.js set CAPA-0001 rootCause="Worn printer guide"
node bin/qet.js move CAPA-0001 INVESTIGATION --note "Started"
node bin/qet.js link CAPA-0001 NC-0001
node bin/qet.js show CAPA-0001
node bin/qet.js list --type CAPA --open
node bin/qet.js effect CAPA-0001 --result not-effective --note "Smear came back"
node bin/qet.js check
node bin/qet.js new SCAR --title "Burrs on DEMO-1001 housing" --owner "Supplier QE" --link NC-0001
node bin/qet.js scar-report --supplier "Demo Supplier A"
node bin/qet.js attach NC-0001 docs/photo-log.txt --note "Photos of the burr"
node bin/qet.js detach NC-0001 photo-log.txt
node bin/qet.js unlock
node bin/qet.js set NC-0001 lot=DEMO-L-0031 --audit
node bin/qet.js verify-audit
node bin/qet.js sample-data --with-scar --out qet-store-scar.json
```

Global options: `--store FILE` (default `./qet-store.json`), `--today YYYY-MM-DD` (default: env `QET_TODAY`, else the system date), `--format text|json`, `--audit` (see [Audit sidecar](#audit-sidecar)).

Exit codes: 0 = success; 1 = rule violation, `check` found an ERROR, `overdue` found an OVERDUE item, `scar-report` found an overdue supplier response, or `verify-audit` found a problem; 2 = usage, file, or parse error. Errors print one line to stderr, for example `QE001 NC-0001: OPEN -> CLOSED is not allowed`.

## Sample output

Real output of `node demo.js`. The demo copies `sample_data/qet-store.json` to a temp file, uses today = 2026-03-01, runs `overdue`, records a failed effectiveness check on CAPA-0003, and runs `check`.

```
OVERDUE (3)
  CAPA-0002  high  INVESTIGATION   due 2026-02-14   15 days late   QE Lead
  CMP-0002   low   EVALUATION      decision due 2026-02-14   15 days late   Complaint Coordinator
  CAPA-0003  medium  EFFECTIVENESS_CHECK effect due 2026-02-18   11 days late   Process Engineer
DUE SOON within 14 days (2)
  NC-0003    medium  REVIEW          due 2026-03-06   5 days left   Packaging QE
  CAPA-0001  medium  IMPLEMENTATION  due 2026-03-15   14 days left   Packaging QE
Effectiveness: CAPA-0003 not effective -> INVESTIGATION
Check: 2 ERROR, 4 WARN
```

## Workflows

Any open state can go to `CANCELLED` with a `--note`. `CLOSED` and `CANCELLED` are final. A refused move does not change the record.

NC (nonconforming product):

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> REVIEW
  REVIEW --> DISPOSITION: disposition = use-as-is | rework | scrap | return
  REVIEW --> CLOSED: disposition = no-action
  DISPOSITION --> CLOSED: disposition set
```

CAPA (corrective and preventive action):

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> INVESTIGATION
  INVESTIGATION --> ACTION_PLAN: rootCause
  ACTION_PLAN --> IMPLEMENTATION: actions
  IMPLEMENTATION --> EFFECTIVENESS_CHECK: implementedOn (date)
  EFFECTIVENESS_CHECK --> CLOSED: effectiveness = effective
  EFFECTIVENESS_CHECK --> INVESTIGATION: reopen
```

COMPLAINT:

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> EVALUATION: receivedOn (date)
  EVALUATION --> INVESTIGATION: decision + reportabilityDecision
  EVALUATION --> CLOSED: decision + reportabilityDecision + noInvestigationReason
  INVESTIGATION --> CLOSED
```

The labels show the `data` fields that a move needs (error `QE002` if a field is missing). `reportabilityDecision` (`yes|no`) is a decision that a person makes. The tool records the decision and runs its clock. The tool does not decide reportability.

`effect <CAPA_ID> --result effective|not-effective --note TEXT` works only in `EFFECTIVENESS_CHECK`. The result `effective` closes the CAPA. The result `not-effective` adds an entry to `data.effectivenessHistory`, clears `data.rootCause`, and moves the CAPA back to `INVESTIGATION`. The `opened` and `due` dates do not change.

SCAR (supplier corrective action request):

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> ISSUED: supplier + partCode + problem + issuedOn (date)
  ISSUED --> RESPONSE_REVIEW: responseReceivedOn (date) + supplierRootCause + supplierAction
  RESPONSE_REVIEW --> VERIFICATION: responseDecision = accepted + acceptedOn (date) + verificationPlan
  RESPONSE_REVIEW --> ISSUED: responseDecision = rejected + --note
  VERIFICATION --> CLOSED: verificationResult = effective + verifiedOn (date)
  VERIFICATION --> ISSUED: verificationResult = not-effective + --note
```

## Supplier corrective action requests (SCAR)

A SCAR asks a supplier to find the root cause of a problem with purchased product and to correct it. `new SCAR` makes `SCAR-0001`, `SCAR-0002`, and so on; `set`, `move`, `link`, `show`, and `list` work as for the other types. Link each SCAR to the NC or CAPA that started it (check `QE030`).

Reissue rule: each move back to `ISSUED` (a rejected response, or a not-effective verification) does these steps:

- It appends `{on, reason: "rejected" | "not-effective", note}` to `data.responseHistory` and adds 1 to `data.responseRounds`.
- It clears `responseReceivedOn`, `supplierRootCause`, `supplierAction`, `responseDecision`, and `verificationResult`.
- It sets `data.issuedOn` to today, so the supplier response clock starts again. `opened` and `due` do not change.

`scar-report [--supplier NAME] [--format text|json]` prints one block per supplier, sorted by name. Exit code 1 when a SCAR in the report has an overdue supplier response.

```
Demo Supplier A
  total 3  open 2  closed 1  cancelled 0
  response overdue 1 (SCAR-0002)  reissues 1
  mean days to response 10.0  mean days to close 67.0
Demo Supplier B
  total 1  open 1  closed 0  cancelled 0
  response overdue 0  reissues 0
  mean days to response 20.0  mean days to close -
```

- `reissues` is the sum of `data.responseRounds`.
- `mean days to response` is `responseReceivedOn - issuedOn`, over SCARs that have both dates. `mean days to close` is `closed - opened`, over CLOSED SCARs. A `-` shows that no SCAR has the data.

The SCAR sample is `sample_data_scar/qet-store-scar.json` (the base sample plus four SCARs for two invented suppliers). `lib/sample.js` function `buildScarSampleStore()` builds it, and `sample-data --with-scar --out FILE` writes a copy. The file is in its own folder because an older test expects `sample_data/` to hold one file only.

The steps follow ISO 13485:2016 clauses 7.4.1 (purchasing process), 7.4.3 (verification of purchased product), and 8.5.2 (corrective action). The module records a request and its clocks. It does not judge or rate a supplier.

## Clocks

All date math uses calendar days in UTC, from `YYYY-MM-DD` strings only.

| Clock | Formula |
|---|---|
| Due date | `due = opened + targetDays[type][priority]` (a change of priority recalculates `due`) |
| Days open | `daysOpen = (closed or today) - opened` |
| Days left | `daysLeft = due - today`. OVERDUE when the state is open and `daysLeft < 0`. DUE SOON when `0 <= daysLeft <= window` |
| Complaint decision | `decisionDue = data.receivedOn + decisionDays`. OVERDUE while `data.reportabilityDecision` is empty and `today > decisionDue` |
| CAPA effectiveness | `effectDue = data.implementedOn + effectivenessDays`. In `EFFECTIVENESS_CHECK` this clock replaces the due date in the report |
| SCAR response | `responseDue = data.issuedOn + scarResponseDays`. In `ISSUED` this clock (name `response`) replaces the due date in the report |
| SCAR verification | `verifyDue = data.acceptedOn + scarVerifyDays`. In `VERIFICATION` this clock (name `verify`) replaces the due date in the report |

Target days are example values. Put a `config.json` beside the store to change them:

```json
{"targetDays": {"NC": {"high": 30, "medium": 45, "low": 60},
                "CAPA": {"high": 60, "medium": 90, "low": 120},
                "COMPLAINT": {"high": 30, "medium": 45, "low": 60},
                "SCAR": {"high": 45, "medium": 60, "low": 90}},
 "effectivenessDays": 90, "decisionDays": 30,
 "scarResponseDays": 30, "scarVerifyDays": 90, "scarRepeatCount": 3, "scarRepeatDays": 365,
 "audit": false}
```

Example: a medium SCAR opened 2026-01-10 has `due = 2026-03-11`. With `issuedOn = 2026-01-15`, `responseDue = 2026-02-14`; on 2026-02-20 the SCAR is OVERDUE by 6 days on the `response` clock. With `acceptedOn = 2026-03-01`, `verifyDue = 2026-05-30`.

## Checks

`check` runs these rules over the whole store. It exits 1 if it finds an ERROR.

| Code | Level | Finding |
|---|---|---|
| QE010 | ERROR | A link points to a missing ID |
| QE011 | ERROR | A link is one-way (A lists B, B does not list A) |
| QE012 | WARN | Complaint decision clock is overdue |
| QE013 | WARN | Record is OVERDUE (due date, or effectiveness clock in `EFFECTIVENESS_CHECK`) |
| QE014 | ERROR | A CLOSED CAPA has no `data.effectiveness = "effective"` |
| QE015 | ERROR | `closed` is before `opened`, or a history date is before `opened` |
| QE016 | WARN | A CLOSED complaint with `decision = investigate` has no linked CAPA or NC |
| QE017 | ERROR | The state is not valid for the record type |
| QE030 | WARN | A SCAR has no linked NC or CAPA |
| QE031 | ERROR | A CLOSED SCAR has no `data.verificationResult = "effective"` |
| QE032 | WARN | SCAR supplier response clock is overdue (in `ISSUED`; replaces QE013) |
| QE033 | WARN | SCAR verification clock is overdue (in `VERIFICATION`; replaces QE013) |
| QE034 | WARN | A supplier has `scarRepeatCount` or more SCARs opened from `today - scarRepeatDays` to `today` (inclusive). Shown once per supplier, on the newest SCAR |
| QE040 | WARN | An attached file is missing |
| QE041 | ERROR | An attached file has changed (SHA-256 differs from the stored hash) |

`verify-audit` reports these codes:

| Code | Level | Finding |
|---|---|---|
| QE050 | ERROR | The audit chain breaks at `seq N` |
| QE051 | WARN | The store hash differs from the last audit line (the store changed outside the tool) |

Other codes: `QE001` transition not allowed, `QE002` required field missing, `QE003` no such record, `QE020` usage error, `QE021` file error, `QE022` parse error, `QE023` store is locked.

`checkStore(store, today, config, baseDir)` takes `baseDir` as an optional 4th argument. The CLI passes the store folder. Without `baseDir`, the attachment file checks (`QE040`, `QE041`) do not run.

## Store format

One JSON file. The tool writes `FILE.tmp` first, then renames it over `FILE`, so a crash does not leave a half-written store.

```json
{"schema": 1, "next": {"NC": 7, "CAPA": 5, "COMPLAINT": 6}, "records": [
 {"id":"CAPA-0002","type":"CAPA","title":"Label smear on DEMO-1001","owner":"QE Lead",
  "priority":"high","state":"INVESTIGATION","opened":"2025-12-16","due":"2026-02-14","closed":null,
  "links":["NC-0001","CMP-0003"],"data":{"problem":"Smear on 4 of 50 labels"},
  "history":[{"at":"2025-12-16","from":null,"to":"OPEN","note":"created"}]}]}
```

IDs are `NC-0001`, `CAPA-0001`, `CMP-0001` (complaints), and `SCAR-0001`. A new store has counters for NC, CAPA, and COMPLAINT only; the `SCAR` counter appears with the first SCAR. `set` changes `title`, `owner`, `priority`, and any `data` field. An empty value (`field=`) clears a field. The tool manages `id`, `type`, `state`, `history`, `opened`, `due`, `closed`, and `links`, and `set` refuses them.

## Write lock

Each command that changes the store (`new`, `set`, `move`, `link`, `effect`, `attach`, `detach`) first creates `FILE.lock` (for example `qet-store.json.lock`) and removes it when it ends, also after an error. The lock holds `{"pid": N}` for a person to read.

If the lock file already exists, the command stops with exit 2 and does not change the store:

```
QE023 -: store is locked (qet-store.json.lock); if no writer runs, delete it with "qet unlock"
```

The tool never breaks a lock by itself. `qet unlock` removes the lock file (exit 0, also when there is no lock). Read-only commands (`show`, `list`, `overdue`, `check`, `scar-report`, `verify-audit`) and `serve` do not use the lock. The lock is advisory: it stops two runs of this tool, not a text editor.

## Attachments

`attach ID FILE [--note TEXT]` records a reference to a file in `data.attachments` as `{name, path, sha256, bytes, addedOn}`. `path` is relative to the store folder, with `/` separators. The tool does not copy the file. A file above 50 MB, a missing file, or a second attachment with the same name gives exit 2. `detach ID NAME` removes the reference. Each command adds one history entry.

`check` reads each attached file again. It reports `QE040` when the file is missing and `QE041` when its SHA-256 hash differs from the stored hash.

## Audit sidecar

With `--audit` (or `"audit": true` in `config.json`), each successful change appends one line to `FILE.audit.jsonl`:

```json
{"seq":1,"at":"2026-03-01","cmd":"set","ids":["NC-0001"],"storeSha256":"…","prev":"000…000","hash":"…"}
```

- `at` is the tool date (`--today`), the same date as the history entry.
- `prev` is the `hash` of the line before (64 zeros for the first line).
- `hash = sha256(prev + JSON of the line without "hash", keys sorted)`.
- `storeSha256` is the hash of the store file after the change.

`verify-audit` walks the chain. Exit 0 = ok, 1 = a problem (`QE050` or `QE051`), 2 = no audit file or a file error.

This makes edits easy to see. It is not tamper-proof: a person with file access can rewrite both files and compute new hashes. It is not an electronic signature and it does not identify the user.

## Web page

`serve [--port N]` starts a read-only page on `127.0.0.1` only (default port 8080). It accepts GET only; other methods get 405.

- `/` one HTML page: counts by type and state (SCAR rows show only when the store has a SCAR), the overdue and due-soon table, and all records. No external scripts or fonts. All record text is HTML-escaped.
- `/api/records` all records as JSON.
- `/api/overdue?window=N` the OVERDUE and DUE SOON lists.
- `/api/records/<ID>` one record with its clocks (404 if missing).

## Design notes

- No dependencies: only `node:` built-in modules. No framework or bundler.
- Logic functions get `today` as a parameter. Only the CLI reads the system clock, so the tests are stable.
- Atomic writes: write to a temp file, then rename.
- Append-only history: every `new`, `set`, `move`, `link`, `effect`, `attach`, and `detach` adds one history entry with `at = today` to each record that it changes.
- `scripts/make-sample-data.js` builds the sample store through the real operations. Two link defects are added by hand to show `QE010` and `QE011`. A test makes sure that the committed file matches the generator.
- Record types and steps follow the names in ISO 13485:2016 clauses 8.2.2 (complaint handling), 8.3 (control of nonconforming product), and 8.5.2/8.5.3 (corrective and preventive action). The complaint fields follow the record content in FDA 21 CFR 820.35(a) (QMSR, effective 2 Feb 2026). The terms nonconformity, correction, and corrective action come from ISO 9000:2015 clause 3.

## Limits

- This is a light tracker for a small team, not a validated system. It makes no claim of compliance.
- Single user. The write lock (`QE023`) is advisory: it stops a second run of this tool, but not other programs or a text editor. A crash can leave a stale lock; remove it with `qet unlock`.
- No user accounts, login, or electronic signatures. The `owner` field is a role label only.
- The history is a simple change log. The optional audit sidecar makes edits easy to see, but it is not tamper-proof and it does not identify a person.
- Attachments are references only. The tool does not copy, back up, or open the files. A moved store folder breaks relative paths.
- No email and no edits through the web page.
- The SCAR module records requests and clocks. It does not rate suppliers or decide supplier approval.
- The tool does not decide reportability and does not submit regulatory reports.

## Data

All data is synthetic. "Acme Demo Devices", "Demo Supplier A" and "Demo Supplier B", the `DEMO-` product codes, the clinics, and the roles are invented.

This tool is not a validated QMS system and does not make a process compliant.

## License

MIT. See [LICENSE](LICENSE).
