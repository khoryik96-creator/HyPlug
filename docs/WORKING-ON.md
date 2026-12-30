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

### Bola: a client's benefits in short, with a button for the full list

- Who: Claude (account A), session "HyPlug pipeline"
- Branch: `claude/bola-short-benefits`
- Touches: Bola's answers about clients (`backend/internal/modules/assistant/bola_client*`, `web/src/components/bola`)
- Started: 2026-12-30. Last update: 2026-12-30.
- State: the server's part is done; the card, the companion's text and the voice are being built.
- Next: Bola reads everything in HyPlug (contacts, fees, salaries), then replies on notes, then a WhatsApp button on a candidate's job.
