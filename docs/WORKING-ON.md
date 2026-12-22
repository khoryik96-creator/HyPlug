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

### Recorded calls read faster (next free version at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/faster-calls
- Touches: ai/src/hiringplug_ai/dictation, jobs/dictation_transcribe.py, worker.py's dictation slots, web/src/components/dictation (waiting words), deploy/ai.Dockerfile and compose settings for speech
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: a 20 to 30 minute call still reads 14 minutes after End. Measure why (two calls at once, other work on the server), compare faster readers, then build; reviews, PR, merge when green.

### Salaries in many more currencies (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/more-currencies
- Touches: candidates/internal/salary, every list or pattern of currencies (web forms.ts and claims.ts, aiEmail/mask.ts, matching writing_domain.go, jobs jd_read.go, rates, ai receipt_words.py)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: "swiss franc" typed in a call's salary is not recognised, nor are yen, won, dirhams, Canadian, New Zealand and Taiwan dollars, or even "singapore dollars". One list of currencies, read by code, sign and name; reviews, PR, merge when green.

### WhatsApp templates are private to whoever saved them (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/whatsapp-templates-private
- Touches: emails module (whatsapp.go, whatsapp queries, emails.yaml's WhatsApp template operations, a migration on whatsapp_template), web/src/pages/WhatsAppTemplates.tsx and web/src/components/WhatsApp*Template*
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: each person sees, uses, changes and deletes only the WhatsApp templates they saved (the database enforces it); starters per person. Tests, screenshots, review, PR, merge when green.

### A client link can carry any of the candidate's CVs (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/client-link-any-cv
- Touches: shortlists module, cvformats/client.go, internal/app/shortlist_adapters.go, web/src/components/shortlists, web/src/pages/ClientShortlistPage.tsx
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: the picker on Share with client offers every CV (made by HyPlug, edited, uploaded), says what each one shows (name, email, phone, salary), and the client's page opens it. Tests, screenshots, review, PR, merge when green.

### Bola asks before reading benefits, and for which company (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-benefits-ask
- Touches: web/src/components/bola (benefitsIntent.ts, BolaChat.tsx, Bola.tsx, useBolaDrop.ts, a new ask card), company lookup from Bola; reading itself stays with claude/benefits-reading-eval
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: whenever Bola sees benefits (pasted, typed, dropped, any wording, with or without a company name) it asks whether to put them into HyPlug and for which company, company picked for you when it can tell. Tests, screenshots, review, PR, merge when green.

### LinkedIn companion heals itself smarter (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/companion-self-heal
- Touches: extension/linkedin-companion (linkedinfind.js, pagesample.js, pagelocations.js, readers), companion module (fixes, samples, page locations), ai companion_fix job, Settings › LinkedIn companion
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: fixes that survive layout changes (not only selectors), checked for finding the right thing, suggested and tried automatically with undo. Tests, review, PR, merge when green.

### Every reminder Bola sets goes on the calendar too (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/bola-reminder-calendar
- Touches: web/src/components/bola (BolaActions.tsx, bolaRemindMe.ts), assistant module (bola_actions.go), ai jobs/bola_actions.py, how a placeholder counts as busy (calendars, scheduling)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: a reminder about a candidate gets a calendar placeholder and its time, as Remind me does; no tickbox to turn it off. Tests, screenshots, review, PR, merge when green.

### Emails in Outlook look as they do in Outlook (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/email-looks-like-outlook
- Touches: emails module (outlook_reading.go, html.go, drafts of replies and forwards), web/src/components/outlook/OutlookMessageFrame.tsx
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: keep an email's own colours, borders, fonts and spacing (style blocks in comments, background shorthand, windowtext borders and quoted fonts are dropped today), still nothing that runs or loads. Tests, screenshots, review, PR, merge when green.

### After a call is saved, back to the candidate's profile (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/call-save-returns
- Touches: web/src/components/ScreeningForm.tsx, CallNoteForm.tsx, CallSaveTop.tsx, keptPages.ts / typedHold.ts, the call pages (ScreeningCall, ReferenceCheck, ContactCall)
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: once any call is saved, go to the main profile and never back to the emptied call page; no second save while saving or sorting. Tests, screenshots, review, PR, merge when green.

### Benefits reading tried on many lists, and checks its own answer (next free patch at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/benefits-reading-eval
- Touches: ai/src/hiringplug_ai/jobs/read_benefits.py (prompt, and a check that flags facts dropped or cut short), web/src/components/bola benefits reading display, company Benefits form
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: run varied made-up benefit lists through the real reader, screenshot the Benefits form, fix placement, and add the self-check. Tests, review, PR, merge when green.

### JobAdder import: see what is waiting before Make live (next free minor at merge)
- Who: Claude (account A), session "relaxed-hopper"
- Branch: claude/jobadder-waiting-list
- Touches: jobadder module (read-only list of held records and contact buckets), contracts/modules/jobadder.yaml, web/src/pages/JobAdderImport.tsx and a new waiting-list component
- Started: 22 Dec 2026    Last update: 22 Dec 2026
- State: in progress
- Next: list held companies, contacts (by bucket, with reasons), jobs and placements on the JobAdder import page, each openable, before Make live. Tests, review, PR, merge when green.

