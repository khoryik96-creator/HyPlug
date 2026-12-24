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

### Contacts and companies: choose the columns shown, sort by a column (next free minor at merge)
- Who: Claude (account B), session "brave-thompson"
- Branch: claude/list-columns-sort
- Touches: contacts and companies contracts (a sort and offset on their lists), db/queries/contacts.sql and companies.sql (their ORDER BY), contacts and companies modules' list; web/src/components/ContactTable.tsx, pages/CompanyList.tsx, a shared column chooser beside them (no migration: the columns shown are kept in the browser, as their order already is)
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "for companies and contacts, can i also choose what to see/hide ... and i also want sorting features"). Notes without Kind, the call tabs and the coloured circles are merged (1.263.0).
- Next: build, tests, screenshots, review, merge when green.
### Recorded calls for 20 consultants at once (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-nobody-waits (the first version; each later one gets a branch of its own)
- Touches: ai/src/hiringplug_ai/worker.py and jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (speech and AI worker settings)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: in progress (the owner put it first): measured, the design is settled and being read once more by a builder with fresh eyes
- Next: first version: nobody's notes wait behind a colleague's (a lane of its own in the AI worker, the page asks again by itself; migration 00353), a test with 20 calls at once, review, PR. Then the reader in a container of its own; then the notes at End within seconds; then BM and Chinese, and names. Words no worse than 1.261.0 is the hard limit.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: built, green; paused until the recorded calls leave room
- Next: second and final tester, fixes, review, PR after the self-healing one.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 24 Dec 2026
- State: built, joined with main 1.260.1, green; paused until the recorded calls leave room
- Next: three reviews, fixes, PR.

