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

### Recruiters can edit their own call notes again (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/recruiter-note-edit
- Touches: notes / call notes edit screen (web), whatever permission or query keeps it loading for recruiters (backend permissions if needed)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: reproduce as a recruiter, fix the endless loading on Edit, tests, review, PR, merge when green, update the server.

### Benefits reading tried on many lists, and checks its own answer (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/benefits-reading-eval
- Touches: ai/src/hiringplug_ai/jobs/read_benefits.py (prompt, and a check that flags facts dropped or cut short), web/src/components/bola benefits reading display, company Benefits form
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: run varied made-up benefit lists through the real reader, screenshot the Benefits form, fix placement, and add the self-check. Tests, review, PR, merge when green.

### AI keys: refuse a key that cannot work (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ai-key-guardrails
- Touches: aiproviders module, contracts/modules/aiproviders.yaml, web/src/pages/AiProvider.tsx
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: refuse a key whose format no provider uses (random digits) at save, refuse choosing a provider whose check failed, and say plainly where the AI is used when the key in use was refused. Tests, review, PR, merge when green.

### JobAdder import: see what is waiting before Make live (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/jobadder-waiting-list
- Touches: jobadder module (read-only list of held records and contact buckets), contracts/modules/jobadder.yaml, web/src/pages/JobAdderImport.tsx and a new waiting-list component
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: list held companies, contacts (by bucket, with reasons), jobs and placements on the JobAdder import page, each openable, before Make live. Tests, review, PR, merge when green.

### Recorded calls survive a server update (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-survive-updates
- Touches: web/src/components/dictation (keep and re-send parts), dictations module (keep a recording that failed for a passing reason), ai/ worker (speech check remembered, drain on stop), deploy/ (ai-worker not rebuilt when unchanged, stop grace period)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: parts kept in the browser and re-sent; the AI worker restarts only when it changed, finishes the part it is reading, and remembers its speech check. Tests, review, PR, merge when green.

