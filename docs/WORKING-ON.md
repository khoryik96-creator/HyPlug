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

### Faster voice-to-text (1.231.1)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/stt-faster
- Touches: ai/src/hiringplug_ai/dictation/ (fetch, cpp: whisper.cpp's turbo model file), web/src/components/dictation/useDictation.ts (how often a piece's words are asked for), deploy image's model download
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: switch whisper.cpp's turbo to 8-bit weights (1.5x faster on AVX-512, same on AVX2), ask for words sooner, test, review, PR, merge when green, then remove this entry
