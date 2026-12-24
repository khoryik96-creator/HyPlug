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

### Recorded calls for 20 consultants at once (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-at-scale (on top of claude/faster-calls)
- Touches: ai/src/hiringplug_ai/dictation, worker.py's slots, jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (speech and AI worker settings)
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (the owner put it first)
- Next: measure, design, build, a test with 20 calls at once, review; words no worse than today is the hard limit.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (on top of claude/companion-self-heal)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress
- Next: drill, second way of reading, testers who try to break it, review, PR after the self-healing one.

### Recorded calls read faster (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/faster-calls
- Touches: ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py, worker.py's dictation slots, web/src/components/dictation (waiting words), deploy/ai.Dockerfile and compose settings for speech
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress, the owner put it first (23 Dec): built, being reviewed and retested
- Next: fixes, PR, merge, server tonight; provisional 1.261.0, migration 00350.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 23 Dec 2026
- State: in progress again (the owner's word, 23 Dec)
- Next: built and green on an older main; joining main 1.260.1, then a replay of past LinkedIn changes, three reviews, fixes, PR.

### JobAdder: bring in everyone in one press (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bring-in-all
- Touches: jobadder module (a run that brings in everybody left in the archive, a new table), contracts/modules/jobadder.yaml, the JobAdder archive list page, docs/jobadder-migration.md
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: finish the build, review, PR and merge; provisional 1.261.0 and migration 00350: whoever merges second renumbers.

