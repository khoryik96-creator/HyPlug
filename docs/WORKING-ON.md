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
- Branch: claude/list-views
- Touches: `web/src/pages/CandidateList.tsx`, `web/src/pages/candidates/`, `web/src/pages/ContactList.tsx`, `CompanyList.tsx`, `web/src/components/list/`, `candidateColumns.tsx`, `listColumns.tsx`, `ContactTable.tsx`; the list endpoints of candidates, contacts and companies; a new module for saved views (one migration)
- Started: 2026-12-27    Last update: 2026-12-27
- State: in progress
- Next: part 1 (the CV beside the list, 1.285.0) is merged; part 2a (the table look, last contact, company facts, 1.286.0) is pull request 275 from claude/list-tables and merges once green. Then part 2b: ready-made views with their counts and saved views (a new module, one migration); part 3: Contacts and Companies with their details beside the list. Each: code review, fixes, merge once green

### JobAdder's job applications come over
- Who: Claude (account A), "JobAdder migration"
- Branch: claude/jobadder-applications
- Touches: jobadder module (new domain_applications.go, import_applications.go; import.go, bring*.go), pipeline module (new imported.go), the reports that count applications, a migration on `application`, `web/src/pages/JobAdderImport.tsx`
- Started: 2026-12-27    Last update: 2026-12-27
- State: in progress
- Next: who was on which job and how far in JobAdder, onto HyPlug's job boards: its 13 active steps under their own names, its 7 ended ones as rejected or withdrawn with JobAdder's wording as the reason
