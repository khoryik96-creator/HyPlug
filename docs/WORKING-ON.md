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

### Benefits read by Bola come out in short (1.298.0)
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/benefits-in-short
- Touches: ai/src/hiringplug_ai/jobs/benefits_*.py, read_benefits.py and terms_prompt.py, web/src/components/facts.ts, CompanyBenefits*, docs
- Started: 29 Dec 2026    Last update: 29 Dec 2026
- State: in progress
- Next: unit tests of the second AI step (benefits_short*.py), the web's lines of one name, docs, What's new, own review, PR. After it, on a branch of its own: Bola answers a client's rate and benefits (assistant module, BolaChat).
