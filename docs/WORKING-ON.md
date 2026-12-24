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

### An AI answer with a bracket too many is no longer thrown away; DeepSeek's new model name (1.260.5, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ai-answers-read
- Touches: how every AI answer is read in ai/src/hiringplug_ai (one reader for dictation_sort, call_summary, cv_ai, match_score, lead_titles, talent_write_search, companion_fix, cvstudio), DeepSeek's model names (providers, aiproviders module, AI provider page)
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (found by the owner's AI test: 8 of 56 short calls lost their sorted notes)
- Next: build, review, PR, merge, server at once with the other small patches.

### The box under an imported CV is cut off in the docked email pane (1.260.4, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-import-box
- Touches: web/src/components/outlook (ImportCvButton.tsx and the pane's other small boxes), web/src/pages/outlook-workspace.css
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's picture)
- Next: build, review, PR, merge, server at once with the other small patches.

### Shorter Edit profile form (1.260.2, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/edit-profile-short
- Touches: web/src/components/CandidateForm.tsx and its fields, ProfileQuickEdit.tsx (Tags and Source changed on the Details tab), pages/CandidateDetail.tsx
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress (owner's request)
- Next: build, two reviews, PR, merge, server at once.

### Calls and people's own work stay quick while a big import waits or runs (1.260.3, patch)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/queue-behind-import
- Touches: the job queue's SQL functions and indexes (new migration, provisional 00350), backend/internal/platform/jobqueue, a core worker slot for rank 1, the signed download link's check
- Started: 24 Dec 2026    Last update: 24 Dec 2026
- State: in progress
- Next: build, two reviews, PR, merge right after the Edit profile patch, server at once.

### Recorded calls for 20 consultants at once (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-at-scale (on top of claude/faster-calls)
- Touches: ai/src/hiringplug_ai/dictation, worker.py's slots, jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (speech and AI worker settings)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: in progress (the owner put it first): measured by nine teams, the design is being attacked and settled
- Next: build in two versions (first: a reader container of its own, a lane for what people wait for; then sorting during the call, names, BM and Chinese), a test with 20 calls at once, review; words no worse than 1.261.0 is the hard limit.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: built, green; paused until the recorded calls leave room
- Next: second and final tester, fixes, review, PR after the self-healing one.

### Recorded calls read faster (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/faster-calls
- Touches: ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py, worker.py's dictation slots, web/src/components/dictation (waiting words), deploy/ai.Dockerfile and compose settings for speech
- Started: 22 Dec 2026    Last update: 24 Dec 2026
- State: in progress, the owner put it first (23 Dec): built, reviewed and retested, last fixes under way
- Next: PR, merge, server on 24 Dec after hours; provisional 1.261.0, migration 00351.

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
- State: in progress (owner's request): built, reviewed, last fixes under way
- Next: PR and merge after the two above; provisional 1.262.0 and migration 00352.

