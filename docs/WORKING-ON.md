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

### Code review of 1.307.0 to 1.308.1 and its fixes (1.308.2)
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/salary-year-quarter
- Touches: candidates/internal/salary (a year or a quarter that is not the pay's), web/src/components/jobads/AdForms.tsx, docs, What's new, VERSION
- Started: 1 Jan 2027    Last update: 1 Jan 2027
- State: in progress (both findings fixed, tested and looked at in the app; in its checks on GitHub)
- Next: merge once its checks pass, then ask the owner for the server update to 1.308.2.
