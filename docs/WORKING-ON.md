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

### Bola looks up anything in HyPlug, client fees and salaries included

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/bola-reads-all`
- Touches: Bola's chat (`backend/internal/modules/assistant`, `backend/internal/app/assistant_*`, `ai/src/hiringplug_ai/jobs/assistant_ask.py` and `bola_*`, `web/src/components/bola`), one migration for `assistant_answer`, rule 7 of AGENTS.md
- Started: 2026-12-30. Last update: 2026-12-30.
- State: in progress. Bola's look-ups go through HyPlug's own API as the person who asks, so each gets what their role allows.
- Next: replies on notes (all records), then a WhatsApp button on a candidate's job.

### JobAdder's files of contacts, jobs and placements come over

- Who: Claude (JobAdder migration session)
- Branch: `claude/jobadder-record-files`
- Touches: a new `attachments` module (files kept with a contact, job or placement: contract, one migration, `backend/internal/modules/attachments`), the JobAdder import (`backend/internal/modules/jobadder`), the Bin's purge and the contact merge (`backend/internal/app`), a Files panel on the contact, job and Placements pages.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: ready to merge (1.301.0, migration 00383), reviewed, every check green.
- Next: the owner says when to merge.
