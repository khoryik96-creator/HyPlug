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

### Code review of everything new since 1.299.1 (1.299.2 to 1.306.0), every finding fixed
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/review-since-1299
- Touches: wherever a finding is: so far the assistant's look-ups (files of contacts, jobs and placements), the attachments and privacy modules (a person's data copy), tests
- Started: 31 Dec 2026    Last update: 31 Dec 2026
- State: in progress (reading version by version, then fixing)
- Next: finish the reading, fix every finding with a test, merge as 1.306.1
