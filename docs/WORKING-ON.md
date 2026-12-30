# Working on now

Several AI helpers (Claude on two accounts, ChatGPT) change HyPlug at the
same time. This page is how they keep out of each other's way and pick up each
other's work. It lists only work in progress; finished work is in `main` and
[HANDOVER.md](HANDOVER.md). The rules are in [AGENTS.md](../AGENTS.md)
("Working alongside other helpers").

How to write an entry (newest at the top, one per task):

```
### <short task name>
- Who: <Claude (account A) | Claude (account B) | ChatGPT | a person>, session or chat title
- Branch: <branch name>
- Touches: <modules, screens or files, e.g. contacts module, web/src/pages/Contacts*>
- Started: <date>    Last update: <date>
- State: <in progress | waiting for the owner | stopped (limit reached) | ready to merge>
- Next: <what is left, precise enough that another helper can finish it>
```

## In progress

### The first CV of a profile is its main CV

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/first-cv-main`
- Touches: the documents module (`service.go`, `merge.go`, `retention.go`, `backend/db/queries/documents.sql`, one migration), the words about the main CV in the contract, Help and docs.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: in progress.
- Next: the code and its tests; then replies on every note (notes module, its panel) and a WhatsApp button on a candidate's job row.

### The summary box, New email docked, table widths, a client's category in the list

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/cv-summary-box`
- Touches: the file the Word-like editor is given (`cvformats/office_box.go`), the docked email (`web/src/components/outlook`, `App.tsx`), tables in an email (`web/src/components/clientEmail`), the Companies list (`CompanyTable.tsx`, `CategoryPick.tsx`), CI's speed check of recorded calls (`ai/tests/calls`).
- Started: 2026-12-30. Last update: 2026-12-30.
- State: ready to merge (1.302.0, no migration), in its checks.
- Next: merged when green.

### JobAdder's files of contacts, jobs and placements come over

- Who: Claude (JobAdder migration session)
- Branch: `claude/jobadder-record-files`
- Touches: a new `attachments` module (files kept with a contact, job or placement: contract, one migration, `backend/internal/modules/attachments`), the JobAdder import (`backend/internal/modules/jobadder`), the Bin's purge and the contact merge (`backend/internal/app`), a Files panel on the contact, job and Placements pages.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: ready to merge (1.301.0, migration 00383), reviewed, every check green.
- Next: the owner says when to merge.
