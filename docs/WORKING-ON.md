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

### A client already here is found on LinkedIn by name from its Details form (1.261.8, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/company-linkedin-search
- Touches: web/src/components/CompanyForm.tsx, CompanyLinkedinFind.tsx, CompanyLinkedinFill.tsx and what they use, the help topic on companies
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's ask: "for existing client created already without linkedin details, can i search their name on linkedin also")
- Next: build, review, fixes, then with today's other small patches (branch claude/small-fixes-24dec). The industries picker in the same form is being redesigned separately (designs first, the owner picks).

### An offer on a candidate is the figure kept for reference (1.261.7, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/offer-figure-only
- Touches: web/src/components/Offers.tsx, offers module (changing an offer marked as sent, the Today row for offers that end), today module, help and docs on offers
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's picture: Mark as sent and Withdraw are not needed)
- Next: build, review, fixes, then with today's other small patches (branch claude/small-fixes-24dec).

### Recorded calls: figures in the notes can no longer be mixed up (1.261.11, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/call-figures (on top of claude/ai-answers-read)
- Touches: ai/src/hiringplug_ai/jobs/dictation_sort.py (placeholders sent as codes in no order, a check that asks once more), its prompts and tests
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (found by the owner's AI test: in 2 of 24 answers the AI counted the hidden figures itself)
- Next: build, two reviews, then today's small patches go into one pull request (branch claude/small-fixes-24dec, joined there one by one), one CI run, then the server at once.

### An AI answer with a bracket too many is no longer thrown away; DeepSeek's new model name (1.261.10, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ai-answers-read
- Touches: how every AI answer is read in ai/src/hiringplug_ai (one reader for dictation_sort, call_summary, cv_ai, match_score, lead_titles, talent_write_search, companion_fix, cvstudio), DeepSeek's model names (providers, aiproviders module, AI provider page)
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: built, in review (found by the owner's AI test: 8 of 56 short calls lost their sorted notes)
- Next: fixes, then today's small patches go into one pull request (branch claude/small-fixes-24dec, joined there one by one), one CI run, then the server at once.

### The box under an imported CV is cut off in the docked email pane (1.261.9, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-import-box
- Touches: web/src/components/outlook (ImportCvButton.tsx and the pane's other small boxes), web/src/pages/outlook-workspace.css
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: built, in review (owner's picture)
- Next: fixes, then today's small patches go into one pull request (branch claude/small-fixes-24dec, joined there one by one), one CI run, then the server at once.

### Shorter Edit profile form (1.261.6, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/edit-profile-short
- Touches: web/src/components/CandidateForm.tsx and its fields, ProfileQuickEdit.tsx (Tags and Source changed on the Details tab), pages/CandidateDetail.tsx
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: reviewed, last fixes under way (owner's request)
- Next: joined into claude/small-fixes-24dec with today's other small patches: one pull request, one CI run, then the server at once.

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

