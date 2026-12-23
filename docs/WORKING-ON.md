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

### JobAdder: bring in everyone in one press (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bring-in-all (stands on claude/tonight-dec-23, PR 253)
- Touches: jobadder module (a run that brings in everybody left in the archive, a new table), contracts/modules/jobadder.yaml, the JobAdder archive list page, docs/jobadder-migration.md
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: in progress (owner's request)
- Next: finish the build, review, PR and merge after PR 253 (migration 00350).

### Companion: Connect + fill note on the right person (1.260.1, companion 1.25.4)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/connect-right-person (stands on claude/tonight-dec-23, PR 253)
- Touches: extension/linkedin-companion (sidepanel.js, panel.js, connect/), docs/features.md
- Started: 23 Dec 2026    Last update: 23 Dec 2026
- State: built, reviewed, being tested once more against inviting the wrong person
- Next: PR and merge after PR 253, server at once.
