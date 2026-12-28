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

### Recorded calls, step 4: Malay and Chinese calls as fast as English ones
- Who: Claude (account A), the owner's session "HyPlug"
- Branch: claude/calls-malay-chinese
- Touches: ai/src/hiringplug_ai/dictation (parakeet, mixed, a third model), jobs/dictation_transcribe.py, call_reader.py, the speech container's memory (deploy), docs/ai-worker.md
- Started: 2026-12-28    Last update: 2026-12-28
- State: in progress
- Next: calls set to Malay or Chinese are read by the fast readers too, with a small Chinese reader (Fun-ASR-Nano's CTC half, Apache 2.0) beside them; Whisper stays as the way back. English calls must come out as before.
