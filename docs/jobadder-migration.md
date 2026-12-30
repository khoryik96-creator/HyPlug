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

## Implemented: the archive in HyPlug (1.196.0, part 1 of 2)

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
  it was, and gets their new notes and CVs (below, "People brought in
  already"). `-dry-run` checks everything and prints the same counts, writing
  nothing (it counts every new CV as taken: no file is kept to try).

Archive people are found by candidate search and the top search ("From
JobAdder · last active <year>"); their read-only page offers **Bring into
HyPlug**, which runs the one duplicate check (join, filling only empty fields,
or create), copies their notes and résumés and links the archive row to the
candidate. Imported dates never send an email or start an automation,
reminder or invoice (see [features](features.md#3-candidates)).

**Who they are** (1.262.0). JobAdder's emails are shared more often than
HyPlug's: a family, an office, a job board's address, or one made up to fill
the field (`noemail@…`). So the same email or LinkedIn profile is the same
person unless the names are clearly two people's (Mei Tan and Arif Rahman;
not Ben Lim and Benjamin Lim, nor when either has no name); the same phone
needs a name that agrees, as everywhere. Someone else at that address becomes
a candidate of their own, without the email (one candidate per email; the
archive page keeps it), and the two are put on Possible duplicates with "same
email in JobAdder" (at most five for one candidate: more say nothing new). The
same goes for JobAdder's own duplicates. Someone in HyPlug's **Bin** is not
brought in beside themselves: refused with why (`CANDIDATE_IN_BIN`), and
joined once restored.

**What else of their record** (1.284.0, `domain_extras.go`). The agency's own
drop-downs are read by their labels in `custom` (case and spacing aside):
Residential Status becomes the work authorization, IT Skills are added to the
skills (as JobAdder has them, also one not in the company's IT skills list),
and Currency goes with the salary, as JobAdder's own salary fields
(`employment.current.salary` and `employment.ideal.salary`: `rate`, `rateLow`,
`rateHigh`, `ratePer`) have none and HyPlug holds no amount without one. Only
what the profile lacks is filled, and a salary only when HyPlug has none of
theirs, current or expected: one it has is newer. Hardly any salary there has
its Currency chosen, so the agency decided what one without is in, by the
person's address: MYR for Malaysia or no country, SGD for Singapore (also when
only the city says so), and none for any other country. A Currency that is
chosen always comes first. A salary with no currency by these, no period or one
per week, or an amount with more than two decimals stays on the archive page,
and so does a Currency with no salary.
It is written as the system on behalf of whoever brings them in, so that their
own right to see salaries does not decide what comes along; the audit log says
that the salary changed, never the amount. Another of their JobAdder records
adds what the first lacks. The others (Industry, Industry Sub-Category,
Professional Qualifications) stay on the archive page.

**Which résumés** (1.262.0). A profile holds four CVs, so the newest come
along, by JobAdder's dates (one without a date last); the older ones, and one
larger than HyPlug takes, stay on the archive page, which the candidate's CV
tab links to. Each CV is placed by its own date (`document.id`, as a note's,
and `created_at`), so what search, the AI and formatting take as the newest
CV is: joined to a candidate, an old JobAdder CV goes behind the one a
recruiter uploaded.

**People brought in already** (`bring_later.go`). A team goes on in JobAdder
while it moves over, so each import also gives people already in HyPlug what
the archive has of them since: right after the files, whether or not the rest
is held. What was given is marked, a note per person
(`jobadder_note_person.live_at`, with the notes it became) and a résumé by
itself (`jobadder_file.placed_at`, with the CV it became), so it is given once,
and an import that stopped half way, or someone who was in the Bin meanwhile,
is caught up by the next. Each candidate is a transaction of their own that
waits for a merge of them (bringing in another record of theirs waits for it
likewise), and one that fails keeps only theirs for the next import. Notes are copied as Bring into HyPlug copies them, by whoever brought
the person in (the audit log says the import, `jobadder.brought_more`); a note
about two records of one candidate once. A new CV goes in front of
the first of theirs that it is newer than (`PlaceArchivedDocument`): by
JobAdder's dates for those the archive made (before 1.262.0 these were dated
the day they were brought in), and by the date here for the rest. One that is
newer in JobAdder stays in front of it: a file attached there again counts by
its last date, and so does one a person uploaded here that JobAdder has too
(1.280.1). On a full profile (four CVs of their own, or eight files) it
takes the place of the oldest of them, which goes to the Bin and stays on the
JobAdder page (`replaced_document` says which); never of one a person added, also when JobAdder has the same
file (`made_document` tells them apart), nor of one a person made the main CV.
One that is the main CV by itself (the first brought in, 1.303.0) goes last,
and the newer one is the main CV then. When there is
none, it has no date or HyPlug does not take it, it stays on the JobAdder page
and is counted, and no CV gives its place. Undoing a merge takes what came for
the duplicate since the merge back to them; a note or file that is also the
other's stays there, and the next import gives the duplicate theirs. While the
merge can be undone, such a CV changes nothing on the kept one's profile by
itself (`GivenForDuplicate`: the undo could not take that back); after the undo
it counts for the duplicate, and once the merge can no longer be undone, for
whoever has it then (`follow_undo.go`). Any CV read while its candidate is in
the Bin counts once they are back (1.280.1). The details saved with the CV are
used (`document.count_reading`), so nothing is paid; only one without any is
read. A work history that a person changed since the CV was read stays. The kept one's own newest CV counts
beside it meanwhile. What only counted as the kept one's because the duplicate
had it already comes for them with the next import after an undo. A CV of either's that went to the Bin to make room comes
back with the undo where there is room, unless someone put it there. A file
gone from the server's disk is tried again by the next import. Someone brought
in before their work status, IT skills and salary came along (1.284.0) is given
those once (`jobadder_person.extras_at`), from their record as it was then; not
while a merge into them can be undone, as the undo needs the profile as the
merge left it. A newer CV updates the profile once it is read, as one uploaded
does. No webhook is told of what the import wrote and no paid AI reads the
CVs. What changed in JobAdder's own fields (a phone, a title), a note copied
before and changed there since, files that are not CVs and notes' own files
are not passed on: once here, the candidate's details are HyPlug's own.

A copied note is history, not new work. It keeps the date JobAdder gave it
(today's when JobAdder gave none, never a date still to come), so the
timeline shows it where it happened and "Last contact" says "Note from
JobAdder" with that date, not today and not by whoever brought it in. It is
marked `imported_from = 'jobadder'` and shows a small **From JobAdder** tag
("brought in by" its bringer in the reader). Its id is made from that date
(`new_id_at`), so notes listed by id stay in date order; a note too long for
one HyPlug note is split into parts a millisecond apart, so they keep their
order. It never counts as the bringer's activity: reports and the
dashboard's call counts, Catch me up and the companies' and contacts' last
touch leave it out, and it tags or reminds no one (the Today list).
Viewing an archive person's pay counts in the log of who was shown a salary
(Settings › Audit log › Salary views: "Opened a JobAdder record with pay").

The link follows the candidate: merged into another, their archive row (and
the placements about it) moves to the one kept, and back if the merge is
undone. Deleted for good from the Bin, their archive row is emptied for good
too (`erased_at`: record, pay, notes only about them and their files gone,
the file contents removed from storage), so they are not found or brought in
again and a later run leaves them out ("deleted for good in HyPlug"); a
placement about them keeps the name JobAdder gave. Since 1.262.0 that is also
so of someone still in the archive who is that candidate by the rules above
(added by hand, by a CV or by applying), unless another candidate is them too.
Someone deleted for good before 1.262.0, or before the import, cannot be
recognised: HyPlug kept nothing to know them by, and they come in as new.

## Implemented: clients, jobs, placements and invoices (1.196.0, part 2 of 2)

The same command, after the people, notes and files, reads JobAdder's
companies, contacts, jobs, placements and jobs' invoices (each record at its
best: its own request, else its item in its own listing, else in another's),
keeps each as extracted in `jobadder_record` (pay fields apart in
`jobadder_record_pay`, as a person's) and writes the HyPlug records it is,
through each module's own import function in the batch's transaction:

- **Companies and contacts** are found among HyPlug's by the duplicate rules'
  exact keys only: a company by its website's address (its key, as the company
  search's), else its LinkedIn page (1.271.0), else its name in any case or
  accents (by its page or name, one in HyPlug before one in the Bin); a contact by their email in
  any case, else the same name words at the same company. Never a lookalike,
  never merged. A contact found is left exactly as it is, and a company found
  gets only its empty fields filled in and its files added (1.271.0, below);
  otherwise one is made from the record, marked `imported_from = jobadder` (a website kept only when
  written with `http://` or `https://` in lower case, as HyPlug holds one; an
  email marked not checked yet, no mail server asked). A company JobAdder only
  names inside a contact or job is made from that name. Either way it is found
  or made once: later runs keep the newer extraction in the archive and leave
  the HyPlug record alone. A contact of no company stays in the archive.
- **HyPlug's Bin.** A company or contact found in HyPlug's Bin is not used, and
  none is made beside it (one of the same name or email would stop its
  restore). It stays in the archive with what hangs off it: a company's
  contacts, a job of that company or contact, and the job's placements and
  invoices (kept, on no job). So does what a run would put on a company,
  contact or job brought over by an earlier run and binned since; a job made
  before is left as it is. They are counted ("in HyPlug's Bin") and wait: once
  it is restored, a later run brings them in; deleted for good after its 30
  days, it goes as anything else in the Bin does.
- **Jobs** are made on their company and contact (only one who works at that
  company in HyPlug: one found by email may work elsewhere) with JobAdder's
  status kept as written (`source_status`) beside HyPlug's reading of it:
  filled when it says filled or placed, closed when it says closed, cancelled,
  lost and the like, on hold when it says on hold (in any case or spacing: "On
  Hold", "OnHold"), open when it says open or active, else by its "active" flag
  (closed when there is none). A newer extraction changes a job only if no one
  has changed it in HyPlug since (its version is the one the import left; a
  merge that moved it is a change). Its intake day is the day it was made in
  the agency's time zone. A job of no company stays in the archive.
- **Placements** are made on their job, about their archive person (the live
  candidate once brought in; the name JobAdder gave when the export has no
  profile), with their start and end (the days as written, whatever zone they
  carry; an end before the start stays in the archive), guarantee (its days, or
  its end day less the start; at most 365), permanent or contract, standing or
  cancelled (and JobAdder's status as written). Their salary (`rate`,
  `ratePer`, `currency`) and fee (`fee.amount`, `fee.percent`, `fee.currency`,
  or `feeAmount` beside them; a fee with no currency is in the salary's) go to
  `placement_money` only as HyPlug can hold them exactly as written: an amount
  with at most two decimals, a three-letter currency, a percentage only beside
  its amount and a salary. Nothing is worked out; one that cannot be kept stays
  in the archive and is counted ("a salary or fee HyPlug cannot hold as
  written"). A placement of no job, or with no start date, stays in the
  archive.
- **Invoices.** HyPlug has no invoices of its own (a placement carries its
  invoice's number, date and status), so each of a job's JobAdder invoices is
  kept in `jobadder_invoice` with its number, date, amount and currency as
  written, on its job (put there by a later run when the job came later),
  behind `placements.fees:read`.
- **Nothing fires.** The importer audits as `jobadder.*` (ids and counts only),
  which no webhook or automation listens for; it queues nothing. Imported
  placements are read-only in HyPlug (no change, no invoice, no invoice
  email), never in the forecast's "to invoice" or the invoice sweep, never
  overdue; their invoice counts as JobAdder's (Invoiced in JobAdder): the fee
  totals (`inJobAdder`) add their fees up apart, in what was billed but not
  in what is owed or paid. Their job title and company come from the job
  when JobAdder's placement gave only its id.
- **Counted.** The reports (placements and fees per recruiter, "no one" for
  these) and a client's all-time billing include imported placements; the
  activity reports (what users did) do not.
- **Kept.** A client whose jobs have imported placements cannot go to the
  Bin (deleting it for good would delete its jobs and their placements),
  just as one with placements made in HyPlug.
- **Practice run.** `-dry-run` runs the whole import in one transaction rolled
  back at the end (so its counts are the run's) and prints, besides the counts
  (with a line for those waiting on HyPlug's Bin, when there are any), every
  year's jobs (by when made, in the agency's time zone), placements (by start)
  and invoices (by date), with the fees of the placements not cancelled and the
  amounts invoiced per currency, to set beside JobAdder's own reports. Fees
  appear only in this output, never in a log or the audit trail.

Recruiters are not matched to HyPlug users yet (imported placements credit no
one); the reconciliation report below is not built.

## Implemented: job applications (1.286.0)

Who was on which job in JobAdder, and how far they got
(`import_applications.go`, `domain_applications.go`; the pipeline module's
`imported.go` puts them on). Each application is kept as extracted in
`jobadder_record` (entity `applications`) for everyone the archive has, also
while the rest is held, and their JobAdder page lists them all in JobAdder's
words (**Jobs they were on**, `pipeline:read`).

- **On its job.** It becomes a HyPlug application once its person is in HyPlug
  and its job is live, whichever comes last: as they are brought in (one,
  many or everyone), at the end of the release that makes the job live, or at
  the end of an import for people in HyPlug already. Each person is a
  transaction of their own; one that fails, or is in the Bin, gets theirs with
  the next import. `target_id` is the application it became, and it is made
  once: someone taken off the job here is not put back. Someone on that job
  here already stays as they are; of two applications there to one job, the
  one that moved last says how far they got. One on no job there (only on a
  job ad) stays on their page.
- **Steps.** The owner's mapping: Applied and Sourced are Applied; A
  Possibility, Left message to call and Internal Interview are Screening;
  Resume Submitted is Submitted; Client Interview 1, Client Interview 2/3/4,
  Final Interview and Reference Checking are Interview; Offered is Offer;
  Placed PERM and Placed CONTRACT are Placed. A job that follows the
  company's default stages, with no one on it yet, gets these thirteen as its
  own, copied from a stage template named **JobAdder** (made with the first
  one, not the default; a company's own template of that name is used as it
  is). On a job with stages of its own, they are at the stage of the same
  name, else at that kind's first.
- **Ended.** Withdrew application is Withdrawn, and To Be Rejected, Offer
  Rejected and every Unsuccessful is Rejected, with JobAdder's name of it as
  the reason's note. A status named otherwise goes by its words, else by what
  JobAdder says of it (rejected, its workflow stage, active or not).
- **Dates.** Added when it was made in JobAdder and at its step since it last
  changed there, both in the history too, done by no one here. Where it came
  from (LinkedIn, JobStreet, a referral) is kept for those who applied; one a
  recruiter added has none.
- **As in JobAdder, until someone here moves it** (`application.as_in_jobadder`).
  A later import moves it on as JobAdder has since, unless it has been moved
  here, or has an interview, an offer, a placement or a client link. One in
  HyPlug's Bin just then moves with the next import after it is restored, and
  of two merged candidates on one job, the place kept moves on as either has
  there. Until
  then it is history: it is on the board and in the counts per stage, but no
  reminder, Today list or "waiting too long" names it (its days in the stage
  stay plain, never amber or red), a CV read does not
  have the AI score it, and the revenue forecast counts it only on an open
  job and not once placed.
- **Nothing fires.** The importer audits as `jobadder.applications_imported`
  and `jobadder.applications_put` (ids only); no webhook, automation, email or
  paid AI starts.
- **Placements.** An imported placement is shown as that person's on that job
  (`GET /v1/placements?applicationId=`), and no second one can be recorded
  while it stands: its fee is counted already.
- Deleted for good in HyPlug, their applications go from the archive with
  them; `hp jobadder-clear` removes those of the people it removes.

## Implemented: holding, the archive list, bringing many in and clearing (1.205.0)

- **Archive only, then release.** `hp jobadder-import -company tnt_… -archive-only manifest.zip part.zip…`
  imports as usual but holds the companies, contacts, jobs, placements and
  invoices in the archive (left out as `held` on `jobadder_record`, with their
  rows as extracted), so nothing new shows on Companies, Jobs or Placements.
  People are kept in the archive as always. The hold is remembered per
  company (`jobadder_hold`, migration 00311): every later run for it holds too,
  until `hp jobadder-release -company tnt_… [-dry-run]` brings what is held in
  through the same per-module steps and rules as a plain run (the same
  duplicate checks, the Bin, a placement's money), links held invoices to
  their jobs, and ends the hold. One already live (from a run before the hold)
  is left as it is while held, and a plain run updates it after the release.
  `-dry-run` keeps working with a hold (it prints what is held), and
  `hp jobadder-release -dry-run` prints what a release would bring, in a
  transaction rolled back.
- **Already in HyPlug.** The archive list (`#/jobadder`, `GET /v1/jobadder/people`
  with `show` = `all`, `new`, `in_hyplug` or `possible`) and an archive
  person's page say whether they are a candidate already, by the candidates'
  own duplicate check (the same email or LinkedIn profile, unless the name is
  clearly another, or the same phone and a name that agrees; any of them with
  another name is a possible match), with a link to that candidate. It is read
  a page at a time in three queries (`candidates.ArchiveMatches`, passed in
  from `internal/app`), on keys kept on `jobadder_person` (lower-cased email,
  LinkedIn profile, the phone's last nine digits) so 30,000 people stay quick.
- **JobAdder's own duplicates.** Records JobAdder kept twice (another id, the
  same email or LinkedIn unless the name is clearly another, or the same phone
  and a name that agrees) are listed on each other's page ("Also in JobAdder
  as …"). Bringing one in brings the others in too, as the same candidate:
  their notes (once each) and files are added, the candidate's empty fields
  are filled from each (its accepted CV fixes too, 1.262.0), and each record
  is linked to it. Whoever is found only by what the second one knew (its
  phone) comes along too.
- **Bringing many in.** From the list, the people ticked, or everyone the
  search and filter find (up to 200), are brought in by a job on the core
  queue (`jobadder.bring_batch`, `jobadder_bring_batch`), each in its own
  transaction as the recruiter who asked (`candidates:create`; a role that
  cannot change candidates is refused by the same duplicate rules as one at a
  time). The list shows how far it got and then what it did: made, joined,
  and refused with why.
- **Clearing the archive.** `hp jobadder-clear -company tnt_… -dry-run` says
  what would go; with `-yes` it removes, in one transaction, the archive
  records never brought in or made live: people not brought in and not on an
  imported placement, their notes and stored files, held or left-out
  companies, contacts, jobs and placements, their job applications, invoices
  on no job and runs no longer used. Live records and the archive rows linked to them are never
  touched; the audit trail has the counts only.

Not built: an owner setting hiding archive people from candidate searches
(it needs its own setting and screen).

## Implemented: the archive's CV check (1.206.0)

JobAdder's own fields are often wrong in ways a person's résumé is not: a
candidate named after their file ("Resume", "CV Final"), JobAdder's placeholder
("JobAdder Candidate"), an email typed as the name, one word where the CV gives
the whole name, or a job title years old. Before anyone is brought in, the
résumés are read and what they say is compared with JobAdder's fields.

**Reading.** `hp jobadder-read-cvs -company tnt_... [-limit N] [-again]
[-ai N] [-dry-run] [-wait 10m]`, or **Read the archive's CVs** on the Archive CV check
page (`#/jobadder/cv-check`, owners and admins: `jobadder.cv_check:manage`),
queues each archive person's newest résumé (a file JobAdder typed as a résumé
first, else their newest file of their own, by JobAdder's date; one larger
than an upload is left out and counted). A text, RTF or ODT file is read on
the server; others are read by the AI worker (`jobadder.cv_extract`). The
text is then read as a CV uploaded to HyPlug is (`jobadder.cv_read`: the
rules and the learned scorer), but with no paid AI unless an owner or admin
chose it for some of them ([below](#the-paid-ai-for-some-of-them-12544)). What it read is
checked against the text (values not found in it are dropped) and kept beside
the archive person (`jobadder_cv_reading`, migration 00312, row-level security:
`documents:read` and candidate scope All, as their files). Nobody becomes a
candidate. A person read before is left (their newest résumé read or being
read) unless `-again`; a newer résumé from a later import, or a reading queued
over a day ago with no job left to do it, is read at the next run; one being
read, or still waiting its turn, is never queued twice. Each
reading has its own run key, so a late result of an earlier reading (a job
retried after the person was read again) is dropped, not saved over the newer
one. A résumé file gone from storage fails that person alone, and the run goes
on. A later import that changes a person sorts what was read of them again
against their new fields, keeping a decision made on the very same values;
their résumé is not read again unless it changed.

**Sorting** (`SortName`, `SortFields`: pure rules, unit tested on made-up
Malay, Chinese and Indian names). Names are compared word by word, ignoring
capitals, spacing, titles (Mr, Puan, Encik, Dato', Datin, Dr, Haji...) and
the joining words (bin, binti, bt, anak, a/l, a/p, s/o, d/o), with common spellings taken as one (Mohd and Muhammad, Abd and Abdul,
Nor and Nur):

- **Fixed from the CV** (used at Bring into HyPlug unless undone):
  JobAdder's name is not a name (a file or document word, its placeholder, an
  email, empty); the CV's name holds all of JobAdder's words and more ("Priya"
  to "Priya a/p Subramaniam", "Ahmad Faizal" to "Ahmad Faizal bin Hassan");
  or only capitals or spacing differ ("LIM KOK SENG" to "Lim Kok Seng"; a CV
  in capitals never replaces a name written properly).
- **Left as JobAdder has it**: the same name, JobAdder's is the fuller one,
  or the CV only adds a title ("Dato' Ahmad Faiz" for "Ahmad Faiz"). A title
  a fixed name keeps stays with the first name when it is split in two
  ("Dato' Ahmad" and "Faiz bin Ali").
- **Names that don't match their CV** (conflict): neither name holds the
  other ("Tan Wei Ming" in JobAdder, "Wong Siew Lan" on the CV: someone
  else's CV, or a changed name). The name stays JobAdder's until a person
  accepts the CV's, and none of that person's other fields are taken from
  that CV (accepting changes the name only). One word that is not in the
  CV's name is a conflict too, not a fix.
- **Job title, employer, location**: filled when JobAdder has none; replaced
  when the CV is newer than JobAdder's last update of the person (the résumé's
  date in JobAdder, else its latest job's start) and the two differ. **Email
  and phone** are only ever filled, never replaced.

**Review.** The Archive CV check page shows how far the reading is and the
groups with their counts ("212 names that don't match their CV", "380 names
fixed from the CV"), conflicts first; each row is JobAdder's value beside the
CV's, with **Accept** and **Skip**, **Undo** for a fix in use, and **Accept
all** / **Undo all** for a group (`jobadder_cv_fix`; a person's decision on
the same values stays when the résumé is read again). An archive person's page
shows the same under **From their CV**. Only people still in the archive
change; once brought in, what was used stays.

**Bring into HyPlug** uses the accepted values in place of JobAdder's (the
name split at its first space, as a CV's reading is); joining a candidate
already here still fills only their empty fields, so nothing a person set in
HyPlug is replaced. The audit entry lists the fields taken from the CV
(`fromCV`), never their values.

**Keeping JobAdder's name findable.** HyPlug has no second-name (alias) field
on candidates, and adding one would touch every search and duplicate rule.
Instead JobAdder's record is never changed: its name stays on the archive
row, and the archive list and search find a person by either name
(JobAdder's, or the CV's once accepted), shown by the CV's with JobAdder's
beside it; whether they are in HyPlug already is checked with the CV's name,
the one they will be brought in by. After they are brought in under the
CV's name, searching JobAdder's name still finds their archive row, which
opens the candidate ("In HyPlug"). A candidate search for the old name
therefore shows them in the "From JobAdder" box rather than among
candidates. Bringing many in at once uses the accepted fixes too, and
`hp jobadder-clear` removes what was read of the people it removes.

**The CV reader learns.** A name fix an owner or admin skipped (the reader
read the name wrong) is kept, once that résumé becomes one of the
candidate's CVs at bring-in, as a correction of its reading (the corrections
the CV reader learns from, 1.194.0).

Audited with ids, counts and field names only (`jobadder.cvs_queued`,
`jobadder.cv_read`, `jobadder.cv_fixes_decided`): no names, values or salary.

### The paid AI for some of them (1.254.15)

What the AI adds to the rules is chiefly a cleaner work history. An owner or
admin may have it read some of the archive's résumés too: a tick on the
Archive CV check page, or `-ai N` (default 0; with `-dry-run` it prints the
sums and queues nothing). `GET /v1/jobadder/cv-check/ai` says what one résumé
takes (the average of the company's own last 200 readings within 90 days when
it has 20 or more, else worked out from the length of the archive's texts and
the prompts, `aiusage.CVTokens`), what is left of the month for reading CVs
(after what an earlier budget may still use), how many are offered (at most a
quarter of what is left) and the most what is left covers; asking for more is
refused. Those chosen are the people most recently active in JobAdder whose
résumé the AI has not read, also when the rules read it before.

The budget (`jobadder_cv_ai_budget`, migration 00346) is that many times what
one takes, and 30,000 tokens to spare. Before a résumé's paid calls the AI
worker takes the most they could use from it (`jobadder_cv_ai_take`: one
UPDATE that only succeeds while the budget covers it, so several workers and a
job tried again share it; a failed attempt stays counted, since it may have
been charged), and Go puts back what was not spent. Past the budget, or past
the month's, day's or the feature's own limit, the rules alone read.

**Brought in meanwhile.** Someone chosen may be brought in before the AI has
read their résumé. It is still read, since an owner chose it, and the answer
goes to the CV it became (`jobadder_cv_reading.document_id`): that CV is read
again with it, and nothing more is asked or paid. `jobadder_cv_ai_take`
refuses when no CV would get the answer (the résumé was not kept as one, or
that CV is in the Bin) or the AI has answered about that CV already.

## Nothing an import does asks the paid AI (1.254.15)

A migration of 80,000 people would otherwise have used up the month's AI many
times over. Each way an import could cause a paid call, and what stops it (each
has a test with a counting fake provider or on the queued work itself,
`internal/app/import_no_ai_*_test.go`):

| Path | Before 1.254.15 | Now |
| --- | --- | --- |
| Reading the archive's CVs (page, `hp jobadder-read-cvs`) | the AI for every résumé until the month's limit | the free rules; the AI only for a chosen number, within a budget |
| Bringing in one, many or a group of duplicates, or joining a candidate here | the AI again for each résumé | the free rules (`document.read_free`); an answer paid for in the archive is given back, also one that comes after, and also when the question has changed since (another industry list) |
| Fit scores on the open jobs of a candidate joined | started by the CV read | never started by a CV that came with an import (`document.imported`), however often it is read or tagged after |
| The new-CV check (200 pairs in 24 hours) | took the places of real new CVs | never queued for them, the same way |
| Jobs made live (page, `hp jobadder-release`) or changed by a later import | each new open job's top 20 by the hourly match watch | noted as they read (`matching.NoteImported`), checked only once a person changes their text |
| Job applications put on their jobs (1.286.0) | | none: a score is started by a person, or once someone moves them here |
| Companies, contacts, placements, notes made live or brought in | none | none (no industry pick, no call summary is queued) |
| Read again: a CV read by older rules, when its details are opened | the AI | the free rules (`automatic`); a person pressing Read again has that one CV read with the AI, and nothing else paid starts from it |
| Tagging an imported CV Formatted, or back as theirs | fit scores and the new-CV check | none, also when tagging another makes the imported one their newest |
| Stuck readings, `hp cv-recheck` | none (the first only ends them, the second is the rules alone) | none |
| Emails, automations, Bola's nudges, the Lead finder's morning search | none: the AI there is only ever asked by a person | none |
| Very many files dropped on Import profiles | the AI, unasked | asked first when it is over a quarter of what is left, with the free rules offered |

**The queue.** An import's jobs (its files' text, details, PDF copies and
meaning) run at the lowest priority, so a CV uploaded meanwhile is read next,
not after 80,000 others. All but one of the AI worker's general slots
(`HP_AI_CONCURRENCY`) take none of that work, so the upload does not wait for
one of the import's to end either, however long the paid AI takes over an
archive résumé. HyPlug's own upkeep comes between the two. Someone brought in
on their own is waited for: their CVs are read, and their PDF copies made, with
people's own work. So are the files a recruiter drops on Import profiles, the
ones they gave to the free rules too. Of those brought in many at once, the CVs
of whoever is opened move up at that moment, as does a CV, or a PDF, that is
asked for.

**How long it takes** (measured with 600 made-up two-page CVs, one in five a
Word file, on 4 cores shared with other work, one AI worker): the archive's CV
check read 401 a minute; bringing people in and reading their CVs 222 a
minute; reading them by meaning 70 to 150 a minute beside that and 210 to 280 a
minute after it. For 80,000 people: about 3.5 hours for the CV check, about 6
hours to bring them in and read their CVs, and 8 to 11 hours from the start
until all are found by meaning. Scans and photos take longer (OCR). A CV
uploaded meanwhile was read within 0.4 to 1.0 seconds, and the time the AI took
to answer.

## Implemented: Bring in everyone (1.262.0)

One press brings everyone left in the archive into HyPlug, in the background:
`GET/POST /v1/jobadder/bring-all`, `/plan`, `/{runId}/pause`, `/resume`,
`/stop` and `/refused` (`jobadder.bring_all:manage`: owners and admins; to
start or go on also `candidates:create`, a role that sees every candidate,
and a person, not an API key). Everyone else keeps the people ticked and the
200 found.

**What it does.** Each person exactly as **Bring into HyPlug** does it
(`Service.bring`): the same duplicate rules, notes, résumés, pay and accepted
fixes of the CV check, in a transaction of their own, with the run's counter
in that same transaction. So the counters always equal what is in the
database, and a server killed half-way loses no one and brings no one in
twice. Those a rule refuses are kept with why (`jobadder_bring_refused`) and
not tried again in that run; one something went wrong with is tried once more
at the end. People emptied for good (`erased_at`) are never brought in, and
those in the Bin are refused. The run also counts the new candidates put on
Possible duplicates and the résumés that did not come along, and the page says
where to find both.

**Never beside an import.** An import writes everyone first, then their notes,
then their files: someone brought in between has no CV for good. So a run,
Go on, a batch and one press are refused (`JOBADDER_TRANSFER_BUSY`) while an
import writes, `hp jobadder-import` too (both hold database locks,
`backend/internal/modules/jobadder/importing.go`). An import may start while
a run is going: it waits for the person being brought in, the run waits for it
("Waiting for a JobAdder import") and goes on by itself with whoever the
import added. When an import stopped before its files were in, the run pauses
and says to run it again, and the question says so before a run starts.

**How it runs.** `jobadder_bring_run` holds one unfinished run per company (a
unique index), and where it is in the walk: most recently active first, by
`jobadder_person_waiting_idx`, never a list of ids. The job
(`jobadder.bring_all`, core queue, the lowest rank) does a slice of at most
30 seconds and queues the next, so there is never more than one. It ends its
slice early when anything of a higher rank waits, and waits for a batch of
200 to end first. The hourly upkeep, and opening the page, queue the job
again when it is missing. It pauses by itself, says why and tells whoever
started it with the bell when: ten people in a row fail; less than 3 GB of
disk is free; the database cannot write; the virus scanner is silent for half
an hour; an import stopped half-way; or the person it runs as was disabled or
may no longer do this (another owner or admin can press Go on, and it goes on
as them).

**Owner.** Whoever pressed Bring in everyone (or Go on, for those after it) owns
the candidates made, as when they press Bring into HyPlug; the page names
everyone who owns some of them, and how many (`owners`). Roles see every
candidate unless narrowed; a role narrowed to its own or its team's
candidates does not see these unless they are the owner's team or are on
their jobs. **Owner: Me** lists all of them for that person. There is no
change of many owners at once.

**What one more candidate starts.** Counted per person, so that nothing is
paid, emailed or said 80,000 times: one job at the lowest rank reads each
résumé (the free rules), then its PDF copy and its search by meaning; the
audit trail has the candidate, the CV, the notes and "brought in". No
webhook (`audit.NoWebhooks`: a run announces no one; one person or a batch
still does), no automation, email or notification, no fit score, new-CV check
or hourly match check (the section above), no calendar entry. The alert email
"jobs are stuck" does not count work of the lowest rank while that rank moves.

**The page.** The JobAdder archive list (`#/jobadder`, linked from Import and
Settings › JobAdder import) has it above the search
(`web/src/components/jobadder/BringAll*.tsx`): the button with the number,
the question with the plan, then the run. It looks again every 3 seconds
while people come in, 10 while paused and 20 otherwise, and on coming back to
the tab, so a second browser or admin sees the same run. A press counts once
(a double click sends one request, and Pause cannot turn into Go on under the
same double click); a press while the server is out of reach fails at once
and is never sent later by itself. When two admins press at the same moment,
the second is shown the first one's run. Roles without the permission are not
shown it, and their browser never asks.

**Measured** (80,000 made-up people with a file each, half with a note, 4
cores shared with other work, no virus scanner):

- Bringing in: 5,200 to 7,900 people a minute, the same with 72,000
  candidates as with 1,000. It was 420 before each person's files were found
  by index (every file of the archive was read for each person), and fell to
  750 with 69,000 candidates before the LinkedIn duplicate check was (it read
  every candidate; adding a candidate by hand is quicker too). A server with
  a virus scanner, fewer cores and bigger files is slower: the plan says 600
  a minute, about 2 hours and a quarter, until the run has a pace of its own.
- Reading their CVs: 232 a minute with their PDF copies, so about 6 hours for
  80,000, beside it and after it; then search by meaning as above. This, not
  bringing in, is the long part.
- The page: the plan just under a second (asked when the question opens: it
  counts every résumé that would come along), the progress 2 to 5 ms (also
  with 74,000 CVs still to be read), the refused list 3 ms, a pause 19 ms.
- The rest of HyPlug with 73,500 candidates: the candidate list 2 ms at the
  start and at the end, sorted by name 0.5 seconds; a word searched for 30 to
  70 ms; a boolean search 0.4 seconds; the bell 7 ms (158 before: it read
  every audit entry of the week); a job's possible candidates up to 4 seconds
  when every CV has its words; Possible duplicates 5.7 seconds.
- Disk: about 60 KB a person in the database (two thirds is search by
  meaning), 4.6 GB for 80,000, and their résumés once more, as a candidate's
  file is a copy of the archive's; a Word file also has a PDF of about 90 KB.
  Each nightly backup copies a new file once and then shares it with the
  backups after it; its database part grows by up to 6 KB a person, 0.5 GB,
  in each of the backups kept (`HP_BACKUP_KEEP`, 14): about 6.4 GB for 80,000
  after two weeks, besides the files. The question says that total, and warns
  when the disk has no room for it. The start is refused when less than 3 GB
  would stay free. Only résumés HyPlug takes count: no cover letters, licences
  or files too large for a profile, and at most four a person.

## Implemented: cleaning up the contacts before they go live (1.226.0)

Of the ~30,000 contacts JobAdder kept, many have left their company, moved
on, or were never real (a role or a company typed as a name, a personal
email). Before they are made live they are scored and sorted (the proposal:
docs/contact-cleanup-proposal.md on its branch).

**Scoring.** `hp jobadder-contacts -company tnt_... [-recent 3] [-dead 5]
[-no-dns] [-dry-run]` reads every archive contact not yet live with what
says how current they are: the jobs that name them as the contact and the
placements on those jobs (how many, and the newest job or start date), their
own created and updated dates, their company's website, and every other
contact (the same email, or the same name at the same company). Each email
domain is asked once whether it receives mail, by the contacts module's own
email check (passed in from `internal/app`; eight at a time); no email is
sent, nothing is paid for and no AI runs. `-no-dns` asks nothing (an address
well written is "not checked").

The rules (`ContactHealth`, `domain_health.go`, unit tested) give a score of
0 to 100 and one bucket, each with its reasons in plain words:

- **keep**: active in the last `-recent` years (3), a working email at their
  company's domain, a real name, and no duplicate;
- **check**: anything that is neither clear nor gone (a personal email, an
  email not checked, quiet for a while, one name, a duplicate);
- **moved**: gave jobs or placements, but their email no longer works, is at
  another company's domain, or they are not recent: the company is worth a
  call, the person likely is not;
- **dead**: nothing ever with them, and nothing for `-dead` years (5), or an
  email gone and nothing recent.

The score, bucket, reasons, email status, last active date and history are
kept per contact (`jobadder_contact_health`, migration 00319, row-level
security), replaced at every run; the command prints the counts per bucket,
the reasons given most and the companies with most contacts moved or dead,
and audits the counts (`jobadder.contacts_scored`). A dry run keeps nothing.

**Releasing with triage.** `hp jobadder-release -company tnt_...
[-contacts keep,check]` makes only the contacts of those buckets live
(`-contacts all` takes every one); the others stay in the archive, left out
as `triaged`, and later imports keep them there, until a release that takes
their bucket. A contact never scored goes live as before. Their jobs are
made without a contact, as for any contact not live; a later release that
brings the contact in gives those jobs their contact (unless the job was
changed in HyPlug since), counted as "given their contact".

**Scores stay current** (1.226.1). Each score remembers the record it
scored (its SHA-256, migration 00320). When some contacts are scored, a
release with triage refuses to run while any contact it may make live is
new or changed since (a later import brought a newer extraction): run
`hp jobadder-contacts` again, or release with `-contacts all`. When none is
scored, every contact goes live, and the release says so. The scores of
contacts made live are dropped. The scores are read with candidate scope
All only, as the archive (their reasons can quote a name). Contacts kept
back are counted in the run's counts and audits ("triaged") and printed by
later imports.

**Websites.** A company's website that is not one (N/A, -, words) or is a
page elsewhere (Facebook, LinkedIn, a free site builder) is not compared
with the email; an email at the country domain of the website's name (or
the other way round: maju.com.my and maju.com) is the company's own. Nothing is deleted:
dead contacts stay in the archive.

## Implemented: Send to HyPlug (1.250.0)

The owner: "i tot its supposed to automate things, like download whatever
from jobadder then upload to ats". MigratorX's **Send to HyPlug** uploads the
export straight to HyPlug, which imports it by itself; sorting contacts and
making records live are buttons on **Settings › JobAdder import**
(`#/settings/jobadder-import`, `jobadder.transfer:manage`, owners and admins).
`hp jobadder-import`, `hp jobadder-contacts` and `hp jobadder-release` still
work as before.

**The code.** An owner or admin makes a code on that page (`hpjx_` and 48 hex
characters, shown once; only its SHA-256 is kept, in
`jobadder_transfer_code`; it works 30 days). MigratorX keeps it sealed in its
workspace. A request with the code acts as the person who made it, with
`jobadder.transfer:send` alone and no candidate scope: it can only ask what
HyPlug holds, upload and start an import. It stops working when revoked, when
it expires, or when its maker is no longer active or may no longer manage the
import. The code is looked up by a `SECURITY DEFINER` function, as API keys
are.

**Only what HyPlug lacks.** Each part in MigratorX's manifest carries a
digest: the SHA-256 of one line per object (`ordinal id sha256 bytes`), so a
part with the same objects has the same digest in every export. MigratorX asks
which files HyPlug holds (`GET /v1/jobadder/transfer/session`) and sends only
the parts it lacks, then the manifest. When nothing was extracted since the
last send and HyPlug holds that manifest, nothing is sent at all. The import
then skips records that have not changed, as `hp jobadder-import` always did.

**Upload.** Files go up in pieces of at most 8 MiB (below the server's upload
limit) to `POST /v1/jobadder/transfer/uploads`. A piece must start where the
file stands (else `409 JOBADDER_TRANSFER_OFFSET` with the bytes received), so a
cut-off send goes on where it stopped. Files are written to
`HP_JOBADDER_TRANSFER_DIR/<company>/` (a volume of its own, not backed up:
the export can be sent again). When a file is whole it is checked: a part by
its digest, its range and every object's length and SHA-256; a manifest by
its SHA-256, and it must give every part a digest. A file that fails is
deleted and audited (`jobadder.transfer_file_refused`). Without room for a
piece and 256 MiB more, the upload is refused (`507 JOBADDER_TRANSFER_DISK_FULL`).
With no folder set, Send to HyPlug is off.

**The import.** `POST /v1/jobadder/transfer/imports` (or **Import again**)
queues `jobadder.transfer_run` on the core queue, one run per company at a
time (`409 JOBADDER_TRANSFER_BUSY`). The run reads the parts its manifest
lists from the folder and imports them as `hp jobadder-import` does, held in
the archive (archive only) when no import has finished before. **Sort
contacts** and **Make live** (with the contact buckets ticked) queue the same
job for `hp jobadder-contacts` and `hp jobadder-release`. Before that, the page's Waiting list (1.254.0, `GET /v1/jobadder/transfer/waiting` and `/waiting/{recordId}`, `jobadder.transfer:manage`) reads what is held (and the contacts a triage kept back) a kind and a page at a time, contacts with their bucket of the record as it is now (else not sorted yet) and its reasons, and a record's fields; never `jobadder_record_pay`, and an amount of money in any other field is taken out of its text. The list is read from keys kept with each record (00340), not from its JSON: 80,000 contacts take under a second a page. Each record says whether it would stay in the archive (`stays`: `in_bin`, `no_company`, `no_job`, `no_start_date`): the release's own rules read ahead with the same duplicate rules, making nothing (`waiting_stays.go`; a test compares it with what a release does). A placement of a candidate deleted for good in HyPlug shows as `JobAdder <id>`, without what the record says about them. Make live with buckets ticked is refused while a contact waiting is not sorted (`422 JOBADDER_CONTACTS_NOT_SORTED`). The run keeps its
lease while it works (`jobqueue.KeepLease`), writes its progress at most every
two seconds, records its counts or its error, and is retried if the server
stops. After a successful import, the files an older manifest needed and this
one does not are deleted (only those whole before the run was asked for: an
export sent while it ran is kept). A file sent again from the start with
another size (packed by another MigratorX) starts afresh.

### Making live only the records chosen (1.271.0)

`POST /v1/jobadder/transfer/runs` with `action: release` and `chosen` (ids, or
all that match a search and filters, with how many the page showed) makes live
those records and what they cannot go live without: a contact's company, a job's
company and contact, a placement's job with that one's. `withAll` adds
everything waiting with them (contacts in Moved on and Dead stay out unless
chosen themselves). A record that would stay, by the same rules as the Waiting
list's `stays`, is left out and brings nothing it hangs off with it.
`POST .../waiting/make-live/check` counts both first, and those that would stay by
why (`staysWhy`). The records are kept in `jobadder_transfer_run_record`
while the run is queued or running (`waiting_make_live.go`), the release's steps
read only those, and the hold goes on: everything else waits. A contact chosen
need not be sorted into a bucket.

### Companies: files, category, LinkedIn page and place (1.271.0)

The export's company files (`/companies/{id}/attachments` and the like, already
in every MigratorX export) are kept in the archive (`jobadder_file` with
`record_id`), and a step after the companies ("companies' details",
`company_details.go`) gives each company in HyPlug, once (`details_at`), what
JobAdder knows of it, one transaction a company:

- **Fields.** Only empty ones are filled: LinkedIn page (from its links, website or
  a custom field for it, never from its other words), size, phone, website, about,
  and its address, city and country when what it has of them is the same place. The industry
  is matched by its name to the company's own list, with LinkedIn's names known,
  and no AI; one that matches none is kept as the hint text.
- **Category.** `domain_company_category.go`: the one chosen on the Waiting list, else
  what the record's status, type, tags and custom client fields say, each tag or
  choice by itself (VIP above signed, signed above prospective), else
  `signed_client` when a signed terms file is among its files (not a draft or a
  template, nor another agreement: an NDA, a lease, an employment contract).
  "Inactive", "former client" and the like take away signed and prospective,
  whatever another field or a file says; "Signed terms? No" takes away signed
  only. "Active" or "Unknown" alone says nothing. Only a category still in
  Settings is used, and one already set in HyPlug stays.
- **Files** go with the company's documents (`company_document`): terms, benefits,
  or `other`, by JobAdder's own kind and the file's name ("Insurance terms of
  business" is terms, "Medical benefits terms" benefits). One of the same name and
  size there already is not added again.

Companies live from an import before 1.271.0 are caught up by the next import,
also while an import is held: **Import again** reads the files from the export the
server has already. A Make live of only some records touches none of the others.
A company in the Bin waits until it is restored.

The Waiting list lists companies by category and those without a LinkedIn page
(`category`, `linkedin=none`). **Find LinkedIn pages** (`useFindPages.ts`) looks
those up in the person's browser with the LinkedIn companion's own
`companySearch`, one at a time with a pause and at most 25 at a go, stops when
LinkedIn asks for a sign-in or shows a limit, and saves a page only once the
person chose it: `companyAbout` then gives what JobAdder left empty, written as
edits of the waiting record. One that could not be saved stays chosen, for Save to
try again; one that someone else put another page on meanwhile is left as it is.
The server never opens LinkedIn.

### Files of contacts, jobs and placements (1.304.0)

The files JobAdder keeps on a contact, a job or a placement
(`/contacts/{id}/attachments` and the like, also in every MigratorX export) go
the same way (`record_files.go`): kept in the archive (`jobadder_file` with
`record_id`), then put with the record once it is in HyPlug, in the
`attachments` module's own table (`attachment`), one transaction a record, by
the import and by Make live. Each comes with its name, its type in JobAdder in
words ("Terms", "Job description"; not "Other") and its date there.

- **Once each** (`placed_at`): one deleted in HyPlug is not brought back by a
  later import. One of the same name and contents there already is not added again.
- **Records live before 1.304.0** get theirs from the next import, also while an
  import is held: **Import again** reads the export the server has already.
- **A record in the Bin** waits until it is restored; one deleted for good
  takes its files along, the archive's copies too (a company's as well), and
  later imports leave them out (`jobadder_record.files_gone_at`, set by the migration for those
  deleted for good before it). A contact merged into another: they go to the one kept.
- **A placement's files show pay** (an offer letter, a contract). Reading them
  takes `placements:read`, `placements.fees:read` and
  `candidates.compensation:read`, in the
  service and in the database (`placement_pay`, also on the archive's
  `jobadder_file`), and their names are never in the audit trail. A candidate
  deleted for good takes the files of their JobAdder placements along, and
  later imports leave those out.
- **A job's files** are listed under Job details, Other files, not among its job
  description files: those are read by the AI, which would cost for every
  old job.
- An empty file or one with a virus stays out, counted in the run's line.

The Waiting list says how many files come with each, and names them when it is
opened (a placement's only to those who see pay).

### Changing the Waiting list before Make live

`waiting_aside.go`, `waiting_edit.go` and migration 00348: a record waiting can
be left out of Make live, and what Make live writes of it can be edited. Both
stay beside JobAdder's own record in `jobadder_record`, which is never changed.

**Left out** (`POST .../waiting/leave-out`, `/put-back`, `/leave-out/check`).
`set_aside_at`, `_by` and `_change` are set beside `left_out`, which stays, so a
record put back waits as it did. A change is for some records (`ids`) or for all
that match a search and bucket (`match`), which HyPlug finds again itself: when
another number matches than the page showed, or a record is not waiting any
more, nothing is changed (`409 JOBADDER_WAITING_CHANGED`,
`JOBADDER_NOT_WAITING`). Undo puts back all that one leave-out took.

What Make live and `hp jobadder-release` then do:

| Left out | What stays in the archive with it | What does not |
| --- | --- | --- |
| A company | Its contacts, its jobs, their placements and invoices, also when JobAdder gave no record of the company and they only name it: it is never made by its name, as edited or as JobAdder sent it. | HyPlug's own company of that name or website is not touched, and gets nothing from JobAdder. To bring one contact or job anyway, edit it and choose the company in HyPlug. |
| A contact | Nothing. | Their jobs go live without them. |
| A job | Its placements and invoices. | Its company and contact go live. |
| A placement | Nothing. | |

What stays with something left out is itself not left out: the release leaves it
`held` (`stays` says `company_left_out` or `job_left_out`), so it goes live with
the next Make live after that is put back, and a job made live without its
contact is then given them (unless the job was changed in HyPlug since).
Make live ends the hold all the same, but an import never makes live what still
waits: only a release does. What is new in an import after that goes live by
itself, and the page says so before the first Make live.
`GET .../waiting/staying` counts what stays with the companies and jobs left out
(contacts by bucket), for Make it live to say; when that is all that waits, the
page offers no Make live. A run's summary counts those left out themselves
(`leftOut`, read by an import only) apart from those that stay with them
(`leftOutWith`). A company or contact live already is not waiting, so
it cannot be left out.

**Edited** (`PATCH .../waiting/{recordId}`, with the version read; a stale one is
`409 CONFLICT_STALE_VERSION`). `edits` keeps the fields changed, and
`edited_record` the record with them put in. `ApplyEdits` (`domain_edits.go`) is
the only code that does that: the list, its search and order, the duplicate
rules, the sorting into buckets and the release all read its result, so none can
forget an edit (a test refuses a query that reads `record` alone). A company or
contact is chosen by its archive id or its HyPlug id
(`GET .../waiting/choices`). A field emptied stays empty: JobAdder's other
places for it (a company's website in its address) go too. A value that is what
JobAdder sent is no edit. Texts with an amount of money are shown without it, and
a job description with one cannot be edited here, as saving would lose it. When
the record matches a company or contact in HyPlug (`inHyplug`), Make live uses
that one: a contact as it is, a company with its empty fields filled in. Editing a
contact's name, email or company makes them not sorted again; Sort contacts
skips those left out.

A company or contact merged in HyPlug (`follow.go`, `MoveCompany` and
`MoveContact`, in the merge's transaction) takes along the JobAdder records that
were the duplicate (`target_id`) and the edits that name it, so what waits is put
on the one kept. One deleted for good is not counted on: the list says
`no_company` or `no_job`, as the release does.

A newer export brings the record up to date, its edits stay (each changed field
wins, the others are new) and it stays left out. `hp jobadder-clear` removes both
with the record. A change waits for the one before it, is refused while an
import, sorting or release is queued or running (`409 JOBADDER_TRANSFER_BUSY`),
and none of these starts until it is kept. Each is one audit entry
(`jobadder.waiting_edited`, `_left_out`, `_put_back`) with counts and field
names, never a value or the words of a search.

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
