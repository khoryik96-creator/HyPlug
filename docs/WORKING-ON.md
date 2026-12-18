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
### Cleaning up migrated JobAdder contacts (health score, buckets, release with triage)
- Who: Claude (account B), session "brave-thompson" (all its earlier work, to 1.182.1, is merged)
- Branch: claude/contact-cleanup
- Touches: jobadder module (archive contacts: score, buckets, report, release by bucket), its contract and queries,
  one migration, the archive's web page (a Contacts view); reads contacts' email checks (contacts module, through internal/app)
- Started: 18 Dec 2026    Last update: 18 Dec 2026
- State: in progress
- Next: health score and buckets for archived contacts, a dry-run report, release only Keep and Check; tests,
  screenshot, review, merge when green, then remove this entry
### Drop a record on Bola (1.225.0)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-drop
- Touches: assistant module (Bola), matching (one query, one index migration), app assistant adapters, web/src/components/bola/*, record grips on the candidate, job, company and contact pages and CV list
- Started: 18 Dec 2026    Last update: 18 Dec 2026
- State: in progress
- Next: build backend and web, tests, screenshot, review, PR, merge when green, then remove this entry
