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
- Touches: web/src/pages/Companion.tsx (an Add to Chrome link, later), a store upload from GitHub (later)
- Started: 1 Dec 2026    Last update: 1 Dec 2026
- State: waiting for the owner: 1.83.0 merged (store package at /linkedin-companion-store.zip, privacy page, listing text, playbook docs/playbooks/chrome-web-store.md); the owner uploads the first version in the developer dashboard
- Next: once the store gives the item's link, an Add to Chrome button on the companion page; optionally, uploads from GitHub with the store's API (publisher and item ids as repository variables, the Google sign-in as secrets)

### The mic on the owner's AMD server (whisper.cpp)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/relaxed-hopper-ex7y3v
- Touches: the AI worker's dictation (ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py), its image (ai/Dockerfile), deploy settings for dictation
- Started: 30 Nov 2026    Last update: 1 Dec 2026
- State: 1.79.1 merged (whisper.cpp in the AI worker's image, tried by the speech check, today's engine kept as the fallback; its review's findings fixed). Waiting on the owner to update the server and report the speed (the worker's log: speech model checked; or python -m hiringplug_ai.dictation.cpp in the ai-worker container)
- Next: with the owner's numbers from the AMD server, tune if needed (e.g. threads, or a smaller model when it is still slower than speech). Still waiting on the owner: keep or delete the JobAdder full-extraction and Leads workspace branches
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
