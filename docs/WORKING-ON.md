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

### Bola searches candidates for you and shortlists them into a folder (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-search-folder
- Touches: assistant module (a search offer), web/src/components/bola (offers and actions), folders (add items through its public API), candidate search
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: "find data engineers with Snowflake" runs HyPlug's search, shows the top people, and offers to save them to a new or existing folder; the recruiter confirms. Tests, screenshot, review, PR, merge when green.

### AI checks every new profile against open jobs; possible candidates weigh level and function (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/ai-match-new-profiles
- Touches: matching module (possible candidates, scope checks), ai/ (talent ranking, scope check), a job queued when a profile is made, Settings › AI, job page Possible candidates
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: shortlist open jobs by meaning, the AI judges level and function with a reason; a seniority and function guard in the meaning ranking. Tests, screenshot, review, PR, merge when green.

### Recorded calls survive a server update (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/calls-survive-updates
- Touches: web/src/components/dictation (keep and re-send parts), dictations module (keep a recording that failed for a passing reason), ai/ worker (speech check remembered, drain on stop), deploy/ (ai-worker not rebuilt when unchanged, stop grace period)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: parts kept in the browser and re-sent; the AI worker restarts only when it changed, finishes the part it is reading, and remembers its speech check. Tests, review, PR, merge when green.

### Paste or drop a client's benefits on Bola to fill its Benefits section (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-benefits
- Touches: web/src/components/bola (drop and paste), CompanyBenefits form, companies module (read benefits from a document), ai/ (a benefits-reading job)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: Bola reads pasted text or a dropped file into the agency's benefits items; the recruiter reviews the filled-in form and saves. Tests, screenshot, review, PR, merge when green.

### Editing an uploaded formatted CV saves over it, no "(edited)" copy (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/cv-edit-in-place
- Touches: cvformats module (office_upload.go, Word-like editor save), web/src/components/cvEditor/OfficeEditor.tsx
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: save an uploaded formatted CV's edit in place under its own name; drop the "(edited)" copy, its no-room check and the note. Tests, screenshot, review, PR, merge when green.

### Escape closes Outlook's attachment preview from inside the PDF (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/outlook-preview-escape
- Touches: web/src/components/outlook (AttachmentPreview, OutlookMessageFrame), web/src/components/PdfFrame
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: Escape closes the preview even after clicking into the PDF or the message. Tests, review, PR, merge when green.
