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

### Job brief on a client's calls, used on the job and in matching (1.308.0)
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/job-brief
- Touches: notes module (a mark on business development calls, update calls and client meetings), jobs module and job page (a Job brief tab), matching module (possible candidates, Score fit), ContactCall and Timeline
- Started: 2026-12-31    Last update: 2026-12-31
- State: in progress; pushed: the server side of all three (contracts, migration 00389, notes, jobs and matching modules, their tests)
- Next: what the AI is sent and the outdated scores tested through the API; the AI worker's reading of the brief (ai/); the screens (call pages, kept calls, the job's Job brief tab, Possible candidates); Bola, Help, docs, 1.308.0

