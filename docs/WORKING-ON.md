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

### Bola answers "what's new" (1.235.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-whats-new
- Touches: assistant module (a What's new section for chat questions), ai/ assistant_ask, web/src/components/bola/BolaChat and bolaWhatsNew
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: the web sends HyPlug's What's new with a question that asks what is new; Bola answers from it. Tests, review, PR, merge when green.

### Find HR by the company's saved LinkedIn page (1.236.0)
- Who: Claude (account A), a helper of session "relaxed-hopper"
- Branch: claude/find-hr-company-page
- Touches: Find HR people on a company's page (companion and companies module, the Find HR tab), Bola's ball position on the company page
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: search by the saved LinkedIn company page instead of the name filter; never stuck after "Find HR people"; the ball off the "Owner:" label; "Based in" place shown right.

### Revenue forecast per recruiter, candidate by candidate (1.237.0)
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

### Bola voice reminders (1.234.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-reminders
- Touches: Bola's chat offers (assistant module, ai/ assistant_ask and bola_actions, web/src/components/bola/), reminder tasks, and a placeholder on the calendar
- Started: 20 Dec 2026    Last update: 20 Dec 2026
- State: in progress
- Next: "remind me in 3 days / on Thursday / next week to talk about X", typed or said: Bola offers a reminder not tied to a candidate, with a placeholder on the calendar, confirmed with one tap. Then tests, review, PR, merge when green, remove this entry. Next after: Bola answers "what's new", Find HR by the company's saved LinkedIn page, revenue forecast per recruiter.
