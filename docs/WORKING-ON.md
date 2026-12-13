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
### Machine learning: the CV reader learns, and the call outcome
- Who: Claude (account A), session "HyPlug product review" (13 Dec)
- Branch: claude/cv-reader-learns (1.194.0), claude/call-outcome (1.195.0)
- Touches: the CV reader (ai parsing, documents module, a new AI job, hp commands, Settings > System line);
  call notes (notes module, CallItems and the timeline, dictations call sorting, a new AI job).
- Started: 13 Dec 2026    Last update: 13 Dec 2026
- State: in progress
- Next: finish both, review, merge main into each after the duplicate check and JobAdder archive, then merge.

### Product review: the owner's approved improvements
- Who: Claude (account A), session "HyPlug product review" (13 Dec)
- Branch: claude/duplicate-check, then claude/jobadder-archive (built on it)
- Touches: intake duplicate checks (candidates, intake, import), the JobAdder archive import (import, migratorx manifest).
  Done and merged: CV fixes kept (1.183.0), shortlist answers (1.184.0), and in 1.191.0 the Problems page, Where now,
  the sturdy companion, Add to a job, Catch me up, What's new, the Today list and /date when editing a note.
- Started: 13 Dec 2026    Last update: 13 Dec 2026
- State: in progress
- Next: finish and review both branches, merge main into each, then merge them one after the other.

### Post-migration fixes and the HyPlug rename (taken over)
- Who: Claude (account B), taken over from Claude (account A) on 26 Nov at the owner's request
- Branch: claude/brave-thompson-k08hlg
- Touches: since 1.57: stage categories, targets, the performance report, Settings lists (renames reach candidates)
- Started: 25 Nov 2026    Last update: 4 Dec 2026
- State: merged since the last update: 1.120.1 (faster CI), 1.121.0 (bell for blind ads and published ads),
  1.122.x (browser tab titles, typing during a recorded call, no stale record after saving), 1.123.x (one
  search for everything, dashboard drag scrolls), 1.124.0 (CV names, numbers, nationality; "+" put in).
  Ready to merge after checks: 1.125.0 (typing kept across pages and tabs; CV beside an update call),
  1.126.x (Save while recording asks for End; a name on two lines), 1.127.0 (owners and admins delete
  call notes; the dashboard and reports follow). Open: an end-to-end test (candidate-packages, salary notes
  after a call) failed once in CI and is not reproduced locally.
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
