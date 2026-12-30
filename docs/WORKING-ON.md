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

### Reply to a note, on every record

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/note-replies`
- Touches: the notes module and its contract (`contracts/modules/notes.yaml`, `backend/internal/modules/notes`), one migration (the next free number at the merge), a new kind of notification (`notifications` module, `web/src/components/Notifications.tsx`), the notes' panels (`web/src/components/Timeline*.tsx`, `list/beside/SideNotes.tsx`, `DeleteNote.tsx`), Bola's reading of notes, Help and docs.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: in progress.
- Next: build, review, merge; then a WhatsApp button on a candidate's job row (never naming the client), then a code review of everything merged since 1.299.1.

### JobAdder's files of contacts, jobs and placements come over

- Who: Claude (JobAdder migration session)
- Branch: `claude/jobadder-record-files`
- Touches: a new `attachments` module (files kept with a contact, job or placement: contract, one migration, `backend/internal/modules/attachments`), the JobAdder import (`backend/internal/modules/jobadder`), the Bin's purge and the contact merge (`backend/internal/app`), a Files panel on the contact, job and Placements pages.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: the owner said merge: 1.304.0 with migration 00385 goes to main once its checks are green. Please take 1.305.0 and 00386 for yours.
- Next: the merge.
