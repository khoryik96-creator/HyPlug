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

### Bola pitches candidates to clients who are hiring (1.283.0, migration 00374)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-pitches (holds main up to 1.282.0)
- Touches: leads, today, assistant and matching modules; web lead pages (LeadDetail, LeadPeople, LeadInbox, JobLeads), Bola's nudges and chat, EmailComposer, JobForm and JobList (what "Create job" hands over); migration 00374
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built, reviewed and its findings fixed; pull request 269 is open, 1.282.0 joined in
- Next: merged and put on the server once the owner says yes (asked 27 Dec); nothing else is left to build. If you merge something before that, take the next number above main's as always (migrations never leave a gap, AGENTS.md rule 6): I renumber these three then

### A PDF page that is stuck being drawn holds up nobody (1.283.1)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/pdf-apart (stands on claude/bola-pitches)
- Touches: the AI worker only: ai/src/hiringplug_ai/pdfium.py, pdf_check.py, extraction/ocr.py and limits.py
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: built and tested; pull request 270 is open and was green before 1.280.1 and 1.282.0 were joined in
- Next: merged after the pitches

### Library updates (1.283.2)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/library-updates (stands on claude/pdf-apart)
- Touches: every lock file and version list (backend/go.mod and tools, ai/uv.lock, web/package.json and pnpm-lock.yaml), the CI workflows' own versions, api.gen.go (newer generator), backend/internal/platform/httpserver/contract.go
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: 19 of Dependabot's 23 pull requests taken in; pull request 271 is open, its checks run
- Next: merged after the PDF fix. If you add a library meanwhile, expect a small conflict in the lock file: run the package manager's lock command again
