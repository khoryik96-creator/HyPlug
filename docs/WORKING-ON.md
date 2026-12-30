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

### WhatsApp about a job from a candidate's Jobs tab, and a smaller ball for Bola

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/whatsapp-reach-out`
- Touches: the WhatsApp window and its draft (emails module, web WhatsApp*), jobs/blind_brief.go, the candidate's job card, Bola's default size, Help on WhatsApp
- Started: 30 Dec 2026. Last update: 30 Dec 2026, 15:45Z
- State: built (1.306.0), its last tests and pictures are being made
- Next: pull request, merge; then a code review of everything since 1.299.1, its fixes as one version
