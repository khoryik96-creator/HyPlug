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

### Editing an uploaded formatted CV saves over it, no "(edited)" copy (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/cv-edit-in-place
- Touches: cvformats module (office_upload.go, Word-like editor save), web/src/components/cvEditor/OfficeEditor.tsx
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: save an uploaded formatted CV's edit in place under its own name; drop the "(edited)" copy, its no-room check and the note. Tests, screenshot, review, PR, merge when green.

### Accept, Tentative and Decline on Outlook meeting invites (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/outlook-meeting-invites
- Touches: Outlook mail reading (web/src/components/outlook/OutlookReadingPane and its module's contract/handlers), Microsoft Graph events
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: a meeting request shows its time, place and Accept / Tentative / Decline. Tests, screenshot, review, PR, merge when green.

### Escape closes Outlook's attachment preview from inside the PDF (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/outlook-preview-escape
- Touches: web/src/components/outlook (AttachmentPreview, OutlookMessageFrame), web/src/components/PdfFrame
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: Escape closes the preview even after clicking into the PDF or the message. Tests, review, PR, merge when green.

### AI call summaries beside a formatted CV being edited (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/cv-editor-call-summary
- Touches: web/src/components/cvEditor (CallNotesAside), web/src/components/CallSummary
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: the CV editor's Call notes panel also shows recorded calls' AI summaries. Tests, screenshot, review, PR, merge when green.

### Add a row below in an email's table (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-table-row
- Touches: web/src/components/clientEmail (RichEditor toolbar, table tools)
- Started: 21 Dec 2026    Last update: 21 Dec 2026
- State: in progress
- Next: a Row below button when the caret is in a table cell, Tab in the last cell adds a row. Tests, screenshot, review, PR, merge when green.
