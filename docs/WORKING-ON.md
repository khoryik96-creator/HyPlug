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
### Send to HyPlug: MigratorX uploads the JobAdder export and HyPlug imports it by itself (1.250.0)
- Who: Claude (account B), session "JobAdder migration tool" (MigratorX)
- Branch: claude/jobadder-send (HyPlug); MigratorX main
- Touches: jobadder module (an upload of the export, a queued archive-only import, transfer codes), contracts/modules/jobadder.yaml,
  a new migration, Settings > JobAdder import (web), internal/app wiring; MigratorX's Send to HyPlug button and a faster extraction
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: ready to merge (PR https://github.com/khoryik96-creator/HyPlug/pull/222, 1.250.0, migration 00330)
- Next: CI green, merge (renumber VERSION/migration if main moved), remove this entry; then MigratorX's faster extraction and catch-up.

### Bola searches candidates for you and shortlists them into a folder (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-search-folder
- Touches: assistant module (a search offer), web/src/components/bola (offers and actions), folders (add items through its public API), candidate search
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: "find data engineers with Snowflake" runs HyPlug's search, shows the top people, and offers to save them to a new or existing folder; the recruiter confirms. Tests, screenshot, review, PR, merge when green.

### AI checks every new profile against open jobs; possible candidates weigh level and function (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ai-match-new-profiles
- Touches: matching module (possible candidates, scope checks), ai/ (talent ranking, scope check), a job queued when a profile is made, Settings › AI, job page Possible candidates
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: shortlist open jobs by meaning, the AI judges level and function with a reason; a seniority and function guard in the meaning ranking. Tests, screenshot, review, PR, merge when green.

### Recorded calls survive a server update (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-survive-updates
- Touches: web/src/components/dictation (keep and re-send parts), dictations module (keep a recording that failed for a passing reason), ai/ worker (speech check remembered, drain on stop), deploy/ (ai-worker not rebuilt when unchanged, stop grace period)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: parts kept in the browser and re-sent; the AI worker restarts only when it changed, finishes the part it is reading, and remembers its speech check. Tests, review, PR, merge when green.
