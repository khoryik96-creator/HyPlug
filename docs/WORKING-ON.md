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

### An optional interview date when moving a candidate to an interview stage
- Who: Claude (account A), the owner's "an optional date when I move a candidate to interview, for a reminder and a calendar block"
- Branch: claude/interview-date-on-move
- Touches: web/src/components/StagePrompt.tsx, PipelineBoard.tsx, CandidateApplications.tsx, a new InterviewDatePrompt.tsx (web only: the interviews API as it is)
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: in progress
- Next: build, tests, screenshots, task verify, PR; remove this entry once merged.

### LinkedIn companion: side panel, Add to HyPlug, Connect + note (from Kano)
- Who: Claude (account A), the owner's "make HP browser dockable like Kano, transplant LinkedIn auto connect from Kano, and a module to retrieve a profile and upload on HP"
- Branch: claude/companion-side-panel, then claude/companion-add-profile, then claude/companion-connect (stacked)
- Touches: extension/linkedin-companion (manifest, worker, panel.html/panel.js/panelimport.js, sidepanel*.js), extension/store/listing.md, web/public/companion-privacy.html, web/src/companion.ts, web/src/components/linkedin/, LinkedInImport, the Companion page, the intake module (LinkedIn link on a CV import, GET /v1/cv-imports/linkedin-check), migration 00263, docs
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: claude/companion-side-panel (1.148.0, companion 1.14.0) and claude/companion-add-profile (1.149.0, companion 1.15.0) pushed, review fixes in, waiting for the owner; claude/companion-connect not started
- Next: claude/companion-connect, stacked on companion-add-profile: Kano's one-profile Connect + note in the side panel with all of Kano's LinkedIn features, as the owner asked ("the auto connect, shud have all the features kano ahs like template, word limit etc"): note templates (saved, picked, filled with the person's name), the note's word and character limit shown as it is typed, and daily and weekly caps. Remove this entry once all three are merged.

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
