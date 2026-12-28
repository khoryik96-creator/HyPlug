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

### Invites and later edits always reach Outlook (1.292.2)
- Who: Claude (account A)
- Branch: claude/invites-reach-outlook
- Touches: backend/internal/modules/calendars, contracts/modules/calendars.yaml, web/src/components/calendar, web/src/pages/Calendar.tsx, the interview form and card, docs/calendar.md
- Started: 28 Dec 2026    Last update: 28 Dec 2026
- State: in progress (urgent, before anything else)
- Next: tests that show the faults are on the branch; the sending, what comes back from Outlook, and the notice of what did not arrive

### The searched words marked on the CV itself on a candidate's page (1.293.0)
- Who: Claude (account A)
- Branch: claude/stop-marking
- Touches: web/src/components/CvPane.tsx, CandidateCv, Documents, components/cvPages, web/src/pages/candidates/CvDesk
- Started: 28 Dec 2026    Last update: 28 Dec 2026
- State: waits for the invites above
- Next: the pages drawn beside the Candidates list on the candidate's page too; Stop marking takes the marks off
