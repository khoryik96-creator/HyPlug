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

### AI answers that never name the AI, and assistant questions beyond the CV
- Who: Claude (account A), the owner's "dont display deepseek watermark or indicate deepseek. and during screening call, it shud allow me to ask things outside of the cv as well"
- Branch: claude/ai-unnamed
- Touches: ai/src/hiringplug_ai/jobs/assistant_ask.py, assistant_email.py, interview_prep.py, providers/__init__.py; web/src/components/Assistant.tsx, Fit.tsx; help topic Tools
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: in progress
- Next: task verify, PR, code review, merge when green; remove this entry once merged.

### WhatsApp CV imports named by their file; clearer CV imports in the bell (1.148.1)
- Who: Claude (account A), the owner's "cv import but kinda confuisng the notification" ("5 pages / Added to 5 pages", "those are imported from whatsapp")
- Branch: claude/whatsapp-import-names (PR 105)
- Touches: extension/linkedin-companion/whatsapp.js; web/src/components/whatsapp/whatsappImports.ts, outlook/CvImportsInBell.tsx
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: ready to merge (CI running)
- Next: merge when green after PR 104; remove this entry once merged.

### Look-alike fonts for CVs' Word fonts (1.148.2)
- Who: Claude (account A), the owner's "include as many fonts as possible so this issue doesnt happen in the future" (a Garamond CV cut off in its PDF)
- Branch: claude/cv-fonts
- Touches: deploy/ai.Dockerfile, deploy/fonts/, .github/actions/document-tools, .github/scripts/document-tools.packages, ai/src/hiringplug_ai/fonts.py
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: in progress
- Next: verify by rendering, PR, code review, merge when green; remove this entry once merged.

### LinkedIn companion: side panel, Add to HyPlug, Connect + note (from Kano)
- Who: Claude (account A), the owner's "make HP browser dockable like Kano, transplant LinkedIn auto connect from Kano, and a module to retrieve a profile and upload on HP"
- Branch: claude/companion-side-panel, then claude/companion-add-profile, then claude/companion-connect (stacked)
- Touches: extension/linkedin-companion (manifest, worker, new panel), extension/store/listing.md, web/public/companion-privacy.html, web/src/companion.ts, LinkedInImport, the intake module (LinkedIn link on a CV import), docs
- Started: 8 Dec 2026    Last update: 8 Dec 2026
- State: in progress
- Next: build each branch with tests and screenshots, task verify, PRs; remove this entry once merged.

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
