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

### Notes without Kind; a call's Summary, Salary details and Full call as tabs; coloured circles for contacts and companies (next free minor at merge)
- Who: Claude (account B), session "brave-thompson"
- Branch: claude/notes-tabs-avatars
- Touches: web/src/components/NoteForm.tsx, Timeline.tsx, TimelineParts.tsx, a new call-tabs component beside them, activity.css; ScreeningCalls leaves Notes and activity (kept on the screening call page); candidates contract (a call's full call id on ScreeningCallSummary) and candidates/screening.go; the contacts and companies lists (a coloured circle with initials, as candidates have)
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "remove kind dropdown", "move full call to under screening call note ... mini tab ... summary ... salary details", "a circle ... for contacts ... hr or hiring manager ... same for companies")
- Next: build, tests, screenshots, review, merge when green.

### Bola: a double click on the chat folds it to its small bar (provisional 1.261.15, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-double-click
- Touches: web/src/components/bola/BolaChat.tsx, bolaLook.css, a new hook beside them, web/src/help/topicsBola.ts
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "double clicking bola chatbox to minimize it")
- Next: build, a look by somebody else, then with today's other small patches or right after them.

### Industries as one compact box on every form (provisional 1.261.14, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/industry-one-box (on top of claude/small-fixes-24dec)
- Touches: web/src/components/IndustryPicker.tsx, industries.css, CompanyForm.tsx, CompanyExtras.tsx, candidateFields.tsx, ProfileQuickEdit.tsx, docs/industries.md, the end-to-end tests that press the picker
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "redesign a few options to make it perhaps more compact"; they chose design 1 of four)
- Next: build, two reviews, fixes, then with today's other small patches or right after them.

### The job card on a candidate: its buttons in one row, the offer on one line (provisional 1.261.13, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/job-card-compact (on top of claude/small-fixes-24dec)
- Touches: web/src/components/CandidateApplications.tsx, Fit.tsx, Offers.tsx, ApplicationPlacement.tsx, Interviews.tsx, candidate-workspace.css
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "buttons are in differnet rows, make it compact")
- Next: build, review, fixes, then with today's other small patches.

### Save pressed while a call is recorded ends the recording and saves the call (provisional 1.261.12, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/save-ends-recording (on top of claude/small-fixes-24dec)
- Touches: web/src/components/useCallSave.ts, CallSaveTop.tsx, dictation/CallTranscript.tsx and RecordCall.tsx, the call forms, help and docs on recorded calls
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "while call is recording clicking save, shud help me to auto end the call recording and save it")
- Next: build, review, fixes, then with today's other small patches.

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

### JobAdder: bring in everyone in one press (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bring-in-all
- Touches: jobadder module (a run that brings in everybody left in the archive, a new table), contracts/modules/jobadder.yaml, the JobAdder archive list page, docs/jobadder-migration.md
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's request): built, reviewed, fixed, green
- Next: joins main after today's small patches, PR, merge, tonight's server update; provisional 1.262.0 and migration 00352.

