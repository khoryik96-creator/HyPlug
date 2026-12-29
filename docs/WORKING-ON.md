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

### Add contact: LinkedIn's hits shown in the form (1.295.0)
- Who: Claude (owner's account)
- Branch: claude/contact-search
- Touches: `web/src/components/ContactLinkedinSearch.tsx`, `ContactForm.tsx`, `ContactFromLinkedin.tsx`, `LinkedinPageFinder.tsx`
- Started: 29 Dec 2026, 01:30 UTC. Last update: 29 Dec 2026, 01:45 UTC
- State: being built (as Search LinkedIn for the company does it).
- Next: tests, pictures, push, CI, merge once green.
