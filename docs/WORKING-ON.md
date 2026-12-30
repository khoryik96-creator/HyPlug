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


### HyPlug comes back by itself after its server restarts (1.299.2)
- Who: Claude (account A), session "HyPlug pipeline"
- Branch: claude/back-after-restart
- Touches: deploy/nginx.conf, docker-compose.yml, update-server.sh; how the API connects to its database; the page's text for a 502
- Started: 30 Dec 2026    Last update: 30 Dec 2026
- State: in progress
- Next: merge when CI is green, then the server update (the owner's yes); after it Bola's short benefits, then Bola reading everything, then replies to notes
