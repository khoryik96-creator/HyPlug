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

### Four finished updates in one (1.275.2 to 1.279.0): recorded calls, LinkedIn, worth a call again, Bola's new look
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ready-27dec (PR 268)
- Touches: only what the next four entries touch; it joins PRs 264, 265, 266 and 267 so that one merge and one server update are enough
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: its checks are running, then it waits for the owner's word
- Next: merge, server update, the companion to the Chrome Web Store; then the four entries below go too. If only some are wanted: their own pull requests, and this one is closed.

### JobAdder: later notes and CVs reach people already brought in (next free minor at merge)
- Who: Claude, session "MigratorX / JobAdder import"
- Branch: claude/jobadder-later-notes
- Touches: jobadder module (the import, Bring into HyPlug), documents module (imported.go, retention.go only), the runs on Settings › JobAdder import, one migration (the next free number at merge)
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: in progress
- Next: build, review of the whole branch, then ask the owner to merge.

### Recorded calls for 20 consultants at once (1.276.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-nobody-waits (PR 264; contains claude/fonts-wait-when-asked, 1.275.2, PR 263)
- Touches: ai/src/hiringplug_ai/worker.py, lane.py, providers/ and jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (AI worker settings), deploy/fonts/fetch_fonts.py, migration 00368
- Started: 23 Dec 2026    Last update: 27 Dec 2026
- State: done, joined with 1.275.1, every check green; waits for the owner's word to merge
- Next: merge, server update.

### LinkedIn reading that survives LinkedIn's redesigns (1.277.0, companion 1.27.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting (PR 265; stands on PR 264)
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); the line under a contact's LinkedIn link
- Started: 23 Dec 2026    Last update: 27 Dec 2026
- State: done and reviewed, every check green; waits for the owner's word
- Next: merge after PR 264, server update, the companion to the Chrome Web Store.

### Worth a call again: old candidates for open jobs (1.278.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-old-candidates (PR 266; stands on PR 264)
- Touches: matching module (possible.go, watch.go, again.go) and contract, today module (a new kind of row), assistant/bola_find.go, web/src/components/possible, migration 00369; small read-only questions to notes, emails, candidates, pipeline and placements
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: done and reviewed, every check green; waits for the owner's word
- Next: the owner's word, then merge after PR 265 (join main first), server update.

### Bola's new look: four balls with their own trails, each person picks theirs (1.279.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-looks (PR 267; contains claude/fonts-wait-when-asked)
- Touches: web/src/components/bola (the ball, its throw, the tutorials' and the dance's trail; new folder look/), Settings › Bola (now for everyone; what Bola learned stays the owner's), identity module (one more of a person's own settings), migration 00370
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: done and reviewed; its checks are running
- Next: the owner's word, then merge after PR 266 (join main first), server update.

### Bola pitches candidates to clients who are hiring (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-pitches (stands on PR 266)
- Touches: leads module (a lead's ad compared with the candidates), today module (a new kind of row), web lead pages and Bola's nudges, one migration after 00370; small read-only questions to matching, meaning, pipeline and contacts
- Started: 27 Dec 2026    Last update: 27 Dec 2026
- State: in progress again; half done and pushed
- Next: the hourly step, the Today row, the screens, Bola's nudge, tests. A lead's job ad that a candidate fits: Bola says so, and drafts the email for a person to edit and send. Never sent by itself.
