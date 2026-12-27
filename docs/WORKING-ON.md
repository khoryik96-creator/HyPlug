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

### JobAdder: later notes and CVs reach people already brought in (1.280.0, migration 00371; the next free ones if another merges first)
- Who: Claude, session "MigratorX / JobAdder import"
- Branch: claude/jobadder-later-notes (main 1.279.0 joined)
- Touches: jobadder module (the import, Bring into HyPlug, what follows a merge), documents module (imported.go, retention.go, merge.go), small parts of the bin, notes and candidates modules (undoing a merge) and internal/app's CV reading hooks, the runs on Settings › JobAdder import, one migration
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built and reviewed; waits for the owner
- Next: the owner says merge; then remove this entry.

### Bola pitches candidates to clients who are hiring (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-pitches (stands on PR 266)
- Touches: leads module (a lead's ad compared with the candidates), today module (a new kind of row), web lead pages and Bola's nudges, one migration after 00370; small read-only questions to matching, meaning, pipeline and contacts
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: in progress again; half done and pushed
- Next: the hourly step, the Today row, the screens, Bola's nudge, tests. A lead's job ad that a candidate fits: Bola says so, and drafts the email for a person to edit and send. Never sent by itself.
