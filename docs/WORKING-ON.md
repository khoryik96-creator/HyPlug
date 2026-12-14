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
### Outlook throttled ("ApplicationThrottled") and changes not confirmed
- Who: Claude (account A), session "HyPlug product review" (14 Dec)
- Branch: claude/outlook-throttle
- Touches: the emails module's Outlook calls (sync, reading, actions, sending), calendars' Outlook calls if they share the limit
- Started: 14 Dec 2026    Last update: 14 Dec 2026
- State: in progress
- Next: keep each mailbox under Microsoft's 4 requests at a time, honour its wait, say plainly when Outlook was busy; ship as 1.196.2.

### Code review of 1.192.0-1.196.0 and its fixes
- Who: Claude (account A), session "HyPlug product review" (14 Dec)
- Branch: claude/review-dup, claude/review-cv, claude/review-co, claude/review-ja1, claude/review-ja2 (combined into one 1.196.1)
- Touches: the duplicate check and candidates list sort, the CV reader's learning, call outcomes, the JobAdder import,
  archive and imported placements.
- Started: 14 Dec 2026    Last update: 14 Dec 2026
- State: in progress
- Next: finish the five reviews, combine their fixes as 1.196.1, verify and merge.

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
