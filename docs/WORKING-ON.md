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
### Activities: colleagues who joined (merged 1.155.0), editing activities, a reference check from a file
- Who: Claude (account A), the owner's "allow me to edit the activities too ... after editing it shouldn't increase the kpi count" and "for reference check ... allow me to upload a file instead and record as a call, the file should be accessible under CV and files"
- Branch: claude/edit-activities (1.156.0), claude/reference-file (1.157.0)
- Touches: notes module (edit in place, a reference note's file), documents (a reference file kind, not read as a CV), the call pages and timeline, the CV and files tab, docs
- Started: 9 Dec 2026    Last update: 9 Dec 2026
- State: claude/edit-activities (1.156.0, migration 00268): built, reviewed, review fixes in, main (#114) merged in, verified; ready for a PR. claude/reference-file: in progress
- Next: open the PR for claude/edit-activities and merge it; build, review, fix and merge claude/reference-file.
### Leads: one Leads module with CV Studio's Lead Finder and Job Leads
- Who: Claude (account A), the owner's "transplant lead finder and job leads from CV Studio (Main) ... a unified module ... a search bar to find a candidate within the ATS and select which CV to parse to find leads"
- Branch: claude/leads-unified (then one branch per step)
- Touches: leads module (contract, Go, queries, new migrations), web Leads page and a Find leads entry on the candidate page, the companion (save a LinkedIn job ad, one per click), aiusage (lead_finder feature), settings (search provider keys), docs
- Started: 9 Dec 2026    Last update: 9 Dec 2026
- State: in progress (plan approved: results saved only when picked; LinkedIn one ad per click; no CV Studio import; search provider chosen per company: free, Tavily or others)
- Next: step 1 unified page and shared list, step 2 Lead Finder (free), step 3 search providers, step 4 companion ad capture, step 5 AI titles.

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
