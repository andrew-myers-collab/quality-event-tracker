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
```

Global options: `--store FILE` (default `./qet-store.json`), `--today YYYY-MM-DD` (default: env `QET_TODAY`, else the system date), `--format text|json`.

Exit codes: 0 = success; 1 = rule violation, `check` found an ERROR, or `overdue` found an OVERDUE item; 2 = usage, file, or parse error. Errors print one line to stderr, for example `QE001 NC-0001: OPEN -> CLOSED is not allowed`.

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

## Clocks

All date math uses calendar days in UTC, from `YYYY-MM-DD` strings only.

| Clock | Formula |
|---|---|
| Due date | `due = opened + targetDays[type][priority]` (a change of priority recalculates `due`) |
| Days open | `daysOpen = (closed or today) - opened` |
| Days left | `daysLeft = due - today`. OVERDUE when the state is open and `daysLeft < 0`. DUE SOON when `0 <= daysLeft <= window` |
| Complaint decision | `decisionDue = data.receivedOn + decisionDays`. OVERDUE while `data.reportabilityDecision` is empty and `today > decisionDue` |
| CAPA effectiveness | `effectDue = data.implementedOn + effectivenessDays`. In `EFFECTIVENESS_CHECK` this clock replaces the due date in the report |

Target days are example values. Put a `config.json` beside the store to change them:

```json
{"targetDays": {"NC": {"high": 30, "medium": 45, "low": 60},
                "CAPA": {"high": 60, "medium": 90, "low": 120},
                "COMPLAINT": {"high": 30, "medium": 45, "low": 60}},
 "effectivenessDays": 90, "decisionDays": 30}
```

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

Other codes: `QE001` transition not allowed, `QE002` required field missing, `QE003` no such record, `QE020` usage error, `QE021` file error, `QE022` parse error.

## Store format

One JSON file. The tool writes `FILE.tmp` first, then renames it over `FILE`, so a crash does not leave a half-written store.

```json
{"schema": 1, "next": {"NC": 7, "CAPA": 5, "COMPLAINT": 6}, "records": [
 {"id":"CAPA-0002","type":"CAPA","title":"Label smear on DEMO-1001","owner":"QE Lead",
  "priority":"high","state":"INVESTIGATION","opened":"2025-12-16","due":"2026-02-14","closed":null,
  "links":["NC-0001","CMP-0003"],"data":{"problem":"Smear on 4 of 50 labels"},
  "history":[{"at":"2025-12-16","from":null,"to":"OPEN","note":"created"}]}]}
```

IDs are `NC-0001`, `CAPA-0001`, and `CMP-0001` (complaints). `set` changes `title`, `owner`, `priority`, and any `data` field. An empty value (`field=`) clears a field. The tool manages `id`, `type`, `state`, `history`, `opened`, `due`, `closed`, and `links`, and `set` refuses them.

## Web page

`serve [--port N]` starts a read-only page on `127.0.0.1` only (default port 8080). It accepts GET only; other methods get 405.

- `/` one HTML page: counts by type and state, the overdue and due-soon table, and all records. No external scripts or fonts. All record text is HTML-escaped.
- `/api/records` all records as JSON.
- `/api/overdue?window=N` the OVERDUE and DUE SOON lists.
- `/api/records/<ID>` one record with its clocks (404 if missing).

## Design notes

- No dependencies: only `node:` built-in modules. No framework or bundler.
- Logic functions get `today` as a parameter. Only the CLI reads the system clock, so the tests are stable.
- Atomic writes: write to a temp file, then rename.
- Append-only history: every `new`, `set`, `move`, `link`, and `effect` adds one history entry with `at = today` to each record that it changes.
- `scripts/make-sample-data.js` builds the sample store through the real operations. Two link defects are added by hand to show `QE010` and `QE011`. A test makes sure that the committed file matches the generator.
- Record types and steps follow the names in ISO 13485:2016 clauses 8.2.2 (complaint handling), 8.3 (control of nonconforming product), and 8.5.2/8.5.3 (corrective and preventive action). The complaint fields follow the record content in FDA 21 CFR 820.35(a) (QMSR, effective 2 Feb 2026). The terms nonconformity, correction, and corrective action come from ISO 9000:2015 clause 3.

## Limits

- Single user. There is no file locking, so do not run two writers on the same store.
- No user accounts, login, or electronic signatures. The `owner` field is a role label only.
- The history is a simple change log. It is not an audit trail: anyone with file access can edit the JSON.
- No attachments, email, or edits through the web page.
- The tool does not decide reportability and does not submit regulatory reports.

## Data

All data is synthetic. "Acme Demo Devices", the `DEMO-` product codes, the clinics, and the roles are invented.

This tool is not a validated QMS system and does not make a process compliant.

## License

MIT. See [LICENSE](LICENSE).
