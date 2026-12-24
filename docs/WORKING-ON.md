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

### Contacts and companies: choose the columns shown, sort by a column; a rejection's reason optional (provisional 1.265.0)
- Who: Claude (account B), session "brave-thompson"
- Branch: claude/list-columns-sort
- Touches: contacts and companies contracts (a sort and offset on their lists), db/queries/contacts.sql and companies.sql (their ORDER BY), contacts and companies modules' list; web/src/components/ContactTable.tsx, pages/CompanyList.tsx, listColumns.tsx beside them (the columns shown are kept in the browser); pipeline: CheckMove takes no reason as well, ApplicationCard's close forms, **migration 00355** (application_reason_when_closed relaxed; 00353 is the recorded calls', 00354 and 1.264.0 the companion's pull request 262)
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: built, screenshots taken, CI green (owner's asks: "choose what to see/hide ... sorting features"; "rejecting candidate needs a reason ... make it optional")
- Next: merge right after pull request 262 (00354) is on main, so the migrations reach a server in order; then remove this entry.
### Recorded calls for 20 consultants at once (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-nobody-waits (the first version; each later one gets a branch of its own)
- Touches: ai/src/hiringplug_ai/worker.py and jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (speech and AI worker settings)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: in progress (the owner put it first): the first version's three parts (AI worker's lane, server, page) are built and green on the branch, being joined
- Next: join main, a test with 20 calls at once by people who did not build it, fixes, PR (its migration, now 00353, is renumbered above main's highest at the join). That version: nobody's notes wait behind a colleague's, and the page asks again by itself. Then the reader in a container of its own; then the notes at End within seconds; then BM and Chinese, and names. Words no worse than 1.261.0 is the hard limit.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: built; what the first blind testers found is being fixed, new unseen pages are being drawn for the last test
- Next: run the unseen pages, review, fixes, PR after the self-healing one.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 24 Dec 2026
- State: pull request 262 (1.264.0, companion 1.26.0, migration 00354), green; a last look and a rehearsal of the update are running
- Next: what the last look finds, merge, server update tonight (24 Dec); then the companion's version goes to the Chrome Web Store by itself.

