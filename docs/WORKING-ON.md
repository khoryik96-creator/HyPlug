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

### Code review of 1.294.1 to 1.295.1, findings fixed as 1.295.2
- Who: Claude (account A), "HyPlug" session
- Branch: claude/review-1295
- Touches: the contact form's LinkedIn search (web/src/components/contactLinkedin.ts, contactPeople.ts, ContactForm.tsx, ContactLinkedinSearch.tsx, linkedin/linkedinAsk.ts), CompanyLinkedinFind.tsx, hiding Chinese amounts from the AI (platform/redact/numbers.go, aiEmail/mask.ts)
- Started: 2026-12-29    Last update: 2026-12-29
- State: in progress
- Next: eight findings to fix with tests, then the pull request

