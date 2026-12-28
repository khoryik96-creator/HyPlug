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


### Recorded calls: the reader starts on a server again (1.291.2, urgent)
- Who: Claude (account A), session "recorded calls"
- Branch: claude/call-reader-ready
- Touches: ai/src/hiringplug_ai/__init__.py, tests of the reader of recorded calls, one step of the Docker job in ci.yml, docs/ai-worker.md
- Started: 2026-12-28    Last update: 2026-12-28
- State: in review (PR 288)
- Next: merge when green, then the server update on the owner's word

### Recorded calls: a backup for their reader (1.291.3)
- Who: Claude (account A), session "recorded calls"
- Branch: claude/call-reader-backup
- Touches: ai/src/hiringplug_ai/ (dictation_backup.py, dictation_slots.py, worker.py, call_reader.py, queue.py, download.py), deploy/update-server.sh, the reader's sentence in Settings > System and the alert email, docs/ai-worker.md
- Started: 2026-12-28    Last update: 2026-12-28
- State: in review (PR 289, stands on PR 288)
- Next: merge when green, after PR 288

### Names heard right in recorded calls (step 5)
- Who: Claude (account A), session "recorded calls"
- Branch: claude/call-names
- Touches: ai/src/hiringplug_ai/dictation/ (the reader's second look at names), call_reader.py, jobs/dictation_transcribe.py; contracts/modules/dictations.yaml (names sent with a recording), backend/internal/modules/dictations/; web/src/components/dictation/ and the pages a call is recorded on (screening, update, reference, contact calls, notes)
- Started: 2026-12-28    Last update: 2026-12-28
- State: in progress
- Next: the reader's part first (names given with a call are looked for in the sound, also beside Malay words), then the names sent along by the pages; to be 1.292.0
