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

### JD links sent by WhatsApp open for at least 90 days (1.295.1)
- Who: Claude (account A)
- Branch: claude/jd-link-lasts
- Touches: private links to a JD (jobs module, shared_files.go, migration 00380), WhatsApp window (JD link), Help › WhatsApp
- Started: 29 Dec 2026    Last update: 29 Dec 2026
- State: in progress
- Next: pictures, own review, pull request, merge once green

