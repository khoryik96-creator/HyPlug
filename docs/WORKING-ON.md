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

### HyPlug keeps LinkedIn's number for a company once read (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/company-number-kept
- Touches: companies module (a small new table and two operations), Find HR (FindHR.tsx, findHrRun.ts), Job leads (clientPull.ts, LinkedInJobSearch.tsx), contacts' LinkedIn checks (LinkedinChecks.tsx, contactLinkedin.ts)
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress
- Next: build, review, PR, merge when green.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress
- Next: drill, second way of reading, testers who try to break it, review, PR after the self-healing one.

### Find HR on LinkedIn's newer People page, and no waiting rows on Today (1.254.1)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/today-no-waiting
- Touches: extension/linkedin-companion reader.js, worker.js (companion 1.25.3); web/src/pages/LinkedInChanged.tsx; today module (its waiting rows removed)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in review
- Next: PR, merge when green, server update.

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

### Bola's candidate search ranks like Possible candidates (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-search-level
- Touches: assistant (search offer), candidates search (ranking a search for a role), matching level.go through internal/app; ai jobs/bola_search.py; web/src/components/bola BolaSearch.tsx, bolaFound.ts
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: a search for "business analyst" puts business analysts first, not newest first, and heads and C-level apart below. Measured on made-up candidates, tests, review, PR, merge when green.

### CV formatting remembers your alignment and summary choices (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/cv-format-remembered
- Touches: web/src/components FormatCv.tsx, BatchFormat.tsx; identity module's own settings (/v1/me/preferences)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: once chosen, the paragraphs' alignment and the AI summary's length and focus are kept for the person (any browser) and shown as one line with Change. Tests, screenshots, review, PR, merge when green.

### LinkedIn fails while adding a company, contact or candidate: fill it in by hand (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-by-hand
- Touches: web/src/components CompanyForm, CompanyLinkedinFind, CompanyLinkedinFill, LinkedinPageFinder, LeadCompanyChoice, ContactFromLinkedin, LinkedInImport, CvImports, CandidateForm (opened with a LinkedIn link)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: a LinkedIn search or read that fails or takes long says so kindly and offers to fill the form in by hand, what was typed kept. Tests, screenshots, review, PR, merge when green.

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

### Bola asks before reading benefits, and for which company (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-benefits-ask
- Touches: web/src/components/bola (benefitsIntent.ts, BolaChat.tsx, Bola.tsx, useBolaDrop.ts, a new ask card), company lookup from Bola; reading itself stays with claude/benefits-reading-eval
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: whenever Bola sees benefits (pasted, typed, dropped, any wording, with or without a company name) it asks whether to put them into HyPlug and for which company, company picked for you when it can tell. Tests, screenshots, review, PR, merge when green.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: fixes that survive layout changes (not only selectors), checked for finding the right thing, suggested and tried automatically with undo. Tests, review, PR, merge when green.

### Benefits reading tried on many lists, and checks its own answer (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/benefits-reading-eval
- Touches: ai/src/hiringplug_ai/jobs/read_benefits.py (prompt, and a check that flags facts dropped or cut short), web/src/components/bola benefits reading display, company Benefits form
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: run varied made-up benefit lists through the real reader, screenshot the Benefits form, fix placement, and add the self-check. Tests, review, PR, merge when green.

