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

### Add a row below in an email's table (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-table-row
- Touches: web/src/components/clientEmail (RichEditor toolbar, table tools)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: a Row below button when the caret is in a table cell, Tab in the last cell adds a row. Tests, screenshot, review, PR, merge when green.

### Bola learns from corrections and thumbs up/down (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-learn
- Touches: assistant module (feedback table, answer prompt), ai/ assistant_ask, web/src/components/bola (answer bubbles: thumbs and correct)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: store thumbs and corrections per agency, feed close past corrections back into answers. Tests, review, PR, merge when green.
