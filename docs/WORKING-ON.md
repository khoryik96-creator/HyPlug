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

### Bola proposes, you confirm (1.232.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-actions
- Touches: assistant module (contract: AssistantAction on answers and assistant.answered; answer storage; new migration), ai/src/hiringplug_ai/jobs/assistant_ask.py (Bola's prompt and reading its proposals), web/src/components/bola/ (action cards under an answer)
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: Bola proposes adding a note, a reminder or a stage move for a candidate in its answer; shown as a card, done only when the recruiter clicks, through the existing notes and pipeline endpoints. Then tests, review, PR, merge when green, remove this entry. Next after: Bola nudges, remembers dropped records, faster voice replies.
