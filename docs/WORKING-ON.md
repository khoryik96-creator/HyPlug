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

### Bola answers how-to and what's-on-screen questions from Help (1.242.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-howto
- Touches: assistant module (bola_how_to.go, the howTo field), web/src/help (topics, howTo search), web/src/components/bola, ai/ bola_help
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: fix the review's 5 findings (server-owned Help catalogue, search gate, synonyms, Malay), merge main, verify, PR, merge when green.

### Bola replies faster by voice (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-voice-faster (starts after 1.239.0)
- Touches: web/src/components/bola/bolaVoice.ts and the speech path; Bola's answer timing
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: queued
- Next: measure where a spoken question's time goes, then cut it. Tests, review, PR, merge when green.
