# JobAdder migration into HyPlug

The goal is an external tool that moves approximately 80,000 candidates and
all obtainable related JobAdder records/files while retaining source values.
JobAdder API access is available. The owner explicitly requires existing fields
to stay unchanged: do not clean notes, normalize salary, merge duplicates,
rename statuses, infer employers or run AI enrichment during migration.

## Implemented: external source extraction

The extraction tool lives in its own repository,
[khoryik96-creator/MigratorX](https://github.com/khoryik96-creator/MigratorX)
(source in `source/`, the Windows build at its root). It is a Go module with an embedded local
browser interface, Windows x64 build and encrypted SQLite/object workspace.
It needs no Docker, Python or HyPlug database. Discovery remains available;
full extraction adds durable list/detail/file tasks, original byte preservation,
record observations and relationship pointers, native downloads and a coverage
report for all 30 areas and all 240 documented GET routes.

The API extraction engine uses bulk equivalents explicitly named in the route
report, expands actual typed identifiers, includes retained inactive/closed/old
partitions, and checkpoints each page plus discovered work atomically. Every
successful response and native file is stored before indexing. Unknown fields,
precision, rich text and original names remain in authoritative raw objects.
All observed representations are retained; no person/company deduplication,
salary rewriting, CV parsing, enrichment or source writes occur.

`Pilot.bat` runs a bounded pilot in its own `pilot-v2` workspace: up to 20
candidates chosen by JobAdder ID or candidate page link, with their CVs, notes and note attachments,
exported as a manifest plus object parts for a first staging import. The
workspace passphrase must be 8–1024 characters (scrypt-derived AES-GCM key).

Provider intake preserves original uploads and ZIP members; CSV, JSON and JSONL
support streaming row indexing, including BOM-marked UTF-16 CSV. Unsupported
formats remain archived with **needs adapter**, not fabricated records. The
owner does not yet have an export or know its format. SQL Server backups and
PST need a later format/schema adapter or logical export. Uploaded sources are
unverified and never automatically resolve a scope area.

Downloads comprise a manifest ZIP (all request statuses, source metadata,
record observations, relationship and provider-row indexes) plus object ZIP
parts, with original names mapped separately from safe object paths. Parts
are verified before headers and downloaded natively, avoiding browser RAM
proportional to account size. Native redirects allow only HTTPS JobAdder/object
storage hosts, with credentials stripped across hosts. Arbitrary record links
are retained as data and never followed.

OAuth source identity uses the account/instance IDs from the server-side token
response plus the verified current API user; optional missing account names do
not prevent connection. Legacy checkpoint keys are preserved only after matching
the original source, and refresh cannot switch known agency/instance/API
identity. Callback failures display safe stage-specific guidance beside the
connection controls, without provider descriptions, codes or credentials.

OAuth refresh rotation, persistent provider cooldowns, source binding, private
loopback sessions, exclusive workspace locks, pause/resume, synthetic demo and
Linux/Windows CI (in MigratorX) are retained. Encrypted objects use independently authenticated
1 MiB frames with a final size/hash commitment, detecting tampering/truncation.
Operational IDs/statuses/paths remain plaintext SQLite metadata; sensitive
record bodies, credentials and original filename/header metadata are encrypted.

See [operating instructions](https://github.com/khoryik96-creator/MigratorX#readme) and the
[full-account scope and source limits](jobadder-extraction-scope.md).
The bundled `extraction_routes.json` is a snapshot of the
[public v2 specification](https://api.jobadder.com/v2/openapi.json), not evidence
of live account access. Tests and screenshots use synthetic data only.

## Implemented: the archive in HyPlug (1.193.0, part 1 of 2)

HyPlug reads MigratorX's export itself (the `jobadder` module; its reader,
`internal/export`, is written from MigratorX's documented format, with no
MigratorX code copied):

```
hp jobadder-import -company tnt_... [-dry-run] manifest.zip part-1.zip part-2.zip ...
```

- **Integrity first.** Every part the manifest lists must be given once and
  no other; each part must hold exactly the objects its list says; every
  object's length and SHA-256 are checked before anything is written, and
  again as it is read. An export that fails is refused, naming the parts or
  objects, and nothing is written.
- **Streaming.** ZIP members are read as streams into temporary tables on
  one connection, then written in batches of 200 (files 20) through
  `database.InTx` as the company, one audit entry a batch (ids and counts).
  Memory stays flat whatever the account's size.
- **Exactly as extracted.** Each JobAdder candidate's profile (their own
  record, else their row in a list) is kept byte for byte in `jobadder_person`,
  with the fields HyPlug searches by read from it; their notes in
  `jobadder_note` (linked to the people they are about) and their files and
  note attachments in `jobadder_file`, each checked for viruses as it is
  stored (one with a virus, or over 256 MB, is not kept and is named).
  Nothing is cleaned, renamed, merged or worked out, and no AI runs.
- **Pay apart.** Salary and rate fields are taken out of the stored record
  into `jobadder_person_compensation` (with the original record), under the
  same database rule as candidates' salaries: only roles with
  `candidates.compensation:read` read it, and the AI's database role has no
  grant on any archive table.
- **Idempotent.** People, notes and files are keyed by JobAdder's ids within
  the company: a second run adds what is new, changes what changed and leaves
  the rest; a person already brought into HyPlug keeps their archive row as
  it was. `-dry-run` checks everything and prints the same counts, writing
  nothing.

Archive people are found by candidate search and the top search ("From
JobAdder · last active <year>"); their read-only page offers **Bring into
HyPlug**, which runs the one duplicate check (join, filling only empty fields,
or create), copies their notes and résumés and links the archive row to the
candidate. Imported dates never send an email or start an automation,
reminder or invoice (see [features](features.md#3-candidates)).

Part 2 (not built yet) is the rest of the account: companies, contacts, jobs,
applications and placements, and the reconciliation report below.

## Remaining projection, import and reconciliation

```mermaid
flowchart LR
  JA[JobAdder API / provider exports] --> Read[Go source extractor]
  Read --> Raw[Encrypted originals and native files]
  Read --> State[SQLite checkpoints and source indexes]
  Raw --> Check[Coverage and integrity reconciliation]
  State --> Check
  Check --> Plan[Reviewed destination projection]
  Plan --> Import[HyPlug migration API]
  Import --> HP[HyPlug records and relationships]
  HP --> Verify[Reconciliation and cutover report]
```

The extractor does not claim a verified full-account backup: email threads,
communications, personal settings, templates, full privacy/audit history and
purged records cannot be inferred from note counts or public API availability.
A provider export must be reconciled against source IDs and attachment versions.
There is no automatic delta snapshot: use a new pass with overlap and a final
freeze/export at cutover; offset pagination can drift while JobAdder changes.
Destination projection beyond candidates, schema-specific backup adapters,
the import of the rest of the account and final reconciliation remain
separate implementation stages.

### 2. Preview the destination without changing source values

Maintain two layers: immutable original JobAdder evidence and a separate,
versioned HyPlug projection. Map destination IDs without replacing source
IDs, labels or raw values. Unsupported fields remain accessible in source
metadata or a source-record view; they are not silently discarded. Preserve
original authors/timestamps even when authors no longer have active accounts.

Use `(source account, entity type, source ID)` as the migration identity.
An email address is not a safe deduplication key. Existing HyPlug uniqueness
constraints require explicit conflict handling: show conflicts for review,
retain the complete source record and do not overwrite an existing candidate
or company. No automatic merge, typo correction, salary recalculation,
industry recognition, CV parsing or outgoing emails.

### 3. HyPlug import boundary

Build an authenticated Go migration module through contracts first, following
AGENTS.md. The external tool must not write directly to HyPlug tables.
Tenant-scoped permissions, compensation privacy, row-level security and audit
rules apply to imported records too. Never place salary values in audit logs.

Use idempotent import batches, a durable source-to-destination ID registry and
atomic record/registry transactions. Import users/lookups, companies/contacts,
candidates/files, jobs, applications, history and placements in dependency order.
Unresolved references remain visible and retryable. Imported ownership must
not grant sign-in access automatically. Replaying a successful task must not
duplicate a record, file, note or relationship. Prevent notifications and other
normal-create side effects during a migration through explicit service rules.

### 4. Reconcile and cut over

Start with a small representative pilot including duplicate emails, custom
fields, missing users, multiple CVs, non-ASCII names, salaries and old history.
Compare record IDs/counts, field values, relationships and file checksums.
Report exact exceptions, not just a success percentage. Keep JobAdder available
until the owner reviews the reconciliation.

Whether JobAdder remains active during the migration is not yet confirmed.
Support an initial snapshot followed by a delta/reconciliation pass; use source
modification filters only where documented and include overlap. Stable ordering
and a final inventory must detect pagination drift and missed/deleted records.
If no reliable change feed exists, schedule a final source freeze/export before
cutover. Source deletions must never cause automatic destination deletion.

## Local security and operations

Credentials and original responses are encrypted, but operational SQLite
metadata is plaintext. Use a private local directory and disk encryption.
Downloads are unencrypted and must be treated as private account exports.
Archives are fully prepared and verified outside the application lock before
headers are sent. Their private temporary staging file is unlinked on Unix or
uses delete-on-close on Windows, including process termination. Download writes
are bounded, and shutdown cancels handlers before closing their workspace.
Passphrases cannot be recovered. Stop the tool before backing up the whole
workspace. Use separate workspaces for different accounts/API users.

The local interface requires a random session key, rejects other origins/hosts
and never follows cross-host provider redirects with bearer credentials. API business
calls are GET only; token requests are POST to JobAdder's authorization server.
There is no telemetry or AI traffic. A Windows package needs only the executable,
launchers and instructions, not the HyPlug source tree.
