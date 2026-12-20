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

### Bola remembers the conversation and dropped records (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-remembers
- Touches: assistant module (Bola chat sections), ai/ assistant_ask, web/src/components/bola (BolaChat, the dropped-record context)
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: starting
- Next: Bola keeps earlier turns and the records dropped on it within a conversation. Tests, review, PR, merge when green.

### Bola replies faster by voice (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-voice-faster (starts after 1.239.0)
- Touches: web/src/components/bola/bolaVoice.ts and the speech path; Bola's answer timing
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: queued
- Next: measure where a spoken question's time goes, then cut it. Tests, review, PR, merge when green.

### Find HR by the company's saved LinkedIn page (1.236.0)
- Who: Claude (account A), a helper of session "relaxed-hopper"
- Branch: claude/find-hr-company-page
- Touches: Find HR people on a company's page (companion and companies module, the Find HR tab), Bola's ball position on the company page
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: search by the saved LinkedIn company page instead of the name filter; never stuck after "Find HR people"; the ball off the "Owner:" label; "Based in" place shown right.

### Revenue forecast per recruiter, candidate by candidate (1.239.0, after the Word CV update)
- Who: Claude (account A), a helper of session "relaxed-hopper"
- Branch: claude/forecast-by-candidate
- Touches: revenue forecast (placements/reports), its page in web/src
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: per recruiter and month, each candidate (job title, stage final/offer/placed, value) behind forecast and pipeline; forecast worked out from pipeline value, can be typed over; fees and salaries behind their permissions.

### Uploaded Word CVs open in the Word-like editor (1.238.0)
- Who: Claude (account A), a helper of session "relaxed-hopper"
- Branch: claude/word-cv-editor
- Touches: CV Studio's Word-like editor (documents/cvstudio, ai/cvstudio), its web screen
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: an uploaded .docx formatted CV opens in the Word-like editor, or the message says plainly why it cannot.
