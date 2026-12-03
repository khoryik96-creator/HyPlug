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
- State: merged since the last update: 1.115.0 (Attach JD offers the job's ad as its careers-page link),
  1.116.0 (Notes and activity as a list beside a reader), 1.116.1 (companion 1.10.3: connects only a HyPlug,
  shows its version, LinkedIn's PDF taken again after Kano's approach), 1.117.0 (companion 1.11.0: Import CV
  and Create job from WhatsApp Web, one click, with alerts). Waiting for the owner to try 1.11.0 on real
  WhatsApp Web (built without it: the popup's page report is for fixing its FIND table) and the LinkedIn PDF.
  Queued by the owner: faster backend tests; HEIC pictures; joining a chat's photos into one CV; a drop area
  for the WhatsApp app's files.
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
