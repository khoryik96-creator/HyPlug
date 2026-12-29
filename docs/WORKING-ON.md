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

### The review of 1.296.0 to 1.299.0, findings fixed as 1.299.1
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/review-1299
- Touches: assistant module (bola_client_*.go, bola.go, the most cards under an answer), simpledoc, companies/benefits.go, ai benefits_short*.py and benefits_facts.py, web CompanyBenefits, CompanyTerms, CompanyDocuments, *DropReading, useReading
- Started: 29 Dec 2026    Last update: 30 Dec 2026
- State: in progress
- Next: read through the fixes, pull request, merge when green
