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
### LinkedIn early warning: a private page sample on a failed read, and an AI-suggested fix (1.207.0)
- Who: Claude (account A), helper for the LinkedIn early warning
- Branch: claude/linkedin-early-warning
- Touches: companion module (+ contracts/modules/companion.yaml, migration 00313+), the AI worker (a new
  companion fix job; beautifulsoup4 for checking selectors), extension/linkedin-companion (new pagesample.js;
  small edits to linkedinfind.js, pagelocations.js, worker.js, manifest.json version), web: Settings › LinkedIn
  companion and Settings › System › Problems
- Started: 15 Dec 2026    Last update: 15 Dec 2026
- State: in progress (claude/li-messages-button, 1.205.1, and claude/archive-cv-reread, 1.206.0, merge first)
- Next: build, test, review, then merge origin/main and open the PR

### Archive clean-up bundle, part B: read the archive's CVs before bringing in (1.206.0)
- Who: Claude (account A), helper for part B
- Branch: claude/archive-cv-reread
- Touches: jobadder module (new CV-check files, bring.go only to use accepted fixes), contracts/modules/jobadder.yaml,
  migration 00312, documents (a small public reading API), candidates/archive_bring.go (full name), the AI worker
  (jobadder CV jobs), web: a new archive CV check page and a panel on the JobAdder person page
- Started: 15 Dec 2026    Last update: 15 Dec 2026
- State: in progress (part A, claude/archive-holding, 1.205.0, merges first)
- Next: build, test, review, then merge origin/main after part A and open the PR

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
