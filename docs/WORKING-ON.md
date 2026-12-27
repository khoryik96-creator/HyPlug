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

### Recorded calls, step 2: many calls at the same moment
- Who: Claude (account B), "HyPlug updates"
- Branch: claude/calls-many-at-once
- Touches: ai/src/hiringplug_ai (worker.py, dictation, a new speech program), a migration for the job queue, jobqueue and heartbeat in backend/internal/platform, Settings > System's server checks, deploy/ (compose files, update-server.sh)
- Started: 2026-12-28    Last update: 2026-12-28
- State: in progress
- Next: the reader of recorded calls in a container of its own, several pieces at a time; nothing changes on the screens but one more line in Settings > System

### The last library updates (Dependabot's 273, 144, 87, 219, and 81 if it is safe)
- Who: Claude (account B), "HyPlug updates"
- Branch: claude/parts-update
- Touches: web/package.json and its lock file, ai/uv.lock, deploy/web.Dockerfile, Node's version in CI, tests under web/src, and labels read aloud on a few buttons (top bar's profile button, dashboard, the CVs list)
- Started: 2026-12-28    Last update: 2026-12-28
- State: in progress
- Next: lint and the label rule of the new accessibility checker, then the tests jsdom 31 changes; nothing changes on the screens
