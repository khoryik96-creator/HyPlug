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

### Code review of recorded calls, step 2 (1.290.0)
- Who: Claude (account A), session "HyPlug updates"
- Branch: claude/calls-many-review
- Touches: ai/src/hiringplug_ai (the reader of recorded calls, queue.py, worker.py), jobqueue, deploy/update-server.sh, docker-compose.prod.yml
- Started: 28 Dec 2026    Last update: 28 Dec 2026
- State: in progress
- Next: fix what the review finds, with tests; then 1.290.1

