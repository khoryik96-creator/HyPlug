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

### Bola voice reminders (1.234.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-reminders
- Touches: Bola's chat offers (assistant module, ai/ assistant_ask and bola_actions, web/src/components/bola/), reminder tasks, and a placeholder on the calendar
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: "remind me in 3 days / on Thursday / next week to talk about X", typed or said: Bola offers a reminder not tied to a candidate, with a placeholder on the calendar, confirmed with one tap. Then tests, review, PR, merge when green, remove this entry. Next after: Bola answers "what's new", Find HR by the company's saved LinkedIn page, revenue forecast per recruiter.
