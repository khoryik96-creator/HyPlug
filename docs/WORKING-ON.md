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

### Candidates page with the CV beside the list (then Contacts and Companies)
- Who: Claude (account A), "relaxed-hopper"
- Branch: claude/candidate-cv-view
- Touches: `web/src/pages/CandidateList.tsx` (split into `web/src/pages/candidates/`), `web/src/components/search/ResumeReader.tsx` and `OpenAs.tsx`, a new CV viewer in `web/src/components/cv/pages/`, `web/package.json` (pdfjs-dist). Later slices: the table look of the three lists, ContactList and CompanyList
- Started: 2026-12-27    Last update: 2026-12-27
- State: in progress
- Next: the owner approved the design (list left, CV in the middle, Details / Notes / Activity on the right, "Their CV | Formatted" above the CV); build it, screenshots, code review, merge once green

### JobAdder's job applications come over
- Who: Claude (account A), "JobAdder migration"
- Branch: claude/jobadder-applications
- Touches: jobadder module (new domain_applications.go, import_applications.go; import.go, bring*.go), pipeline module (new imported.go), the reports that count applications, a migration on `application`, `web/src/pages/JobAdderImport.tsx`
- Started: 2026-12-27    Last update: 2026-12-27
- State: in progress
- Next: who was on which job and how far in JobAdder, onto HyPlug's job boards: its 13 active steps under their own names, its 7 ended ones as rejected or withdrawn with JobAdder's wording as the reason
