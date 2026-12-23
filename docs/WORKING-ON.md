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

### Outlook calendars too big for one page sync again (next free patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/outlook-calendar-pages
- Touches: backend/internal/modules/calendars (reading events page by page, the words of a failed sync), perhaps the same check in modules/emails
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's report)
- Next: fix, review, merge when green, server update.

### Email editor: line spacing, and tables made by hand (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-spacing-tables
- Touches: web/src/components/clientEmail (RichEditor, table tools), what the server keeps of an email's styles
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: build, review, merge when green.

### JobAdder: bring in everyone in one press (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bring-in-all (stands on claude/import-no-ai)
- Touches: jobadder module (a run that brings in everybody left in the archive, a new table), contracts/modules/jobadder.yaml, the JobAdder archive list page, docs/jobadder-migration.md
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: background run with progress, pause and stop; then review, PR and merge after claude/import-no-ai and the Waiting list branch.

### Every country in every country list (next free patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/all-countries
- Touches: the job ad form, Find HR, Lead finder and job leads' country choices; backend/internal/platform/country, companies/autofill.go, contacts/hr_scan_domain.go, leads and jobs country names; ai parsing/residence.py
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: build, review, merge when green, server update.

### Contact details in formatted CVs already made: listed and cleaned (next free patch; 1.254.5 stopped new ones)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/cv-contact-cleanup
- Touches: ai/src/hiringplug_ai/cvstudio*.py, jobs/format_studio.py, jobs/render_studio.py; then cvformats module and its screens
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (urgent, owner's request)
- Next: review, checks, merge, server update.

### Job description beside the CV on screening and update calls (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/call-job-description
- Touches: web/src/components/CallCv.tsx and the call pages (ScreeningCall, the update call), JobDescriptionView; help topic, no server change expected
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: build, review, merge when green, ships with the 8 pm update.


### Update call takes salary and notice period, as the screening call does (next free minor at merge)

- Who: Claude (session 01YVRGF2PLWLP4scbQx8dEbz)
- Branch: claude/update-call-salary (stands on claude/call-job-description)
- Touches: candidates module (recording a call with salary and notice; perhaps a small migration), contracts/modules/candidates.yaml, web CallNoteForm, ScreeningForm, ScreeningSalary, ReferenceCheck.tsx, Settings' Candidate update call sections
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress
- Next: the update call saves only what was typed or changed there; its own notice section goes. Tests, review, PR, merge when green.

### Bola asks before reading benefits, and for which company (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-benefits-ask
- Touches: web/src/components/bola (benefitsIntent.ts, BolaChat.tsx, Bola.tsx, useBolaDrop.ts, a new ask card), company lookup from Bola; the reading itself is on main (1.254.2)
- Started: 22 Dec 2026    Last update: 23 Dec 2026
- State: built, reviewed and tested; PR 238 waiting on its checks
- Next: merge PR 238 when green (1.256.0); ships with the 23 Dec 20:00 server update.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress
- Next: drill, second way of reading, testers who try to break it, review, PR after the self-healing one.

### A JobAdder migration never uses up the AI quota (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/import-no-ai
- Touches: jobadder module (reading the archive's CVs, bringing people in, making records live), documents (how an imported CV is read), matching (the new-CV check's queue), the archive's CV check page
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: imports read CVs by the free rules only unless an owner gives the AI a fixed budget; nothing imported queues a paid check; an answer paid for once is never paid again when the person is brought in. Tests, review, PR, merge when green.

### Today list: Done on every row, and an archive of what was done, kept 30 days (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/today-done-archive
- Touches: today module (contract, service, a new table), web/src/components/today, Bola's Needs you now rows (same marks), the hourly upkeep
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: Done on interviews, approvals, chasers and waiting rows too; done rows listed by day in the archive with Put back; gone from the archive after 30 days. Tests, screenshots, review, PR, merge when green.

### JobAdder Waiting list: edit a record, leave some out (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/waiting-list-edit (its web half first on claude/waiting-list-edit-web)
- Touches: jobadder module (waiting list, release rules, a new migration), contracts/modules/jobadder.yaml, web/src/components/jobadder/Waiting*, MakeLive, Settings › JobAdder import
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: on the Waiting list, edit what a company, contact, job or placement comes in with, and take records out one by one or many at once (kept in the archive, can be put back), respected by Make live and hp jobadder-release and by a newer JobAdder upload. Tests, review, PR, merge when green.

### Recorded calls read faster (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/faster-calls
- Touches: ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py, worker.py's dictation slots, web/src/components/dictation (waiting words), deploy/ai.Dockerfile and compose settings for speech
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: a 20 to 30 minute call still reads 14 minutes after End. Measure why (two calls at once, other work on the server), compare faster readers, then build; reviews, PR, merge when green.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: fixes that survive layout changes (not only selectors), checked for finding the right thing, suggested and tried automatically with undo. Tests, review, PR, merge when green.

