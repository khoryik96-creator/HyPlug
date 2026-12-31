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

### Small fixes of older faults (1.308.1)
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/small-fixes
- Touches: the top bar's css (web/src/theme.css, global-search.css), tick boxes and Other notes on call pages, the salary reader (backend/internal/modules/candidates/internal/salary), the day in bounces, formatted CVs and notes brought in from JobAdder
- Started: 31 Dec 2026    Last update: 31 Dec 2026
- State: reviewed, pull request opened, waiting for its checks
- Next: merge once they are green, then take this entry out
