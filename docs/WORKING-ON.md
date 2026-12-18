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
### Bola: short answers (1.220.3), throw the ball (1.221.0), call Save at the top (1.222.0), reads aloud (1.223.0), sees the page (1.224.0)
- Who: Claude (account A), session "Bola"
- Branch: claude/bola-short (1.220.3, PR #191), claude/bola-throw (1.221.0), claude/call-save-top (1.222.0); the rest not started
- Touches: Bola's chat prompt (assistant_ask.py), web/src/components/bola/*, the call forms (ScreeningForm.tsx, CallNoteForm.tsx), then the assistant's chat context for the open page
- Started: 18 Dec 2026    Last update: 18 Dec 2026
- State: 1.220.2 merged (Lives in only a place; a name never takes the town beside it); 1.220.3 waiting for its checks; 1.221.0 built and checked in the app, docs next; 1.222.0 built with tests, screenshot and docs next
- Next: merge 1.220.3, 1.221.0 and 1.222.0 in turn; then Bola reads answers aloud with an on/off switch (1.223.0) and Bola sees the page you are on (1.224.0)
### Post-migration fixes and the HyPlug rename (taken over)
- Who: Claude (account B), taken over from Claude (account A) on 26 Nov at the owner's request
- Branch: claude/brave-thompson-k08hlg
- Touches: since 1.57: stage categories, targets, the performance report, Settings lists (renames reach candidates)
- Started: 25 Nov 2026    Last update: 4 Dec 2026
- State: merged since the last update: 1.120.1 (faster CI), 1.121.0 (bell for blind ads and published ads),
  1.122.x (browser tab titles, typing during a recorded call, no stale record after saving), 1.123.x (one
  search for everything, dashboard drag scrolls), 1.124.0 (CV names, numbers, nationality; "+" put in).
  Ready to merge after checks: 1.125.0 (typing kept across pages and tabs; CV beside an update call),
  1.126.x (Save while recording asks for End; a name on two lines), 1.127.0 (owners and admins delete
  call notes; the dashboard and reports follow). Open: an end-to-end test (candidate-packages, salary notes
  after a call) failed once in CI and is not reproduced locally.
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
