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
  1.116.0 (Notes and activity as a list beside a reader). In progress: **Import CV and Create job from WhatsApp**
  (1.117.0 on): one-click buttons on each file in a WhatsApp Web chat (the companion, LinkedIn companion 1.11.0,
  web.whatsapp.com asked for at run time), the file handed to the open HyPlug tab and imported as Outlook's
  Import CV does, with an alert and HyPlug's bell; then Create job; then a drop area for the WhatsApp app;
  HEIC pictures read. Touches extension/linkedin-companion, web/src (companion bridge, import), filekind.
  Queued by the owner: faster backend tests.
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
