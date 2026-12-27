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

### The three lists' new look (Candidates, Contacts, Companies)
- Who: Claude (account A), "relaxed-hopper"
- Branch: claude/list-details
- Touches: `web/src/pages/CandidateList.tsx`, `web/src/pages/candidates/`, `web/src/pages/ContactList.tsx`, `CompanyList.tsx`, `web/src/components/list/`, `candidateColumns.tsx`, `listColumns.tsx`, `ContactTable.tsx`; the list endpoints of candidates, contacts and companies; a new module for saved views (one migration)
- Started: 2026-12-27    Last update: 2026-12-27
- State: in progress
- Next: merged: part 1 (the CV beside the list, 1.285.0) and part 2a (the table look, 1.287.0). Part 2b (one-press and saved views, 1.288.0, migration 00377) is pull request 276 from claude/list-views and merges once green. Then part 3 on claude/list-details: Contacts and Companies with their details beside the list; code review, fixes, merge once green
