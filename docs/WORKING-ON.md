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

### The LinkedIn companion on the Chrome Web Store
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/relaxed-hopper-ex7y3v
- Touches: nothing now (store publishing is in .github/workflows/companion-store.yml)
- Started: 1 Dec 2026    Last update: 1 Dec 2026
- State: waiting for the owner: 1.84.0 merged (Add to Chrome on the companion page; a push to main that raises the companion's version sends it to the store by itself). The owner submits 1.10.1 for review in the developer dashboard; Google approves it
- Next: once approved, recruiters use Add to Chrome and remove the downloaded copy; then remove this entry

### The mic on the owner's AMD server (whisper.cpp)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/relaxed-hopper-ex7y3v
- Touches: the AI worker's dictation (ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py), its image (ai/Dockerfile), deploy settings for dictation
- Started: 30 Nov 2026    Last update: 1 Dec 2026
- State: 1.84.3 merged (whisper.cpp reads each piece at its own length, OpenBLAS lets go between steps, one CPU left free: 0.6 s per second of speech on 4 CPUs). Waiting on the owner to update the server and run python -m hiringplug_ai.dictation.cpp in the ai-worker container (it should be under 1)
- Next: if still over 1, the smaller model (HP_AI_DICTATION_MODEL=small). Still waiting on the owner: keep or delete the JobAdder full-extraction and Leads workspace branches

### The owner's list of 1 Dec (formatted CVs, Outlook window, CV reading, email speed)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/relaxed-hopper-ex7y3v
- Touches: formatted CVs (ai/cvstudio/engine/generate.js, cvformats rename, web/src/components/cvEditor), the Outlook windows and message view (web/src/components/outlook, web/src/pages/Outlook*), the AI worker's fonts (deploy/ai.Dockerfile, deploy/fonts), CV reading's email and phone (ai/src/hiringplug_ai/parsing/contacts.py), Outlook message loading
- Started: 1 Dec 2026    Last update: 1 Dec 2026
- State: merged 1.85.0 and 1.86.0. In PR khoryik96-creator/HyPlug#32 (branch claude/relaxed-hopper-ex7y3v): 1.87.0 (attachments beside the email; a referee's details never the candidate's, rules@4; emails open without waiting for the sync) and 1.88.0 (a copy of emails in each browser, web/src/components/outlook/localMail.ts), with the 15 review fixes of 1.86.0 to 1.88.0; being checked
- Next: merge #32 when green; then wait for the owner (server update, speech test, Chrome Web Store)

### Post-migration fixes and the HyPlug rename (taken over)
- Who: Claude (account B), taken over from Claude (account A) on 26 Nov at the owner's request
- Branch: claude/brave-thompson-k08hlg
- Touches: since 1.57: stage categories, targets, the performance report, Settings lists (renames reach candidates)
- Started: 25 Nov 2026    Last update: 28 Nov 2026
- State: merged: 1.50.1 to 1.55.0, the rename 1.56.0, 1.56.1 (the committed migrations 1.56.0 changed put back),
  1.56.2 (PDFs saved without spaces between words read right; the owner's CV), 1.57.0 (stage categories:
  1st, 2nd and Final Interview on the board, tags and report; owners edit them in Settings › Pipeline stages),
  1.58.0 (Apollo email saved to the contact), 1.59.0 to 1.59.2 (targets per stage category, people picker,
  performance report), 1.60.0 and 1.60.1 (a word renamed in Settings is renamed on every candidate and in
  everyone's favourites; the dropdowns only offer the list), 1.60.2 (its review fixes), 1.61.0 (a Microsoft sign-in
  can connect Outlook mail and calendar too). 1.62.0 (named roles). Nothing in progress. Queued by
  the owner, in order: faster backend tests, accessibility and visual checks in the browser tests.
- Next: the LinkedIn companion's listed name (manifest "name") becomes "HyPlug LinkedIn Companion" once companions
  run 1.7.0 (its updater takes either name from then on).
