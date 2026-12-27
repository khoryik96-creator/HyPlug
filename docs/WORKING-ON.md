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

### Bola's ball is as large as each person chooses (1.282.0, migration 00373 or the next free one)
- Who: Claude (account B), session "JobAdder migration"
- Branch: claude/bola-size (stands on claude/jobadder-later-notes, 1.280.1, which goes to main first and takes migration 00372)
- Touches: Bola's ball only: web/src/components/bola (Bola.tsx, bolaThrow, bolaClear, useBolaThrow, bolaLook.css, look/, guide/flight.ts), Settings › Bola, Preferences in the identity module; not its nudges or chat
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built, tested and pushed; waiting for the owner's yes
- Next: renumber its migration if main has a higher one by then, merge. For claude/bola-pitches: migration 00372 is taken by 1.280.1, so yours needs the next free number when it merges

### Bola pitches candidates to clients who are hiring (1.281.0, migration 00373)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-pitches (holds main up to 1.280.1)
- Touches: leads, today, assistant and matching modules; web lead pages (LeadDetail, LeadPeople, LeadInbox, JobLeads), Bola's nudges and chat, EmailComposer, JobForm and JobList (what "Create job" hands over); migration 00373, or the next free one if claude/bola-size merges first
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built, reviewed and its findings fixed; pull request 269 is open, 1.280.1 joined in
- Next: merged and put on the server once the owner says yes (asked 27 Dec); nothing else is left to build

### A PDF page that is stuck being drawn holds up nobody (1.281.1)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/pdf-apart (stands on claude/bola-pitches)
- Touches: the AI worker only: ai/src/hiringplug_ai/pdfium.py, pdf_check.py, extraction/ocr.py and limits.py
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built and tested; pull request 270 is open and was green before 1.280.1 was joined in
- Next: merged after the pitches

### Library updates (1.281.2)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/library-updates (stands on claude/pdf-apart)
- Touches: every lock file and version list (backend/go.mod and tools, ai/uv.lock, web/package.json and pnpm-lock.yaml), the CI workflows' own versions, api.gen.go (newer generator), backend/internal/platform/httpserver/contract.go
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: 19 of Dependabot's 23 pull requests taken in; pull request 271 is open, its checks run
- Next: merged after the PDF fix. If you add a library meanwhile, expect a small conflict in the lock file: run the package manager's lock command again
