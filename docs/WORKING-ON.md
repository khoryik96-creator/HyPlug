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
### Bola: minimise to a bar, and Bola reads HyPlug (1.214.0, 1.215.0)
- Who: Claude (account A), main session
- Branch: claude/bola-minimise, then claude/bola-reads
- Touches: web/src/components/bola/*; then backend/internal/modules/assistant (chat sections), internal/app wiring, contracts/modules/assistant.yaml, a new migration; VERSION, docs
- Started: 17 Dec 2026    Last update: 17 Dec 2026
- State: in progress
- Next: minimise the chat to a small bar at the bottom (as LinkedIn's); then Bola's chat reads the recruiter's Today list, open jobs, companies and candidates (unnamed to the AI, names put back for the reader)
### No placeholder text in the top bar's search (1.213.1)
- Who: Claude (account A), main session
- Branch: claude/search-no-placeholder
- Touches: web/src/components/GlobalSearch.tsx (placeholder only); VERSION, docs/whats-new.md, docs/roadmap.md
- Started: 17 Dec 2026    Last update: 17 Dec 2026
- State: in progress
- Next: remove the placeholder, test, merge once green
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
