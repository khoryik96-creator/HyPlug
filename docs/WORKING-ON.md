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

### Bola dances, a Bola tab beside the CV editor, more how-tos, Rejected button, no AI assistant tab (1.268.0); then email templates of one's own (1.269.0) and terms of business read by themselves (1.270.0)
- Who: Claude (account B), session "brave-thompson"
- Branch: claude/brave-thompson-k08hlg
- Touches: web/src/components/bola, web/src/components/cvEditor (Call notes), CandidateDetail/JobDetail/ScreeningCall (the tab), PipelineBoard/PipelineViews, assistant module, migration 00356 (whoever merges second renumbers), help topics; next the emails module's templates (migration 00357) and pages/EmailTemplates; then companies terms and documents
- Started: 25 Dec 2026    Last update: 25 Dec 2026
- State: 1.268.0 pushed, waiting for CI; 1.269.0 in progress
- Next: merge 1.268.0 when green, then the two after it, each on its own version

### Recorded calls for 20 consultants at once (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-nobody-waits (the first version; each later one gets a branch of its own)
- Touches: ai/src/hiringplug_ai/worker.py and jobs/dictation_*.py, dictations module and contract, web/src/components/dictation, the call pages' Sort, deploy (speech and AI worker settings), deploy/fonts/fetch_fonts.py (waits when GitHub answers 429; branch claude/fonts-wait-when-asked, joins this one)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: in progress (the owner put it first): the first version is built, joined with 1.264.0 and green (1.266.0, migration 00356); four testers who did not build it are trying to break it with 20 calls at once
- Next: their findings fixed, main joined again, PR, merge, server after hours. That version: nobody's notes wait behind a colleague's, and the page asks again by itself. Then the reader in a container of its own; then the notes at End within seconds; then BM and Chinese, and names. Words no worse than 1.261.0 is the hard limit.

### LinkedIn reading that survives LinkedIn's redesigns (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/linkedin-lasting
- Touches: extension/linkedin-companion (all its LinkedIn readers, a drill of made-up redesigns in its tests); remembering LinkedIn's number for a company (companies module, Find HR, Job leads, contact checks)
- Started: 23 Dec 2026    Last update: 24 Dec 2026
- State: built on top of 1.264.0; what the first blind testers found is being fixed
- Next: the 178 unseen made-up pages, review, fixes, PR after the calls (next free minor, companion 1.27.0).

