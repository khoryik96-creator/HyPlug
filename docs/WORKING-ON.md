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
### Stronger meaning model: mdbr-leaf-ir (1.231.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/leaf-ir
- Touches: ai/src/hiringplug_ai/meaning/ (model, fetch, folder, query reading), the meaning module's ranking weights (domain.go) and its benches, call outcomes and the rough sort (thresholds for the new model), task setup and the AI image's model download
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: swap the model, retune the rules so benches A/B/C, scope and traps hold, test, review, PR, merge when green, then remove this entry
### Drop a record on Bola (1.230.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-drop
- Touches: assistant module (Bola), matching (one query, one index migration), app assistant adapters, web/src/components/bola/*, record grips on the candidate, job, company and contact pages and CV list
- Started: 18 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: built and screenshotted; code review and fixes running, then PR, merge when green, then remove this entry
