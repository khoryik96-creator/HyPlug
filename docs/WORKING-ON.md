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
### Review of 1.208.3–1.209.0 (Stages panel, Outlook draft files, Job ads tidy-up)
- Who: Claude (account A), review session
- Branch: claude/review-1.209
- Touches: web/src/components/ActionMenu.tsx, JobAds*.tsx, adCards.ts, JobAdCard.tsx, stages/JobStagesControl.tsx; VERSION, docs/whats-new.md, docs/roadmap.md
- Started: 16 Dec 2026    Last update: 16 Dec 2026
- State: ready to merge (1.209.1: three findings fixed with tests; task verify passed). CI: all checks pass but
  "Docker images build", which fails for every branch since 16 Dec: rclone 1.76.0 (the newest) in the backup image
  is built with a Go that has security holes published that day (CVE-2026-97044, -97047, -97048, -97049, -97053)
- Next: the owner decides on rclone (wait for its next release, or accept the holes in .trivyignore.yaml); then merge, remove this entry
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
