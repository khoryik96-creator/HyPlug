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


### Terms of business and benefits easier to read, and Bola's summaries of them shorter
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/benefits-terms-tidy
- Touches: web/src/components/CompanyTerms.tsx, CompanyBenefits.tsx, CompanyDocuments.tsx and their styles; ai/src/hiringplug_ai/jobs/benefits_*.py, read_benefits.py, terms_prompt.py; platform/simpledoc (long rows in a PDF)
- Started: 2026-12-29    Last update: 2026-12-29
- State: in progress
- Next: the two panels redrawn (facts on lines of their own, conditions in groups), then the reader's instructions for short summaries that keep amounts, days and differences by grade; after it Bola answers the rate and the benefits of a client (branch claude/bola-client-answers)
