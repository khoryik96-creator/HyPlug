# Roadmap

What is built, and what comes next, in the order that makes the system useful
soonest. Each step is one module (or a small group of them), shipped working
and tested like everything before it. Every module is independent, so steps can
be reordered cheaply: tell us what you need first.

Status: ✅ done · 🔜 next · ⬜ later

## Done

| | What you can do today |
|---|---|
| ✅ | Candidates: add, search, view, edit every profile field (work authorization, notice period, nationality, source, ...) |
| ✅ | Salary (current and expected) that only permitted roles see or edit, enforced by the database too |
| ✅ | CV upload (PDF, Word .docx and old .doc) with text extraction, OCR for scanned pages and two-column layouts |
| ✅ | Roles (owner, admin, recruiter, sourcer, hiring manager, viewer) and an audit log of every change |
| ✅ | Companies: clients, prospects or your own departments; search, add, edit |
| ✅ | Contacts at companies with a built-in email check |
| ✅ | Jobs with a hiring contact, status and a permissioned salary budget |
| ✅ | Pipeline: candidates on jobs, a drag-and-drop board per job, reasons for rejections |
| ✅ | Notes (sensitive ones protected) and an activity timeline on every record; a dashboard |
| ✅ | Import candidates, companies and contacts from CSV, with a report of rows to fix |
| ✅ | Email the client about a candidate: formatted templates with fields (salary for permitted roles), cc/bcc, banners, CVs and files attached |
| ✅ | The candidate page's banner: coloured by status (looking out, passive, not looking, placed), with a column coloured by work authorization, both picked in one click |
| ✅ | A dashboard timeline of stage moves (who moved whom, when) and each candidate's stage history; fit stats with CV Studio's six ratings, strengths, gaps and a recommendation |
| ✅ | Screening calls beside the CV, with the AI assistant: one save updates salary and currency, notice period, work authorization, nationality and (if empty) source, and keeps the notes |
| ✅ | Import CVs and LinkedIn PDFs, one or many, as filled-in candidates (one per email), with each file's progress; LinkedIn links read from CVs, including hidden ones |
| ✅ | Duplicates flagged and merged; tags and skills with filters |
| ✅ | CV parsing: details read from each CV, checked against its text, reviewed and accepted on the candidate's page |
| ✅ | Work history and education on profiles; CV versions compared side by side |
| ✅ | Job ads with publishing rules; a public careers page with an apply form; job board links, feed and Google for Jobs |
| ✅ | Interviews with clash checks, calendar files and interviewer feedback |
| ✅ | Email from the app with templates, sent through your mail server; interview reminders |
| ✅ | Placements with guarantee periods, invoices and protected salary and fee |
| ✅ | Reports: conversion, sources, recruiters, time to fill |
| ✅ | Offers with approvals; replacements owed after a fall-through |
| ✅ | API keys and signed webhooks for your other systems |
| ✅ | Hiring leads from public job boards, careers pages and saved ads |
| ✅ | An AI sidebar and CV vs job fit scores with quoted reasons (off until an AI provider is set up) |
| ✅ | Roles and access: each company chooses what each role may do and which candidates it sees (all, team, own, plus those on its jobs), with teams and owners on candidates and jobs, enforced by the database |
| ✅ | Data protection (PDPA): consent on every candidate, requests with their 21-day due dates, a Data protection page, a copy of a candidate's data; nothing is deleted automatically and records are kept until you decide |
| ✅ | Sign-in with passwords, invitations, password resets and a Team page |
| ✅ | Settings: each company's dropdown options (sources, notice periods, industries, work types) and mandatory fields |
| ✅ | API documentation at `/docs`; one-click local install and update (`update-hiringplug.bat` / `.command`) |

## Product pipeline (review of 22 Nov 2026)

A review of the whole product ranked what would help agencies most. The first
five are being built now; the rest are queued in this order.

| | Item | Why |
|---|---|---|
| ✅ 1.30.0 | **WhatsApp**: a chat link on every phone number, filled-in message templates, the chat logged as activity | Malaysian candidates and clients answer WhatsApp first |
| ✅ 1.31.0 | **Phones**: a compact top bar and lists that fit a phone screen | The top bar overflows at phone width; wide lists scroll sideways |
| ✅ 1.33.0 | **Notifications**: a bell for new applicants, tasks, offers to approve and tomorrow's interviews, each kind switchable in Settings, and an optional morning email | Today these are found only by opening the dashboard |
| ✅ 1.29.0 | **Two-step sign-in** with an authenticator app, recovery codes, owners able to require it | Email and password alone; needed before selling it as a service |
| ✅ 1.32.0 | **Merge duplicate companies and contacts**, with a list of possible duplicates | Only candidates could be merged |
| ✅ 1.34.0 | **Exports and Excel import**: CSV/Excel from every list and report; .xlsx imports | No list or report can be exported |
| ✅ 1.35.0 | **Client shortlist link**: the client sees the shortlist (blind or formatted CVs), approves or rejects with a comment; the stage moves and the answer is logged | Client feedback comes back by email and is typed in |
| ✅ 1.36.0 | **Activity targets and revenue forecast**: calls, CVs sent, interviews arranged per recruiter against targets; fees expected from the pipeline, weighted by stage | Reports cover outcomes, not activity or what is coming |
| ✅ 1.40.0 | **Search by meaning**: candidates found by what they do in the recruiter's words (≈ Meaning in the search box), each with why; a job's possible candidates by meaning first; a local model, nothing sent away | "Talent acquisition" and "recruitment" were different words; titles mislead (Account vs Accounts Executive) |
| 🟡 10 | **Housekeeping**: in-app help and a first-run guide ✅ 1.37.0, a refreshed handover ✅ 1.37.0; old branches tidied (the Leads workspace merged or closed): left to the owner | The feature list is 1,800 lines; some notes are out of date |
| ✅ 1.38.0 | Batch CV formatting | One CV at a time today |
| ✅ 1.39.0 | **Open records** as named tabs (select, close, find); a CV formatted said at once (green bell and tab); **Create job** from an email's JD; Apollo in Settings › Integrations | Records were reopened from the lists; a finished CV had to be checked for |
| ✅ 1.41.0 | **Find HR for a lead** not yet linked to a company: a side panel on Leads picks or adds the company (its LinkedIn page found by the companion), then runs Find HR | A lead had to be linked first |
| ✖ dropped | Gmail replies and bounces read back (needs Google's restricted scope) | Not needed: the agency uses Microsoft mailboxes, which already read replies and bounces; Gmail stays send-only |
| ✅ 1.44.0 | **AI usage and cost per month, with a limit**: one ledger of every AI use, each company's own monthly limit (tokens or money) and prices, warnings at the warning level and the limit, and Settings › AI usage (this month, by feature and by person, 12 months) | Tokens were counted per feature and lost with their records; one server-wide limit; nothing shown |
| ✅ 1.45.0 | **Audit log and who was shown a salary**: the API (the audit log with filters, names and an Excel download; one line per person, candidate, place and day each time a salary is shown, never the amount; formatted CVs with the salary only for roles that may see it; lists ask for salaries), and the page, Settings › Audit log, with Changes and Salary views tabs. API change for integrations: candidate, offer and placement lists and email previews return salaries only with `includeSalary` (see [integrations.md](integrations.md#connecting-your-own-systems-api-keys-and-webhooks-)) | The audit trail has no screen |
| ✅ 1.46.0 | **Sign in with Microsoft**: layout A sign-in page (Microsoft on top, email and password below); only people on the team, from the company's own Microsoft organisation (matched by sign-in name; guests refused); invitations accepted with Microsoft; owners connect from Your account with their password and two-step code; unlink and emailed reconnect links on the Team page; no two-step code after Microsoft; owners can require Microsoft (owners keep passwords); account emails only from the server's mail; Settings › Roles and access box and Team badges. Switched off until the agency has an https address | People sign in only with an email and a password |
| ✅ 1.47.0 | **After a migration, P0** (the owner's post-migration report): a restore gives the files to the API's user and checks it can open them (`hp repair-files` for servers restored before); a CV whose reading fails for good says so (the details read before kept), never "Reading details..." forever, with stuck readings set right by the worker; the emails, calendar updates, webhooks and automations in a restored backup are held until released in Settings › System; one switch pauses paid AI on the whole server, company keys included (and after a restore from another server); `hp` flags before or after the names. Review fixes: `hp jobs` and `hp paid-ai` settle a restore for every company; alert emails wait 72 hours at most, and only for a restore from another server; paid AI work in a backup is held; a cancelled job's record says it was not done; a failed PDF copy can be made again; a job whose worker dies on its last attempt ends; `hp repair-files` never follows a link; CI runs the ownership tests as root. P1 (download links signed at run time, backup verification, AI spend limits) and P2 (Codespaces, diagnostics) to follow | Restored CVs could not be opened; a dead reading waited forever; a restored copy could re-send emails; company keys kept spending with AI "off"; `hp restore NAME -yes` failed |
| ✅ 1.51.0 | **After a migration, P1**: AI jobs whose download link expired (a retry, a restore) are queued again with a newly signed link; each backup is read back as it is made (`hp backup verify NAME` for older ones); a daily AI limit and each feature's own monthly limit in Settings › AI usage; the tokens of a failed AI attempt are counted | A retried job failed on an expired link; a broken backup was found only when restoring; one monthly limit only; failed attempts cost money but were not counted |
| ✅ 1.52.0 | **After a migration, P2: server checks** in Settings › System for the agency that runs the server: the background and AI workers report every half minute with their version, so one that stopped or still runs the old version after an update shows (and is emailed to `HP_ALERT_EMAIL`); the API checks it can save and open files; free disk space; what the alert emails report now | A stopped AI worker or a half-done update showed only as CVs never read; problems reached the alert email but were nowhere in the app |
| ✅ 1.53.0 | **Mail dock**: the Outlook mailbox (inbox, folders, reading, replying) docked on the right beside any page, one dock at a time with the calendar's. Fix: a job title or employer with no spaces wraps inside the candidate header's tile | The mail could only be read on its own page; such a title ran over the next tile |
| ✅ 1.54.0 | **Outlook attachments as in Outlook**: Download all (one .zip), a PDF or picture opens to view on a click; after Send the mail stays where you were | Each file downloaded one by one, a PDF only by downloading it; Send jumped to the Scheduled list |
| ✅ 1.55.0 | **Stale records**: contacts and companies nobody touched for a year (no edit, note, email or job; a contact touched touches its company; automatic checks do not count) get a "Not touched in a year" tag and filter on their lists (and in exports), and the first morning email of each month counts them with links | Data went out of date quietly |
| ✅ 1.56.0 | **Renamed HyPlug** in everything people see: the app, its emails, page titles, Help, the companion's text, the docs. Kept: formatted CVs (the agency's branding), hidden names (Go module, database, `HP_*` settings, Python package, saved keys), and what other systems rely on (webhook headers `X-HiringPlug-*`, the web client names, calendar PRODIDs, the JobAdder tool's program and workspace). The LinkedIn companion takes updates under either name from 1.7.0; its listed name changes in a later release | The product's name changed |
| ✅ 1.56.2 | **CVs saved as PDF without spaces**: on a PDF page that stores no space between words (Word's "Save as PDF" with some fonts), words are told apart by their gap measured against the letters' size; pages that store spaces read exactly as before (the 18 sample PDFs unchanged) | "DatabaseAdministrator · HongLeongBank(PetalingJaya,Malaysia)" |
| ✅ 1.57.0 | **Stage categories**: 1st, 2nd and Final Interview (and any the owner adds, renames or orders in Settings › Pipeline stages) on the board, a candidate's stage tag and the report's pipeline conversion; each stage of a template or job picks its category; owners, and roles given the right, change them | All interview rounds counted as one "Interview" |
| ✅ 1.57.1 | **Review fixes for stage categories and PDF spacing**: the stage history names the rounds of a move between them (it read "Interview → Interview"); a new category never takes a removed one's key (it took over its history and skipped the in-use check); Settings › Pipeline stages opens with the categories right alone; a move reads the job's stages and categories once; a PDF column without spaces on a page with them is read as before | Review of 1.56.0 to 1.57.0 |
| ✅ 1.57.2 | **Invitations arrive without the server's email**: an invitation goes from the inviter's connected mailbox when the server's own email (`HP_SMTP_*`) is not set up or is the Mailpit test inbox; the Team page says how it went, or that it was not emailed (with the link and how to fix it); Settings › System says when the server's email cannot reach anyone | People invited never got an email; the page said "Invitation emailed" all the same |
| ✅ 1.57.3 | **A new job saves what the form shows**: Add job saves the details shown when it is clicked; a click right after a JD filled the form could save the details from before it (seen as an intermittent test failure in CI) | A job added just after dropping a second JD could keep the first JD's details |
| ✅ 1.57.4 | **Tidier attachments**: an Outlook email shows its first 4 attachments, the rest on Show all (Download all still takes every file); Import CV and Create job are icons with tooltips; the email composer's attachments are one row (how many, Attach files) with each file a chip to remove | A long list of attachments filled the reading pane; the composer's attachments box was a bare file input |
| ✅ 1.57.5 | **Outlook keeps syncing past an odd message**: a message Outlook lists without a change date is kept (its received date stands in) and one with no date at all is left out, instead of the folder retrying the same page for ever; Microsoft's links written as /users/{id} are taken as the same mailbox; "could not be read" now says what could not be read, on screen and in the server log | "Outlook could not sync (Microsoft's answer could not be read)" with no way to tell why |
| ✅ 1.57.6 | **Invitations go from your own mailbox**: an invitation goes from the inviter's connected Outlook or Google mailbox (the mail their other emails go by), the server's email only without one. **The Team page says how each invitation went**: under an invited person, the invitation email waiting, sent (when), or failed with the mail server's or Microsoft's answer; Attach file in an Outlook draft is a labelled button, not a lone paperclip, and files dropped anywhere on the draft are attached (one after another); Outlook's folders show their icons as in Outlook (Inbox, Drafts, Sent Items, Deleted Items, Archive, Junk Email, Outbox, Snoozed, Conversation History, a folder for your own) | Invitations the server could not send still read "emailed"; the Outlook paperclip went unnoticed and files could not be dropped; the folder list was bare text |
| ✅ 1.63.0 | **Review of 1.47.1 to 1.62.0, every finding fixed**: named roles keep the team rules (no self-promotion, nothing above your own access, enforced in the database too) and two-step resets follow rank; invitations sent from Outlook leave no copy in Sent Items, owner and admin invitations go only from Outlook or the server, and a mailed invitation is accepted with Microsoft only by the address invited; a session renews for at most a day after sign-in, and tabs share renewals and sign-outs; backups are checked to their last byte; held repeating jobs can be skipped or stopped, and a job that keeps failing stops; the assistant, daily and feature AI limits all hold, and failed attempts are counted; a mass rename asks first; reports read only what they need; specializations, IT skills and certifications come from the Settings lists; "Sending…" until Outlook confirms; the monthly stale-records line counts only what you may read; another app on the same server is served by HyPlug's Caddy ([deploy guide](playbooks/deploy-to-a-server.md#another-app-on-the-same-server)) | Review findings |
| ✅ 1.46.0 | Single sign-on with Microsoft (see 1.46.0); Google dropped: the agency uses Microsoft | |
| ⬜ | Cloud readiness: files in object storage, sign-in limits in PostgreSQL, key rotation, metrics and alerts (Phase 7) | Needed to host many agencies |
| ✅ 1.63.1 | **Accessibility and visual checks in the browser tests**: every page, record page and part of Settings scanned (WCAG 2.1 A and AA) at desktop and phone width, and no page scrolls sideways on a phone; what they found is fixed (the chosen Settings link and record tab were too faint, column-width handles told screen readers no width, a job's empty pipeline column was not a list, two wide tables could not be scrolled from the keyboard, the Companies and Contacts filters ran off a phone's screen) | Screens are checked by hand |
| ✅ 1.82.0 | **The mail dock's folders as a rail of icons**: Outlook's own folders by their icon, one's own by its first letters, named on hover, unread counts in a small badge; the dock's actions at the rail's foot, so no row above the mail | A folder dropdown and a row of buttons took the dock's space |
| ✅ 1.81.2 | **JobAdder extraction tool brought into main**: the separate Windows tool (`tools/jobadder-migrator`) now does full extraction, not only counts: records, native files and CVs, notes and attachments, a 20-candidate pilot (`Pilot.bat`), provider export intake and coverage reports for all 30 areas and 240 JobAdder routes, saved encrypted on the PC. Its workspace passphrase needs 8 characters instead of 16. The HyPlug app itself is unchanged, and nothing imports into HyPlug yet | Only counting what JobAdder holds |
| ✅ 1.81.1 | **A formatted CV keeps every project, and its page is easier to type on**: projects listed under a project label (each with its own paragraph) are drawn in full instead of the label alone, and the page editor shows and keeps them; a school finished on one date keeps it; a Reason for Leaving line is offered under every job title; a click anywhere on a line places the cursor | The owner's formatted CV missed its project paragraphs, and the page editor would not take a reason for leaving or a click beside the words |
| ✅ 1.81.0 | **A WhatsApp call recorded with a shortcut**: with the LinkedIn companion 1.9.0 (loaded by hand once), Ctrl+Shift+8 on the WhatsApp Web tab records the call at once, with no share window (the candidate still heard); Ctrl+Shift+9, even with the WhatsApp app in front, opens Chrome's share window for the screen's sound (one click on Share, as Chrome always asks). The same key ends the call; the companion's icon says REC, or ! with the reason; the keys are shown beside Record call | Record call, then picking the tab or screen in the share window, every call |
| ✅ 1.80.0 | **A candidate from a LinkedIn link**: paste a profile's link in the import box and **Get PDF**: the LinkedIn companion (1.8.0, loaded by hand once: it needs the browser's downloads permission) opens the profile in a background tab with the recruiter's own LinkedIn sign-in, clicks LinkedIn's *More → Save to PDF*, takes the PDF (only from LinkedIn, only a PDF), keeps it off the Downloads folder and adds it to the files to import as a LinkedIn PDF. Someone already in HyPlug with that profile, however its address is written, is shown first, with Import anyway | Saving each profile's PDF by hand, then dropping it in |
| ✅ 1.79.1 | **Review of 1.79.0 (whisper.cpp), every finding fixed**: a recording reaches whisper.cpp in memory, never on disk (one left behind if the worker was stopped mid-read); its speech finder keeps faster-whisper's margins (no word's edge cut at a short pause); it gets none of the worker's keys or passwords and its words are read as UTF-8; its lease is renewed every 15 seconds, not every 2; a whisper.cpp slower than speech no longer ends the speech check before the other settings are tried; the server builds it with half its CPUs (at most 4), so the app goes on serving during an update, and builds it again when a part is missing or the script changed; CI installs OpenBLAS the resilient way; the server guide gives the image's new size | Review findings |
| ✅ 1.79.0 | **The mic at full speed on AMD servers: whisper.cpp**: the same Whisper model is also read by whisper.cpp, built into the AI worker's image (a pinned release, OpenBLAS); the speech check tries it first on non-Intel processors (after Intel MKL on Intel) with its best processor code and with AVX2 at most, and keeps the fastest that reads the known clip right. One recording at a time with every CPU, silences skipped, nothing kept in memory between readings; if it goes wrong, the check is made again without it. `python -m hiringplug_ai.dictation.cpp` in the AI worker says how fast it reads on the server | On the owner's AMD server the model read at a quarter of the speed of speech (Intel MKL runs its slow code on AMD) and every faster setting wrote "!!!!" |
| ✅ 1.78.1 | **Review of 1.76.0 to 1.78.0, every finding fixed**: the Word editor's blind check reads every place the editor writes (deleted text, fields, pictures' descriptions, the LinkedIn profile); a late word about an earlier edit never changes or loses the current one, a new edit waits while one is being saved, and an edit HyPlug could not save is kept by HyPlug and opens next time; the person who changed the CV is the one recorded; the editor's calls expire; kept edits and CV Studio's copies go with the candidate when deleted for good, move with a merged duplicate, and an edit of a CV with the salary is for those who may see salaries (in the database too); the editor's address serves only its editing pages, it runs on its own network with no way out, and Caddy restarts when its settings change; the page editor keeps lines as typed, closes while saving and never types on stale content; the mic keeps a piece while it is read (never read twice), reads in full arithmetic one at a time, waits for the speech check, and an unfinished check is tried again instead of turning dictation off; a document records who added it | Review findings |
| ✅ 1.78.0 | **Formatted CVs edited as Word files, in HyPlug**: with the optional Word-like editor on the server (ONLYOFFICE Docs, its own container, off unless turned on), ✎ opens a formatted or blind CV's Word file in the browser; closing it saves it in the CV's place, the old one to the Bin. A blind CV that would show the candidate is not saved and the edit is kept to fix; everything between HyPlug and the editor is signed, its admin, internal and AI pages are not reachable from outside, and it has no plugins | Formatted CVs could only be edited on their page, CV Studio's ones only, and not as Word files |
| ✅ 1.77.0 | **A memory limit for each container**: every HyPlug container may use at most a set amount of memory (the AI worker 12 GB, its measured peak 6.8 GB; the database 4 GB, the app and workers 2 GB, the web app 256 MB...), several times what it uses at work; one that goes over is restarted on its own instead of starving the rest of the server. Each limit is a `HP_MEM_*` setting in deploy/.env (0 removes it); the server guide says how to see use against limit | One runaway container could take the server's memory from the database, the app and the other sites on it |
| ✅ 1.76.2 | **Several people speak at once; the speech check finds the right maths sooner**: two (`HP_AI_DICTATION_READERS`) recordings read at the same time, each with all the CPUs; on a non-Intel processor the check tries oneDNN capped at AVX2 first (on the AMD server, MKL read right only at a quarter of the speed of speech, and oneDNN at full AVX-512 gave "!!!!"), and drops a setting at its first wrong reading | The check took minutes on the AMD server while the mic waited, and one recording was read at a time |
| ✅ 1.76.1 | **The mic writes again on the server, seconds after you stop**: the speech model's arithmetic is checked on the server's processor before it is loaded (settings tried until a known clip reads right), the model is loaded as the AI worker starts and kept on a server, and a piece nobody waits for any more is passed over instead of read | On the owner's AMD server every piece came back as "!!!!" after 2.5–5 minutes, and pieces queued behind them until their links expired |
| ✅ 1.76.0 | **Edit a formatted or blind CV on its page**: ✎ opens the CV as its page and you type on it (bold, indent, add or remove a job or school); Save lays it out again with CV Studio's renderer and template, in place of the old one (to the Bin); a blind CV is checked for the candidate before it is saved, and a refusal keeps what was typed | A formatted CV could only be changed by formatting it again or editing the Word file outside HyPlug |
| ✅ 1.75.1 | **Recorded calls keep coming in**: a pause with nothing said no longer counts as a part that *could not be written*; one piece slow to be read no longer holds back the words after it (they come in 20 seconds later, and the slow piece's words when it comes); a moment's trouble is tried again before a piece counts as not written; a reading the worker stopped on is taken up again within two minutes, not ten; how fast the server reads is in its log | A 10-minute call wrote nothing into the call notes, and several parts "could not be written" |
| ✅ 1.75.0 | **What is behind a number**: a number in Your activity opens the list behind it, right under the cards: calls (who was called, when, the kind, who), CVs sent, interviews, placements and stage moves, each with the candidate and job | The numbers could not be checked or followed up from the dashboard |
| ✅ 1.74.0 | **A second phone and email**: an alternate phone and an alternate email on the profile, the card, list columns and Excel import and export; search, the home search and possible duplicates use them; WhatsApp offers both numbers; a merge keeps the duplicate's other ones; blind CVs, AI and the privacy export cover them | Some candidates have two numbers or two emails, and only one could be kept |
| ✅ 1.73.0 | **Import's source as logos**: a compact row of source logos, each named in a tooltip on hover; one click picks it | The source was a dropdown: two clicks and a scroll for every import |
| ✅ 1.72.0 | **Screening call as buttons, and new candidates' work status**: work status (saved with the call) and notice period as buttons, nationality found by typing with starred countries on top, Source no longer asked on the call; owners and admins choose the work status new uploads start with (Settings › General), existing candidates keep theirs | Notice period and nationality were long dropdowns; the work status had to be set on the card after the call; every upload started as Unknown |
| ✅ 1.71.0 | **Words while you speak**: the mic and Record call send speech to the company's own server in short pieces cut at pauses, so the words come in about 10–20 seconds behind you; a recorded call is sorted into the boxes as it goes. A speech answer of "!!!!" is read again in full precision, or reported, never written into the box; long words no longer spill out of the Full call box | Words came only after the speaker stopped (a 3-minute call: minutes of waiting), and one server wrote lines of "!!!!" |
| ✅ 1.70.0 | **Say who you want, get the search**: in Advanced search and AI search, type or say who you want; the AI writes the boolean and the filters from the company's own lists, for you to check (Undo); amounts never reach the AI (HyPlug reads a salary cap). Also: a call being recorded, read or sorted keeps going when you switch to another mini tab (red tab, then green when done), and its bar says which step it waits on | Writing a boolean and setting a dozen filters by hand for every search |
| ✅ 1.69.0 | **Search invites on the calendar**: a search box finds past and upcoming invites by title, people, place or notes, shown as cards (option A); a card opens the invite, its icon shows the day | Past invites could only be found by paging back month by month |
| ✅ 1.68.0 | **Speak a note or record a call on any record**: the mic in *Add a note* on candidates, contacts, companies and jobs, written as short notes by the AI (Undo); kind Call records both sides and writes the call as short notes; every number hidden from the AI | Notes on contacts, companies and jobs were typed; calls with clients went unrecorded |
| ✅ 1.67.0 | **Speak an email**: a mic in every email window (candidate, contact, client, one to many, Outlook's New mail, Reply and Forward); the AI writes what was said as the email (or the passage) meant, names and every number kept from it; Undo puts back the words as said | Dictated emails came in as spoken, uncorrected; Outlook and the client, one-to-many windows had no mic |
| ✅ 1.66.0 | **Record the call, both sides**: the call's sound (a shared tab, or the screen's on Windows) and the mic, written into the call box a minute at a time; End and sort turns the call into short notes per section; the whole call kept as a sensitive note unless unticked; amounts said in words hidden from the AI too | Only the recruiter's own words could be dictated; the candidate's or client's answers were typed after the call |
| ✅ 1.65.0 | **Dictation**: speak a screening or reference call in any order and the AI sorts it into the call's boxes (RFL, LF, salaries, notice period), with every number hidden from the AI; a mic in the email window. Read by a Whisper model on the company's own server (no audio leaves it) | Notes were typed during or after every call |
| ✅ 1.64.0 | **Possible candidates, layout B**: an AI scope check of a job's 30, 100, 300 or 1,000 closest possible candidates (the work, not the title), tabs by its verdict with score and reasons, **Not for this job** with why and undo, and a tag on those this job's client turned down before | Odd titles hid the right people; the same unsuitable people came back on every visit; a client's past rejection was found only by opening each profile |

## The plan

### Phase 1: the daily recruiting loop 🔜

The core of any ATS: clients, their jobs, and candidates moving through each
job. Today the app has candidates but nothing to place them into.

| Step | Delivers | Notes |
|---|---|---|
| ✅ **1.1 Companies** | Client companies (agency) or departments (in-house): list, search, add, edit; website, industry, size, address, owner recruiter | Auto-fill from a website comes in Phase 5. |
| ✅ **1.2 Contacts** | People at companies (hiring managers, HR): name, title, email, phones, LinkedIn; built-in email check (format, the domain's mail servers, disposable and role addresses like `hr@`) | Mailbox-level checks later; many networks block them. |
| ✅ **1.3 Jobs** | Job orders / requisitions: title, company, contact, location, work type, headcount, salary range (sensitive, like candidate salary), status (open, on hold, filled, closed), owner, description | |
| ✅ **1.4 Pipeline** | Add candidates to a job; stages (applied, screened, submitted, interview, offer, placed, plus rejected / withdrawn with a reason); a drag-and-drop board per job; a candidate's jobs on their page | Stages configurable per company; moves checked in one place and tested move by move. |
| ✅ **1.5 Notes and timeline** | Screening, CV and interview notes on a candidate, job or application, with templates (screening questions); one timeline per record of notes and changes | Notes that mention salary follow the salary permission. |
| ✅ **1.6 Dashboard** | My open jobs, candidates per stage, applications stuck too long, activity this week | |
| ✅ **1.7 Sign-in and team** | Sign in with email and password (Argon2id, limited attempts, several companies per email); invitations and password resets by emailed link; a Team page to invite, change roles and deactivate (nobody locks themselves out; an owner always remains); changing a password ends other sessions | Google / Microsoft single sign-on can be added later (Phase 7). |

### Phase 2: getting candidates in faster ✅

| Step | Delivers |
|---|---|
| ✅ 2.1 **CV parsing** | Upload a CV and get the profile filled in (name, contacts, nationality, notice period, current job, skills, work history, education), each value showing where in the CV it came from; you review and accept. Tuned on 25 real CVs, including two-column and old .doc files. Work history and education are saved on the profile. Next: the AI reader. |
| ✅ 2.2 **Duplicates** | The same email is refused; the same phone or a very similar name is flagged on the candidate's page; merge two candidates with their CVs, jobs, notes and salary |
| ✅ 2.3 **Import** | Bring in existing candidates, companies and contacts from Excel/CSV, with a preview and a report of rows that need fixing |
| ✅ 2.4 **Tags, skills and lists** | Tags and skills on candidates, suggestions from values already used (also for industry and specialization), and list filters. Saved searches come with reports (6.3). |
| ✅ 2.5 **CV versions side by side** | Original, JobStreet, LinkedIn and formatted CVs of one candidate compared side by side, with the differences in their details (changed dates, missing jobs) listed |

### Phase 3: job ads and applicants 🔜

| Step | Delivers |
|---|---|
| ✅ 3.1 **Job ads** | The advertised text for a job (separate from the internal job order), with publish status, a preview, and ads taken down when the job is filled or closed |
| ✅ 3.2 **Careers page and apply form** | A public page per company listing open ads; applying creates the candidate (or finds them by email), attaches the CV (read and parsed) and puts them in the job's pipeline, with consent, a robot trap and a per-address limit. Choosing your own page address comes with the admin screen (1.7). |
| 🔜 3.3 **Job boards** | ✅ Done without partner accounts: links per board for each ad (applicants are counted by board), real careers page addresses, Google for Jobs data on every ad, and an XML job feed for boards and aggregators that read one. Next, with your partner accounts: posting directly through the boards' partner programmes (SEEK/JobStreet, LinkedIn, Indeed). |

### Phase 4: interviews and email ✅

| Step | Delivers |
|---|---|
| ✅ 4.1 **Interviews** | Schedule interviews for an application (interviewers, time, place or link, clash check), calendar files, a feedback form per interviewer (hidden from colleagues until they give theirs), and the dashboard's upcoming interviews and feedback to give. Reminders come with calendar sync (4.3). |
| ✅ 4.2 **Email** | Send email from a candidate's page or an interview with templates (interview invitation, submit to client, application received, unsuccessful) filled from the candidate, job, interview and sender; sent in the background through the company's mail server, with replies to the sender; every email listed on the candidate's page with its state. Needs your mail server's SMTP settings for real sending. |
| ✅ 4.3 **Reminders, calendar and inbox sync** | ✅ Interviewers emailed a reminder the day before (moved interviews at their new time, cancelled ones not at all). ✅ Outlook: interviews in each person's Outlook calendar and changes made there come back; the Outlook mailbox (replies, folders, drafts, attachments) inside HyPlug. Google calendar and Gmail replies dropped: the agency uses Microsoft |

### Phase 5: AI and formatted CVs ✅

| Step | Delivers |
|---|---|
| ✅ 5.1 **Formatted CVs** | The profile filled into a Word template (built-in standard, or your own uploaded one with placeholders); contact details hidden unless asked, salary only when asked by those who may see it, a summary, for a particular job; saved as the formatted CV, with a PDF. Or CV Studio's way: one of the candidate's own CVs read by the AI and laid out by CV Studio's own rules and renderer (spelling correction, blind, alignment), with its fidelity warning |
| ✅ 5.2 **Blind CVs** | A reference instead of the name; no contact details, nationality or work authorization; names, emails, phones and links scrubbed from text; the finished file checked for leaks before it is saved |
| ✅ 5.3 **AI sidebar** | On candidate and job pages: summary, gaps and red flags, "how well does this candidate fit this job?", free questions; it sees only what the user may see, never names, contact details or salary; any OpenAI-compatible provider (DeepSeek), off until set up; a monthly token allowance per company |
| ✅ 5.4 **CV vs job match** | A fit score per application with reasons quoted from the job (description and ad) and the CV, every quote checked and the score worked out from what passes; requirements about who a person is never scored; on the board (best fit first) and the candidate's page; scored automatically on joining a job and on a new CV, outdated scores flagged when the job changes, possible candidates for each job from a search of CVs (works without the AI); off until the AI provider is set up, sharing the monthly allowance. Possible candidates by meaning ✅ 1.40.0. |
| ✅ 5.5 **Company auto-fill** | Name, phone, address, country, size, registration number and description read from the company's website (schema.org data, its contact page; robots.txt respected), as suggestions with their source you accept or dismiss |

### Phase 6: agency business and reports ✅

| Step | Delivers |
|---|---|
| ✅ 6.1 **Placements and fees** (agency) | Placement per application (moves it to placed) with start date, guarantee period and fall-throughs, recruiter credited, invoice and payment; agreed salary and fee (a percentage of the yearly salary or fixed) visible only to those allowed; a Placements page with fee totals and guarantees ending soon |
| ✅ 6.2 **Offers** | Offer terms (protected salary, start, answer-by date, other terms) on an application; approval by someone other than who asked (approvers may send straight away); sent, accepted, declined or withdrawn; offers to approve on the dashboard; a replacement owed after a fall-through |
| ✅ 6.3 **Reports** | Pipeline conversion by furthest stage reached, sources (applications, interviews, placements), placements and fees per recruiter, time to fill and to place, for any period |
| ✅ 6.4 **Job ads puller** | Leads from companies' public job boards (Greenhouse, Lever, Ashby, SmartRecruiters) and careers pages with job markup (robots.txt respected), checked daily, openings closed when no longer listed; ads saved by hand; statuses and links to companies |
| ✅ 6.5 **Integrations** | API keys acting as a role (hashed, shown once, revocable); signed webhooks for chosen events, queued with the change, retried, never to private networks; an Integrations page |

### Phase 7: cloud and selling it ⬜

Cloud hosting (file storage, managed database, backups with restore drills),
single sign-on, alerts and tracing, company sign-up and billing for SaaS.
✅ Done early: each company's own role permissions and "own / team / all"
candidate scope (Roles and access).
✅ One agency on its own server: HTTPS with automatic certificates, production
checks, backups copied off the server with a restore drill (`hp fetch`), email
alerts and an uptime check ([the guide](playbooks/deploy-to-a-server.md)).

## Older milestone names

Other documents still use the first plan's milestone names. They map to the
phases above like this: **M2** (candidate depth) → Phase 2, plus notes (1.5)
and team / custom roles (1.7, 7); **M3** (clients and pipeline) → Phase 1;
**M4** (AI and formatting) → Phase 5; **M5** (communication) → Phases 3, 4 and
6.1–6.2; **M6** (reach) → 3.3 and 6.3–6.5; **M7** (cloud) → Phase 7 and
sign-in (1.7).

## Waiting on you

- **Your stages.** The pipeline stages you use today and the rejection reasons
  (step 1.4).
- **Your existing data**, if any, as Excel/CSV exports (step 2.3).
- **Your branded CV template** in Word (step 5.1): download the standard one
  from the CV templates page, restyle it, and upload it (the built-in one works
  meanwhile).
- **Your AI provider's key**, if not set yet: Settings › AI provider (the AI features stay off without one).
- **Job board partner accounts** (SEEK/JobStreet, LinkedIn, Indeed) to post ads directly (step 3.3); until then, ads are posted with their tracked links or picked up from the feed.
