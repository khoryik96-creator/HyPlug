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

### Recorded calls for 20 consultants at once (1.276.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-nobody-waits (PR 264; contains claude/fonts-wait-when-asked, 1.275.2, PR 263)
- Touches: ai/src/hiringplug_ai/worker.py, lane.py, providers/ and jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (AI worker settings), deploy/fonts/fetch_fonts.py, migration 00368
- Started: 23 Dec 2026    Last update: 27 Dec 2026
- State: done, joined with 1.275.1, every check green; waits for the owner's word to merge
- Next: merge, server update.

### LinkedIn reading that survives LinkedIn's redesigns (1.277.0, companion 1.27.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (PR 265; stands on PR 264)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); the line under a contact's LinkedIn link
- Started: 23 Dec 2026    Last update: 27 Dec 2026
- State: done and reviewed; its checks are running
- Next: merge after PR 264, server update, the companion to the Chrome Web Store.

### Bola brings back old candidates for open jobs (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-old-candidates (stands on PR 264)
- Touches: matching module (possible.go, watch.go, a new again.go) and contract, today module (a new kind of row), web/src/components/possible, one migration after 00368; small read-only questions to notes, emails, candidates and pipeline
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: in progress
- Next: people who fit an open job, 2 years or more in the same role, nobody in touch for 6 months: marked under Possible candidates, told on Today, no paid AI.
