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
- Touches: the notes module and its contract (`contracts/modules/notes.yaml`, `backend/internal/modules/notes`), one migration (00386), a new kind of notification (`notifications` module, `web/src/components/Notifications.tsx`), the notes' panels (`web/src/components/Timeline*.tsx`, `list/beside/SideNotes.tsx`, `DeleteNote.tsx`), Bola's reading of notes, Help and docs.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: built as 1.305.0; last checks and the review of the branch are running.
- Next: open the pull request and merge once green; then a WhatsApp button on a candidate's job row (never naming the client), then a code review of everything merged since 1.299.1.

### Cancel in the file picker no longer closes an email window

- Who: Claude (JobAdder migration session)
- Branch: `claude/outlook-attach-cancel`
- Touches: only how the email windows close (`web/src/components/outlook/OutlookDialog.tsx`, `today/TodayCompose.tsx`, `shortlists/TellCandidate.tsx`, `LeadPitch.tsx`, `QuickAddDialog.tsx`), their tests, What's new. No contract, no migration.
- Started: 2026-12-30. Last update: 2026-12-30.
- State: ready to merge (1.304.1, no migration), reviewed, every check green. If 1.305.0 goes first, it becomes 1.305.1.
- Next: the owner says when to merge.
