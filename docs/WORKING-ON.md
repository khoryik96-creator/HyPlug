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

### Post-migration fixes and the HyPlug rename (taken over)
- Who: Claude (account B), taken over from Claude (account A) on 26 Nov at the owner's request
- Branch: claude/brave-thompson-k08hlg
- Touches: since 1.57: stage categories, targets, the performance report, Settings lists (renames reach candidates)
- Started: 25 Nov 2026    Last update: 3 Dec 2026
- State: merged since the last update: 1.115.0 to 1.117.0 (careers-page ad links, Notes and activity as a
  list and reader, companion 1.10.3 and 1.11.0: connects only a HyPlug, LinkedIn's PDF, Import CV and Create
  job from WhatsApp Web), 1.118.0 (HEIC pictures), 1.119.0 (companion 1.12.0: a CV sent as several photos is
  one CV), 1.120.0 (a JD dropped anywhere on Jobs). Waiting for the owner to try the companion on real
  WhatsApp Web and LinkedIn. Next, if the owner agrees: CI's browser smoke tests in parallel (15 of CI's
  17 minutes; the Go tests take 5).
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
