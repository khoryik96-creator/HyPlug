# Features: your list, mapped to the design

**Candidate workspace.** The FIFA card keeps its status colours and work-rights
stripe, with an availability dropdown, expandable plain skills and a slim inline
notice/salary ribbon. Its contact plate, on the right, has nationality and
where they live, then email, phone and LinkedIn, with an alternate email and
an alternate phone under them when the candidate has a second one: clicking an
email or number copies it ("Copied"). WhatsApp offers both numbers. The source is under Details. Work rights are edited in the existing Work authorization
field under Details. Details opens first, followed by CV & files, Jobs, Activity,
Salary and Email; document, pipeline and email tabs follow their permissions.
Tabs load on first visit and keep forms and drafts mounted until the candidate
changes. Search highlight links open CV & files directly. **CV beside** (on the
tab row) splits the page: the details on the left and the newest CV on the right, in view while the
details scroll; remembered in the browser, off on the CV & files tab and on
narrow screens.

CV & files has one document library and one viewer: selecting a file changes its
preview and action toolbar together. Upload, compare, formatting, formatting
history, extracted-detail review, text/original view, reread and
permission-gated formatted-file deletion remain available. Referees' files
kept with reference checks are listed under **References** (1.158.0), only
for roles that read sensitive notes, and are never read, compared or
formatted as CVs. A PDF has no
Download button beside it (the viewer has its own); other files download from
the ⋯ menu. Compare side by
side shows two CVs next to each other in the tab itself (each with its own
picker; what their details disagree on folded underneath). One details
button: **Read details** reads a CV never read (or one that failed), turning
orange with a timer while it reads and a bar filling under it, as Format a CV
does, then green; the review opens by itself when it was asked for. **Review
details** opens the review **beside the CV** (in place of the list of files),
the CV staying in view while the review scrolls; **Read this CV again** is at
the review's foot, and reads the file's text afresh too (with the reader as it
is now: a table of jobs read row by row, a name in a Word file's header), the
old text kept should the file not read. A CV read by an older reader is read
again by itself when its review is opened (1.40.3); one the AI helped read
is not older for that (1.183.0: before, a CV read with the AI was read again
each time its review was first opened). When the details cannot be read, the bar says so with
where the reader broke (its error type and line, never CV text), until
dismissed; asking again clears it. A reading that fails for good (1.47.0:
the reader gave up, the file is gone) says so within seconds of the worker
giving up, instead of reading forever; a CV read before keeps its details,
with a warning that reading again failed; a CV whose text could not be read
offers **Read the CV again** (from the file, with a fresh link). The page
stops checking after 10 minutes of reading and offers reading again; asking
while a reading is under way never queues a second one. A formatted CV (our own output) has no
review: it is read for comparing, again from its ⋯ menu. Jobs uses the
existing stage badge and separate Move to menu, including reason/cancel/reopen,
interviews, offers, placements and stage history. Profile/history editing,
duplicate merging, privacy tools, call history and salary notes remain in their
respective tabs. The assistant remains available below the workspace and can
still be docked. Email composers reveal candidate/CV controls and extra
formatting on demand; CC/BCC, field insertion, attachments, templates, booking,
preview and validation keep their existing behavior.

A candidate can keep three formatted CVs and four non-formatted CVs. When a
category is full, upload or formatting asks which existing CV to replace.
A profile keeps at most 8 files in all: CVs, formatted CVs and reference
files together (1.161.0). CV and files says how many it has ("5 of 8
files"); once it has 8, Upload is greyed out with the reason, and any other
way of adding one (a reference check from a file, CV Studio, an import, a
merge, a restore from the Bin) is refused until one is deleted. Reference
files hidden from someone still count for them. Each file is at most 10 MB
(`HP_MAX_UPLOAD_BYTES`).
The old CV goes to Settings → Bin only once the new CV is saved. An admin can
move any CV to the Bin from its file menu and restore a binned CV when there
is room in the same category. Word and PDF copies of a formatted CV count as
one file. Files still in the Bin are permanently removed after 30 days.


Context from your answers: **agency and in-house**, **your own team and other
companies (SaaS)**, **local first, cloud later**, and every version 1
must-have (OCR/CV parsing, careers page, email, job boards, AI matching, data
import).

Status: ✅ built in milestone 1 · 🧩 designed, scheduled (see [roadmap](roadmap.md)).

| # | Feature | Module(s) | Status |
|---|---|---|---|
| 1 | Contacts with built-in email verifier | `companies`, `contacts` | ✅ |
| 1.5 | Job ads puller | `leads` | ✅ job board feeds, careers pages, saved ads, one list with follow-ups |
| 2 | Companies | `companies` | ✅ records, auto-fill from the website |
| 3 | Candidate profile fields | `candidates` | ✅ |
| 3 | JobStreet / LinkedIn / original / formatted CVs | `documents`, `cvformats` | ✅ upload, text, formatted CVs in your Word template, PDF |
| 3.5 | AI interpretation sidebar (DeepSeek) | `assistant` + AI worker | ✅ off until an AI provider is set up |
| 4 | Pipeline dashboard | `pipeline`, `reports` | ✅ board, dashboard and reports |
| 5 | Jobs and applicants ✅; interview scheduling, CV vs job match | `jobs`, `pipeline`, `interviews`, `matching` | ✅ jobs, pipeline, interviews; matching (off until an AI provider is set up) |
| 5 | Email with templates | `emails` | ✅ sending; inbox sync 🧩 4.3 |
| 5 | Notes: screening, call and interview notes | `notes` | ✅ |
| 6 | API documentation for integration | contract → `/docs` | ✅ |
| 7 | User access: view / modify / write, sensitive (salary) | `identity` + platform | ✅ roles, each company's own permissions and candidate scope per role, teams, owners |

**Top bar.** The Dashboard shows as a house icon (1.199.2), named on hover
and in the phone menu; the other pages show their names.

**Version.** The top bar shows HyPlug's version beside its name (the
`VERSION` file, raised with every update), so anyone can tell which update
their copy runs. **A new version while a tab is open** (1.106.0): the build
publishes `/version.json` beside the app (never cached), and an open tab asks
it when it opens, every 5 minutes while in view and on coming back to the tab
(at most once a minute). When the server has another version, a notice at the
top says "HyPlug 1.106.1 is ready: reload to use it. Save what you are working
on first." with **Reload** and **Later** (Later puts off that version in this
tab only); it never reloads by itself, and a call being recorded asks before
the page goes. A page the tab had not opened yet comes from the new version,
whose code files have other names: instead of "This page could not be shown"
it says "HyPlug 1.106.1 is ready: reload to open this page", or, when the
server still has this version (the connection dropped), "This page could not
be loaded" with Reload. The app's page itself is asked for again on every
visit (a quick "unchanged" when it is), so Reload always brings the new
version, and a code file an update removed is not found rather than answered
with the app's page. **What's new** (1.190.0): after an update, a small panel
above the page (under the top bar, covering nothing) lists what changed since
the person last looked, newest first, each with its version number and one or
two plain lines (what changed, then what to check); up to three, with "And N
more updates since you last looked, in See all" beyond. **Got it** closes it
until the next update; **See all**, and **What's new** beside the version
number in the top bar, open the whole list in a window ("New to you" on those
not seen yet), which counts as seen too. What was seen is kept for each person
on the server (`whatsNewSeen` in `/v1/me/preferences`), so closing it on one
computer closes it on the others, and a tab still on an older version never
brings it back. Someone who never saw one (new, or before 1.190.0) gets the
running version's entry only. Nothing shows while their preferences load or
cannot be read, and nothing ever has to be closed to carry on working. The
list is `docs/whats-new.md`, read when the app is built (a form written
wrong stops the build, naming the line); every VERSION gets an entry (a web
test fails without it, AGENTS.md rule 14). **Ad blockers.** No class or id in the app looks like an
advert (`ad-…`, `adv-…`, `sponsor…`): blockers hide those on every site, and
once hid a job ad's text (`blockerSafeClasses.test.ts`).

## 3. Candidates

Profile fields (all in the contract, `contracts/modules/candidates.yaml`):

| Field | Notes |
|---|---|
| First and last name | Spaces tidied; full name derived |
| Email | Lower-cased; **one candidate per email** in a company: adding someone with an email another candidate has is refused, naming that candidate and who owns them with a link (unless you may not see them). The same LinkedIn profile, or the same phone with a name that agrees, is refused the same way (1.192.0, one duplicate check below) |
| Status | Whether they are open to a move: **looking out**, **passive**, **not looking** or **placed** (or not set). It colours the candidate's page (light yellow, light green, pink, light purple) |
| LinkedIn profile | Their LinkedIn link, tidied to `https://www.linkedin.com/in/...` (`lnkd.in` short links kept); shown as a link on the profile. Read from a CV like Kano and CV Studio do: a `linkedin.com/in/...` (or `/pub/`, `lnkd.in`) address in the text, or one **hidden behind a link** in the file (a "LinkedIn" icon or word linking to the profile, in a PDF or Word CV) |
| Phone | Any common format in; stored internationally (`012-345 6789` → `+60123456789`, default country configurable; a "+" written before a 0, as in `(+016)4282034`, is a local number: `+60164282034`, 1.160.3) |
| Nationality | ISO country code (`MY`, `SG`, `SA`, ...). Read from a CV's own Nationality or Citizenship field, for every country (`Saudi`, `Emirati`, `South African`), also in a table or under its label; never a husband's, wife's or parent's |
| Country of residence | ISO country code; not known is shown as **NA**. Read from a CV: "Country of residence: ..." (any country), else the country in their address (any country it ends in), else Malaysian place names near the top (Kuala Lumpur, Selangor, KL, ...), else their phone's country code, any country's (`+65` → SG, `+966` → SA, `012-...` → MY), else a "Country: ..." among their own details (never a job's, a project's or a certificate's). Unlike Kano's check, an employer's "Sdn Bhd" or an address further down the CV says nothing about where they live |
| Work authorization | `local`; `expat_eligible` with basis `rp_t` (Residence Pass-Talent), `permanent_resident`, `spouse_visa` or `other`; `requires_visa`. The basis is required exactly when the status is `expat_eligible` (checked in Go and again by the database). |
| Notice period | Value and unit (days, weeks, months); 0 means immediate |
| Industry, specialization | Shared industries/subindustries catalogue in Settings, applied to both candidates and companies. Select multiple current/historical categories in the candidate's Details (or when adding them by hand). Go suggests the employer’s business using saved company selections and explicit employer-name rules; for ambiguous employers nothing is suggested and they are chosen manually. Specialization stays a separate job-function field. See [industries.md](industries.md). |
| Skills, tags | Short labels (up to 100 skills and 50 tags, 60 characters each); spaces tidied and the same label in another case kept once. IT skills are picked from the company's IT skills list (Settings › Dropdowns); tags are typed, or picked from those already in use. The candidate list filters by one skill and one tag (ignoring case) and shows tags next to names. |
| Specialization, certifications | Picked from the company's Specialization and Professional certifications lists (Settings › Dropdowns: add, rename, reorder, hide or remove any item; owners and admins only; a word renamed is renamed on every candidate of the company who has it, ignoring case, whoever owns them and binned ones too, each with a `candidate.word_renamed` entry in their history (not a webhook event, so a rename sends no webhook per candidate), and in everyone's ★ favourites; the save first asks "Rename “Golang” to “Go” on 1,240 candidates?", or changes the word in the list only (the new word added, the old one removed, candidates keep theirs); the list's `settings.list_changed` entry records how many candidates and favourites each rename changed, counted over the whole company even when the admin's role sees only their own candidates; a word removed or hidden stays on the candidates who have it, who still save and are still found by it). The dropdowns themselves only offer the list, and the server refuses a word that is not in it (ignoring case) unless the candidate already has it; a CV's skills are offered only when in the IT skills list. Two saves of one list at once wait for each other, and a page opened before a colleague's change (any change: a word added, renamed, hidden or reordered) is refused and offers to reload the list. Up to 50 certifications of 100 characters, shown under Details. Advanced search narrows by specialization (any chosen) and certifications (every one chosen). |
| Editing in Details | Specialization, industries, IT skills, certifications, tags and source are changed right in a candidate's Details, not in **Edit profile** (since 1.261.6 it has only their name, contact details, nationality, residence, work authorization, notice period, current title, company and location): a small dropdown beside each (type to find any item), × on a chip to remove, saved at once with a short "Saved". Tags: **+ Add** opens a box to type one (Enter or a comma adds it, and the box stays for the next) or pick one used before; Escape closes it. Industries: pressing another one's name makes it the current one, and their employer's industry, when HyPlug knows it and it is not theirs yet, is a dashed chip ("+ Banking", the full name as its tip) that adds it as the current one. Quick changes one after another build on each other; a change by someone else meanwhile comes back as a conflict. |
| Favourites in dropdowns | Each person stars their own favourite specializations, industries, IT skills, certifications and countries (☆ in a dropdown, or **Settings › My dropdowns**). Favourites come first in that person's dropdowns only; the rest stay below and typing finds any item, so nothing is hidden or removed. Countries keep the order chosen (until some are chosen, the agency's usual countries come first; every country can be picked). Favourites carry a version: a star saved from older favourites (another tab, or from before a word was renamed in Settings) is refused instead of undoing that change. |
| Current title and company, location, source | Source: the company's list (Settings), JobStreet, LinkedIn, referral, careers page, direct, other and the company's own: a dropdown in the candidate's Details, **icons side by side** (the company's own shown by initials) when adding someone by hand or importing CVs |
| **Current salary**, **expected salary** | Amount, currency (`MYR`, `SGD`, ...) and period (hour/day/month/year) per figure; expected can be a range. One in another currency also shows about how much it is in ringgit ("≈ RM 15,928", Bank Negara Malaysia's rate of the day on hover). **Sensitive:** see [access control](access-control.md). |

**The candidate's page** opens with a banner coloured by their status (the
colour shading to white, like the company and contact cards): their
name and status, job title and company, and in the top-right corner their
nationality, where they live and the source; the status buttons; their skills;
then notice period, current and expected salary (with "+26% on current" when
the two compare; "Restricted" for roles without salary access); and the work
authorization buttons. A column down the banner's right edge is coloured by
work authorization and says which: **Local** (green), **PR** (purple),
**Spousal / RP-T** (blue: it asks which pass), **Needs pass** (red), **Not
known** (grey). A click saves at once, with the lost-update protection below.
Next to the status it says since when ("since 27 Oct 2026 · 12 days"), set
each time the status changes. **Where they are now** (1.186.0) is a thin line
under the name: the jobs they are on now (not placed, rejected or withdrawn,
and on a job not filled or closed: each application says its job's status),
furthest along first, each as a chip with the job and client, the stage, the
days in that stage (amber after 7, red after 14, as on the job board) and the
next interview booked; two at most, then "+N more", which opens the **Jobs**
tab. A chip opens that job's pipeline. Then "Last contact: Update call 3 days
ago, by Aisyah": the latest call, meeting, WhatsApp, note or email sent to one
of their own addresses and not returned from it (never what a note says, never
a salary; a reference check and a recorded call's transcript do not count; an
email just written shows once it is sent). Each part shows only what
the viewer's role reads already (pipeline:read, interviews:read, notes:read,
emails:read), from the same reads as the tabs; with no live job and no contact
the line is not there. Phone numbers are unchanged (click to copy).
**Notes and activity** come right under the banner. **The candidate list** marks each name with a bar in its work
authorization colour (Local, PR, Spousal / RP-T, Needs pass, Not known; a
legend sits above the table) and, by default, shows role, status with since
when, notice period, current and expected salary ("Restricted" for roles
without salary access, enforced by the database), work authorization (the
pass for an expat: RP-T, Spouse visa) and email. "Columns" lets each person
choose and order their own from these and nationality, residence, location,
source, industry, tags, phone, alternate email, alternate phone and last
updated; the choice is saved for them
(`/v1/me/preferences`, readable only by them) and "Back to the default"
undoes it.

**The list tops** (Candidates, Companies, Contacts): no page title, one
search bar holding its filters (Candidates: a funnel for **Filters** and
**✦ AI**; Companies: type and category; Contacts: role and status; all three:
**Owner**), the folder tabs with the view tools at their
end (Candidates: columns, Table or CVs), a count line, and once
rows are chosen a dark bar: Email each separately, Add to folder, Select
all, Clear. On Candidates, **Add N to a job ▾** (1.188.0, for those who may
add candidates to jobs) lists the newest open jobs, with a box to find
another; one click puts the chosen on that job's pipeline at its first stage
(`POST /v1/jobs/{jobId}/applications/batch`, as if added one by one: the same
records, scores and automations), skips anyone on it already and says so
("Added 3 · 1 was already on it", with a link to the job).
Rows are chosen as in a file list: click (or Ctrl/⌘+click) one, Shift+click
for every row from the last one clicked, Ctrl/⌘+A for all shown, Esc for
none, ↑/↓ to move between rows (Shift+↑/↓ chooses while moving), Space to
choose the row you are on.
**Owner** (1.157.0) on each of the three lists shows only the records owned by
the people ticked: Anyone (the default), Me, one or more teammates, No owner
and Former teammates (deactivated users, who keep what they owned:
`GET /v1/users?former=true`), in any mix, up to 50 at once. The pill says whose
("Owner: Me, Aina", "3 people", "2 people + no owner"); your own id in a shared
link is Me. It is kept in the address
(`#/contacts?owner=me,usr_…`), so a reload or a shared link keeps it, and it
works with the search, every other filter, the folders and paging; the count,
and the export (an Owner column on contacts and companies) follow it. The API takes `owner` repeated (`?owner=me&owner=none`)
on the three lists and their exports, and `owners` in a candidate search; the
older single `owner=me` keeps working. Contacts and companies have an owner
since 1.157.0: whoever added them (from the page, an import, the LinkedIn
companion, Outlook or Find HR; API keys add them with no owner), those added
before set to who added them (also when that person has since left), shown in an Owner column on both lists and on
the record's page, where anyone who may edit it changes it or sets Nobody
(`PUT /v1/contacts/{id}/owner`, `PUT /v1/companies/{id}/owner`; an active
teammate only, recorded in its history as `contact.owner_changed` or
`company.owner_changed` with the ids from and to). Merging keeps the owner of
the record kept, or takes the other's if it had none. The owner changes no
one's access: everyone who sees contacts and companies sees them all.
CVs dropped anywhere on the Candidates page are imported; clicking "Drop
CVs anywhere to upload" picks files instead (keyboards, touch screens).
While an import is open, more CVs dropped anywhere on the page join it (the same file
twice is added once). Typing boolean rules in the search bar (`AND`, `OR`, `NOT`,
`NEAR/n`, quotes, `word*`, `-word` or `!word`; the operators in capitals, so
"Johnson and Johnson" stays a name search, and brackets alone do not count,
so "(03) 2345 6789" stays a phone search) shows them in blue with a BOOLEAN
badge and, once typing pauses, runs a boolean search: of CVs and profiles for
candidates (their certifications too), of the name, website, industries and
subindustries (and LinkedIn's industry), city and about for companies,
of the full name, job title and email for contacts (an email's or website's
words count on their own: `majubank`; fields stay apart, so a NEAR never
runs from one into the next). A boolean that cannot be read
says what is wrong with it.

**Advanced search** (Candidates, "Filters"): a boolean search of
their CVs and profiles, as on job boards: `SAP AND (BW OR BPC) NOT
internship`, `"project manager"`, `manag*` (any ending), `SAP NEAR/3
planning` (within 3 words, either way round; NEAR alone is 5; it binds
before NOT); terms that must match together are searched within one CV or the
profile. NOT checks its operand across the profile and all readable CVs.
An exclusion inside one OR branch applies to that branch. The box shows
how it is read (operators, phrases and words left out in their colours).
Dropdowns narrow it: status, work authorization (local, PR, spousal / RP-T
/ other pass, needs pass, not known), nationality, where they live, source,
industry, IT skills (all or any of them), specialization, certifications, tags, location, notice period (at
most), expected salary (at most, RM a month; only for roles that may see
salaries, and the database enforces it), and when the profile was last
updated. What is set shows as chips to remove one by one; the search is
kept while you open candidates and come back. Each result says whether it
was found in the CV or the profile, with the lines of the CV where the
words are, marked. Opening a candidate from the results shows their CV as
the file looks (its own pages, a Word CV's PDF copy; 1.293.0) with the words
marked on it: "4 places for ...", each word with its count to go to its next
place, and "Next place", which bring the CV up in the window; larger and
smaller beside the file's name. "Stop marking" takes the marks off and leaves
the page as it was. On a scan or a photo words cannot be marked: the bar says
so and offers "Show its text, marked". Words are matched in their other forms
(manager, managers), as CVs are indexed; symbols are not searchable (C++ is C,
.NET is NET).

**A record's page** (candidate, company, contact, job) has its actions as a
neat row of icons above the card: for a candidate email, screening call,
update call, reference check, edit profile; for a contact verify email, email, edit; for a
company or job, edit; and, set apart, delete. Each is named in a tooltip on
hover or keyboard focus (and for screen readers). There is no AI assistant tab
(until 1.268.0): Bola catches you up on the record open (3.5).

**The three lists' table** (1.287.0): Candidates, Contacts and Companies look
and work alike. At the top the title with how many are shown, Table | CVs
(Candidates), the search, Filters and Add; then the views, with Possible
duplicates, ✦ AI search, Folders, Columns and Export at their end. A row
is chosen by a click anywhere on it: its initials turn into a tick (no small
box to aim at), and the bar with what to do with those chosen floats at the
foot, with *Select all*. It ends with its actions:

- **Candidates**: under the name their job (and why the search found them);
  status; *Can start*; *Pay a month* now and wanted, with the raise; *Lives in*
  with the work pass; last contact; call (ring, or write a call down),
  WhatsApp, email and their CV beside the list.
- **Contacts**: job title and "Has left" under the name; their company with
  its open jobs; role; email with the phone under it; last contact; call,
  WhatsApp, email.
- **Companies**: industry and city under the name; category, picked from a
  dropdown on the row (1.302.0); open jobs with their titles, else the job ads
  they have out; people placed; the fee from the terms; last contact; its
  contacts, a new job.

*Last contact* (`POST /v1/notes/last-contacts`, `notes:read`) is the newest
note, call, meeting, WhatsApp or sent email about the record that the person
may read (a company's: its contacts' too), amber after 60 days. A company's
figures come from `POST /v1/companies/facts`, each null for who may not see
jobs, placements or leads. Both are asked for the rows shown, 100 at a time.
Columns that were off by default can be ticked; who had chosen or moved
columns before keeps theirs.

**Views** (1.288.0) stand over each list as buttons with how many they find.
A ready-made one sets the list's filters to its own, closes a folder and
takes an owner off; what is typed stays and looks within it:

- **Candidates**: All, Looking out, Free within a month, On a job now, Not
  spoken to in 90 days.
- **Contacts**: All, HR, Hiring managers, With open jobs, Quiet for 60 days,
  Has left.
- **Companies**: All, Signed, VIP, Prospects, Hiring, no job with us (job ads
  in Leads, no open job here), Quiet for 60 days.

One that needs jobs, notes or leads is left out for who may not see those,
and so is a role or category the agency removed. The filters behind them are
in the Filters panel too (*Jobs*, *Quiet for* or *Not spoken to in* 30 days to
a year). Quiet means no call, meeting, WhatsApp, note or sent email in that
time, or ever. **+ Save a view** keeps what the list shows (search, filters,
owners, folder, order) under a name, for that person alone, on every computer
(`/v1/saved-views`); an own view opened and then changed offers *Save
changes*, and its three dots rename or delete it. The numbers come from
`POST /v1/{candidates,contacts,companies}/counts` after the list itself, all
at once; a search by words is not counted. Beside the CVs the first two views
are buttons, the rest under *More views*. **Folders** now show when the folder
button is pressed (kept on that computer), while one is open, and while rows
are dragged.

**Each candidate's initials** sit in a disc of their status's colours
(Looking out, Passive, Placed, Not looking; grey when not set), as on their
page and in a job's pipeline; their work authorization is written under the
name in its own colour.

**Table | CVs** (1.285.0; the switch above the list, kept on that computer).
Table is the usual table. CVs reads those found without leaving the list, in
three parts side by side:

- **The people** down the left: status in the colour of their circle, job,
  when they can start and what they want, why the search found them (the
  words around it in their CV), a tick on those already read, "note not
  saved". Their circle chooses them; the bar at the foot then has Email
  each, Add to job, To a folder and Format CVs. Words typed here are looked
  for in the CVs' own words too (`qInCvs` in `POST /v1/candidates/search`:
  those the quick search finds first, then those whose CV or profile has
  every word).
- **Their CV**, drawn by HyPlug itself as it looks (pdf.js, loaded only when
  a CV is shown; Word files as their PDF copy), with the words searched for
  marked in place and "Go to the first", then "Next place". **Their CV |
  Formatted** switches between their own CV and the formatted one, which can
  be made there; the side chosen is kept from person to person. Which file,
  zoom, the CV's text, download, and a window of its own are in the same
  bar. A scan says that words cannot be marked on it, and offers its text.
  What cannot be drawn (a password) opens in the browser's own viewer.
- **About them** on the right, in tabs, each only for roles that may see it:
  Details (pay, start, town, last contact, jobs, what happened lately),
  Notes (read, edit and delete in place), Activity and Jobs (every job they
  are on, their stage, how long, the next interview; then those that are
  over). At its foot a note is written and saved; one not saved stays with
  that person while others are read, and when the table is opened.

Previous and Next, or the ← → keys, go through them (into the next page of
results too); ↑ ↓ in the list. Status, WhatsApp, Call, Add to job and
Profile are over the CV. The page fits its own width, not the window's: the
right side moves under the CV below 1,000 px, and on a phone the list and
the CV take turns ("Back to results").

**Table | Details** (1.289.0; Contacts and Companies, kept on that computer)
is the same page for them: the list on the left (their last contact, their
open jobs, chosen by the round initials), and beside it the one pressed.

- **A contact**: name, job title and company over the colour of their role,
  with Email, WhatsApp, Call and Open. In a row: what their company is to the
  agency, its open jobs, whether their email works, their numbers. Under it
  the open jobs with how far each is, and **Candidates you could send them**:
  those the AI scope check already found a strong fit for one of the first
  three open jobs, the best first, five at most, for who may see possible
  candidates. Asked for only when someone rests on a contact, and it starts
  no check.
- **A company**: Create job, Find HR and Open; its open jobs with how many
  candidates are in process, people placed, the fee, the last contact; its
  open jobs; and at the side its people, each with call, WhatsApp and email.
- Both have Details, Notes and Activity at the side with the box to write a
  note under them, Previous and Next, the arrow keys and the phone's turns as
  beside a CV. What a role may not see is neither asked for nor shown.

**Search by meaning** ✅ (1.40.0; the **≈ Meaning** switch in the search box,
kept on that computer): type who you need in your own words, a role
("talent acquisition", "accounts executive") or the work ("someone who hired
engineers"), and candidates are found by what they do, whatever their
titles say and whether or not their CVs use your words. A recruiter's
reading comes first: abbreviations spelt out (TA, AR/AP, HRBP), tools and
qualifications placed (S/4HANA is SAP, ACCA is accounting, HACCP is food
quality, Android is mobile, CISSP is cyber security, Snowflake is data),
every title put in its job family (about 57, covering the agency's
verticals: software, data, DevOps, cyber security, sales, marketing,
finance, operations, compliance and more), and titles
that mislead read by the work under them: an Account Executive who keeps
the books is accounting, one who sells is sales; a "Principal Consultant"
placing accountants is a recruiter. The newest title counts most, an old one
less each year (a recruiter until 2013 is still found, lower); a level is
put first only when the search names one ("senior", "manager", "executive"),
so "headhunter" finds headhunters at any level. Someone whose best title is
in another field counts less, however close the words (a salesperson is at
most a possible match for "accounts executive"); the fields a recruiter
would also look at are not (an HR generalist for talent acquisition, a
finance manager for accounts). A tool or code in the search (S/4HANA, ACCA)
counts most where a CV names it. Each candidate shows why, in a **Match**
column beside the name: **Strong**, **Good** or **Possible match**, the
title of theirs that matched with its field (and level, when the search
named one), and the part of their CV that matched (three lines, all of it
on hover; for those who may read CVs). The other filters and folders
still apply. A line above the list says how the search was read ("Searching
for accounts executive (accounting), executive level first, whatever their
titles say") and, while the company's CVs are still being read, how far it
has got. When a word search finds few, it offers to search the same words
by meaning. **Export** of a search by meaning exports its best 100, in order.
A role with a level in its name ("business analyst", "finance director"; in
the plural or a short form too) also puts anyone whose title now is three or
more levels away lower (1.254.8), and the Match column says why ("Far more senior: listed lower"); "recruiter" says
none, so finds them at any level.
**Bola's Open in search** (1.254.8) brings the role along, shown as **Best for:
business analyst**, a chip that comes off like the others: the list is best for
the role first, with how each stands to it in the Match column ("Role now",
"Past role · Was Business Analyst until 2019", "Words only"), those far from
it last with why. Taking the chip off, or choosing an order, goes back to that
order. A boolean typed by hand stays newest first, or as sorted.
**Say who you need** ✅ (1.165.0): with Meaning on, the **🎤 mic** beside the
switch (for those who may dictate) records what you say; Whisper writes it into
the search box, after any words typed, and the search by meaning runs on it.
The EN / BM / 中 button beside it picks the language spoken, as in notes.
Only candidates you may see are searched (your scope, never the Bin); with up
to 2,000 to consider (a folder, filters, or a small company), every one is
compared, beyond that the nearest are found by an index and compared.

How: a small meaning model runs in the AI worker on this server (nothing is
sent anywhere, no AI provider or allowance needed). Every candidate is read
in the background once (titles, work and newest CV), then again when those
change; a search's words are read in a moment (the page waits, then ranks).
Measured on three recruiter benches of made-up candidates and the searches a
recruiter types (the third written after the rules were tuned, measured
once): right people first 0.97, 0.95 and 0.96 (NDCG@10) against 0.62, 0.66
and 0.61 for a keyword search. Without the model installed, the page says
so and offers the word search. What was read is not in backups (it is
read again after a restore); a job is never counted as their job now unless
the CV says so.

**Say who you want** (1.70.0, Candidates › Advanced search and AI search):
type or say (the 🎤) who you are looking for ("finance manager or head of
finance, ACCA or CPA, manufacturing, in KL, not from audit firms, 1 month
notice") and **Make the search**: the company's AI writes the boolean and the
filters, choosing specializations, IT skills, certifications and industries
only from the company's own lists (anything else said goes in the boolean).
It fills the search for you to check and change (*Written by AI: check it,
then search*; **Undo** puts back the search as it was), then you search.
Amounts of money never reach the AI, however said (figures, "12 thousand",
"lapan ribu"; counts and years stay): a salary cap said ("under RM 9k",
"budget around 9,500", "8-9k", "max 6000 SGD", "120k a year") is read by
HyPlug itself, and filled in only for roles that may see salaries ("max 1500
headcount" is not one). A boolean the search could not read is left out; a
writing whose AI job dies says so. Notice and "updated" are rounded up to
the choices offered. Counted in Settings › AI usage as *AI candidate search*
(`matching:create`).

**AI candidate search** (Candidates, "AI search"; CV Studio's AI Crawler, on
the company's own candidates): drop the client's JD (PDF, Word or text; it is
read as for a new job) or paste it, and/or write a boolean; the same filters
as the advanced search narrow who may be considered. With a JD, those found
(up to 300) are ordered by how many words their CVs share with it; with a
boolean alone, by how they fit the job title it plainly names (as Bola's
search ranks them, 1.254.8), else the newest first. The first
10, 15 or 20 are sent to the AI by reference (C1, C2...) with their profile
and CV, without names, contact details or salary, and none who withdrew
consent. The AI reads what the job needs as CV Studio's Job Fit does
(responsibilities, requirements, tech stack, nice to have; not the company,
location, benefits or culture), gives each a fit from 0 to 100 (strong 75+,
possible 50-74, weak) with reasons and gaps, and writes sourcing notes, the
must-haves and nice-to-haves it read, and a boolean for the job ("Use it"
puts it in the search). "Strict must-haves" caps anyone missing one at 50.
The shortlist is best first; opening a candidate marks the boolean's words in
their CV. Searches are personal ("Earlier searches"), use the monthly AI
allowance, and one with no answer after 30 minutes shows as failed.
**From a job** (1.188.0): **Use a job** (for those who may read jobs) picks
an open job and fills the job description with its title and description, so
its JD is not pasted again; each result then has **Add**, which puts that
person on the job the search was started from (or asks which open job for an
earlier search, or one started without a job: never a job chosen since, for
another JD), and says "Added to <job>" or, when they are on it already,
"Already on <job>".
**Rank the next** (1.91.0): under a finished shortlist, "Rank the next 10, 15
or 20" sends the next candidates the search finds (searched again, in the same
order, leaving out everyone ranked or being ranked) to the AI as a new round.
Each round is its own AI job and answer (an AI candidate search tied to the
first, like a scope check's batches) and counts in the AI limits; its ranking
joins the same shortlist, best fit first, the latest round's marked "New".
One round at a time; a round that fails (or gets no answer in 30 minutes)
says why and its candidates can be sent again; when everyone found is ranked,
it says so.

The web app edits every field above. Salary has its own form, shown only to
roles with `candidates.compensation:update`; viewers get no edit buttons. Edits
are protected against lost updates (`version`): a form saves with the version
it was opened with, so if someone else saved first (even if the page has
refreshed since), the form says so and offers to reload. Validation messages
appear next to the field (e.g. "Pass held" is required for an expat who can
work here); any the form cannot place are listed under it, so a failed save is
never silent. Saving without changes writes nothing. Amounts accept thousands
separators (`8,500`, `1,00,000`); a decimal comma (`8500,50`) is refused rather
than guessed. Every change is in the audit log, and search ignores case and
accents (`jose` finds `José`).

**Work history and education** ✅: jobs (title, company, from/to as month and
year or year only, current) and qualifications (name, institution, year) on
the candidate's page, newest first, edited as a whole with the same lost-update
protection as the profile; filled from a CV in one tick. Merging keeps the
kept candidate's history, or takes the duplicate's when it has none.

**Possible duplicates** ✅: a candidate's page warns about others with the
same phone number or a very similar name ("Siti Aisyah" and "Siti Aishah",
at least 60% alike ignoring case and accents); a candidate's alternate phone
counts too. The same email is refused when adding, whether it is the email or
the alternate email of either of them, and search and the home search find a
candidate by either.

**One duplicate check, every way a candidate comes in** ✅ (1.192.0): CV
upload, a CSV of candidates, careers page and job board applications,
WhatsApp's and the LinkedIn companion's Import CV, Outlook's Import CV and
Add candidate (the API) all ask the candidates module the same question. Any
of a candidate's emails (any case) or the same LinkedIn profile (taken as
`linkedin.com/in/<name>`, without the country, query or last slash) means
someone already there: a CV is added to them (their empty fields filled,
nothing they have changed), a CSV row joins them the same way and is
reported "Already in HyPlug (the same email): added their ..." (for a role
that may change candidates; their status only for one that may change it;
otherwise it is reported as already there, unchanged), an
application is added to them without changing them, and Add candidate is
refused naming who it is. The same phone (compared as +60 12-345 6789 is
saved) joins only when the names agree too: in any order and case, with or
without bin/binti/bt/b., a/l or a/p, Mohd or Muhammad, and initials for
words ("Tan Mei Ling", "Mei Ling Tan", "M. L. Tan"); when both names say
whose child they are, own names are compared with own names and fathers'
with fathers' (Ahmad bin Ismail is not his father Ismail bin Ahmad, who may
share the number); when only one says it, the other must agree with the
own name, not only the father's ("Ismail" sending Ahmad bin Ismail's CV is
most likely his father). With another name a new
candidate is made, and the two are put on a list of possible duplicates to
review (`candidate_duplicate_review`, both candidates seen by the database
only by those who may see them; listed on Possible duplicates, below). A CV
from a WhatsApp chat or an Outlook email is read from the CV alone, never
from who sent it (1.220.1; from 1.192.0 the chat's number or the sender's
address filled an empty phone or email). Each
join, pair put
for review and contact filled is in the candidate's activity and the audit
log with ids only. Merging keeps the duplicate's other email and number as
the alternates. **Merge** a duplicate into the candidate you keep (owners, admins and
recruiters, who can see salaries, so nothing is lost unseen): its CVs, jobs
and notes move over, empty fields are filled from it (and its salary, if the
kept candidate has none), and it is hidden, in one transaction. If both were
on the same job, the kept candidate's application stays.

**Candidates › Possible duplicates** ✅ (1.192.0, `candidates:merge`): every
pair of candidates who look like one person, side by side with why: the same
phone (either number), email (either, any case) or LinkedIn profile, the same
name, a name at least 60% alike (as a candidate's page warns), and the pairs
the duplicate check put on the list to review (with how the newer one came
in; "same email in JobAdder" for someone brought in from the archive without
the email this one has, 1.262.0). It shows 200 at a time, the surest first (a
shared phone, email or profile, then the same name, then a name alike;
1.262.0, as thousands brought in at once would bury them), each kind newest
first. What matches is marked on both sides. **Merge into
this one** on the one to keep merges the other into them (the merge above);
**Not the same person** takes the pair off the list for good
(`candidate_not_duplicate`). A number, email or name shared by more than five
candidates (an office line) is left out. "Possible duplicates" beside the
Candidates search opens it.

**Undo merge, for 30 days** ✅ (1.192.0): a merged duplicate is not deleted
at once. It is hidden as the Bin hides a record (but not listed in the Bin),
and the merge keeps what puts it back (`candidate_merge`): the kept
candidate's fields before and after, which records moved (notes, CVs and
files, applications, emails, client links, folders, booking links,
formatted CVs, privacy requests and consent, screening calls, work history,
education, salary) and the applications dropped on a job both were on, whole
with their stage history. **Undo merge** on the kept candidate's history
("merged in a duplicate record"), or in Settings › Merged candidates, puts the
duplicate back with their own records as they were and empties again what the
merge filled in on the candidate kept (who set each field is as before: one a
recruiter emptied stays theirs, and a CV's suggestion on it is offered again),
all in one transaction. Only someone who may see the duplicate can undo the
merge; merges and undos of the same candidates take turns. Places on jobs in
the Bin move with the rest, so a job restored has the candidate kept. When something
changed since (a note or CV that moved was deleted, a filled-in field was
changed, the kept candidate went to the Bin, another candidate was given the
duplicate's email) the undo is refused, saying what changed, and nothing
changes. After 30 days the hourly upkeep deletes the duplicate for good; what
moved stays with the candidate kept (one it cannot delete is reported, and the
others still go). A candidate kept who is deleted for good
from the Bin takes the duplicates merged into them (and into those) with them
at once, the same way. Merging, undoing, "Not the same person"
and the purge are audited with ids only. A Lead finder run and salary views
moved by a merge stay with the candidate kept.

**From JobAdder: the archive** ✅ (1.196.0, part 1 of 2; see
[the JobAdder migration](jobadder-migration.md)): an agency's JobAdder
history, imported once by whoever runs the server (`hp jobadder-import`), is
kept read-only beside the candidates, exactly as MigratorX extracted it:
nothing cleaned, renamed, merged or worked out, and no AI. It is seen only
by those who see every candidate (candidate scope All: the archive has no
owners). A person from it shows **under the candidate search's results** (a "From JobAdder" box, up to
10, the most recently active first) and **in the top search** (its own "From
JobAdder" box), with the badge **From JobAdder · last active <year>** (the
year of their record's last change in JobAdder). Their page (`#/jobadder/…`,
`candidates:read`) shows their record field by field with JobAdder's own
names, their **Salary** (only for roles with `candidates.compensation:read`;
"Hidden: your role does not see salaries" otherwise), their notes (with
`notes:read`, as written, with who wrote them, when and their files) and their
files (with `documents:read`, each checked for viruses when imported), and
the whole record as extracted. **Bring into HyPlug** (`candidates:create`)
runs the one duplicate check: the candidate already here (the same email or
LinkedIn, or phone with a name that agrees) is joined, only their empty
fields filled (a role that may not change candidates is refused, naming
them); otherwise a new candidate is made. Someone with the email, LinkedIn or
phone of a candidate with clearly another name (a family's, an office's or a
made-up address) is a candidate of their own, without that email, and the two
are put on Possible duplicates (1.262.0; an email or LinkedIn joined them
before). Someone in the Bin is refused, saying so. Their notes come over
as notes (the first line says "From JobAdder", what kind, who and the day
written; dated the day they are brought in) and their newest résumés, by
JobAdder's dates, as CVs while the profile has room for four, behind the CVs
added here that are newer (other files stay on the archive page, which the
candidate's CV tab links to). Since 1.284.0 the drop-downs the agency added to
its JobAdder come along too, for what the profile lacks: **Residential Status**
becomes the work authorization (Local Citizen: Local; Permanent Resident: PR;
Expat, no visa required: Spousal / RP-T, its pass kept as "other" with
JobAdder's words as the note, as JobAdder does not say which; Expat, work visa
required: Needs pass), **IT Skills** are added to theirs, and **Currency**
makes the salary JobAdder has of them whole: current and expected salary come
over with it when HyPlug has no salary of theirs at all. Where JobAdder has no
Currency for it, it is in ringgit for someone in Malaysia or with no country
and in Singapore dollars for someone in Singapore; from any other country, or
when HyPlug cannot hold it as written, it stays on the archive page. Whoever brings them in need not see salaries (it is
there for those who may). The archive page then says "Brought into
HyPlug on …" with a link, and the candidate's history says who brought them
in. Someone brought in before 1.284.0 gets these once, with the next import.
Since 1.286.0 they are also put on the live jobs JobAdder had them on (below).
A person is brought in once; each later import gives them their new notes
and CVs (1.280.0: on a full profile a newer CV takes the place of their oldest
from JobAdder, which goes to the Bin). JobAdder's dates never send an email or start
an automation, a reminder or an invoice. Audited with ids, counts and field
names only.

**From JobAdder: the archive's CV check** ✅ (1.206.0; see
[the JobAdder migration](jobadder-migration.md#implemented-the-archives-cv-check-1206)):
before anyone is brought in, owners and admins (`jobadder.cv_check:manage`)
**Read the archive's CVs** (Import › JobAdder archive › **Archive CV check**,
`#/jobadder/cv-check`, or `hp jobadder-read-cvs`): each archive person's newest
résumé is read in the background by HyPlug's own CV reader (the free rules and
the learned scorer; since 1.254.15 no paid AI unless it is chosen, below), and
nobody becomes a candidate. What it says is
compared with JobAdder's fields and sorted: **fixed from the CV** (a name that
is not one, such as "Resume", "CV Final", "JobAdder Candidate" or an email; a
name the CV writes fuller, such as "Priya" to "Priya a/p Subramaniam"; a name in
capitals; a job title, employer or location JobAdder has none of, or older than
the CV; a missing email or phone), and **names that don't match their CV**
(nothing changes until someone accepts the CV's). The page shows each group
with its count, each person with JobAdder's value beside the CV's, and
**Accept**, **Skip**, **Undo** and **Accept all**; an archive person's page
shows the same under **From their CV** ("Will be brought into HyPlug as …").
**Bring into HyPlug** uses what was accepted; JobAdder's record stays as it
was and search finds them by JobAdder's name too (once brought in, that opens
the candidate). Audited with ids, counts and field names only.

**From JobAdder: an import uses no paid AI** ✅ (1.254.15; the table of every
path is in [the JobAdder migration](jobadder-migration.md#nothing-an-import-does-asks-the-paid-ai-125413)):
a migration of 80,000 people must not use up the month's AI that Bola, fit
scores and everyone's own CVs need. The archive's résumés, and the CVs of
people brought in (one, many, duplicates together, or joined to a candidate
already here), are read by the free rules, and nothing paid starts by itself
from them: no fit score, no check of a new profile against the open jobs (they
do not take its 200 places a day either), no top 20 of a job made live. They
are found by meaning and words in every job's Possible candidates, where the
AI scope check can be asked for by hand, and one person's CV can be **read
again** with the AI at any time (the profile says when the free rules read
it). What the AI answered about a résumé in the archive is given back when the
person is brought in, never paid twice. An owner or admin may give the AI a
number of the archive's résumés on the **Archive CV check** page (or `hp
jobadder-read-cvs -ai N`): the page offers at most a quarter of what is left
of the month, says about how many tokens (and what it costs, with prices set)
and where it stops, and shows how far it is. The most recently active people
come first, and the server holds the budget across workers and retries; past
it the rules read. Imported CVs wait behind everyone's own work in the queue.

**From JobAdder: clients, jobs, placements and invoices** ✅ (1.196.0, part 2
of 2). The same import brings JobAdder's companies and contacts, found among
HyPlug's by the duplicate rules' exact keys only (a company's website address,
else its name in any case or accents; a contact's email, else the same name at
the same company; never a lookalike) and left as they are, else made and marked
**From JobAdder** on their page. One found in the **Bin** is not used and none
is made beside it: it waits in the archive, with its contacts, jobs,
placements and invoices, until it is restored and the import run again. Its
jobs are made on their company and contact with JobAdder's status kept as
written ("From JobAdder · Closed - Filled" on the job's page) beside HyPlug's
reading of it (open, on hold, filled or closed). Its
placements appear on **Placements** with a **From JobAdder** tag and JobAdder's
status: on their job, about the person in the archive (their link opens the
archive page, or the candidate once brought in), with the salary and fee as
JobAdder recorded them (only what HyPlug can hold exactly as written; a fee is
never worked out from a percentage), behind `placements.fees:read` like any
other. They are read-only (no Change, no invoice), their invoice is shown as
**Invoiced in JobAdder** (never Not invoiced or Overdue here; the fee strip
adds their fees up apart, under Invoiced in JobAdder, in Billed but neither
owed nor paid here), and their guarantee counts on the guarantee cards. The reports (placements per recruiter:
"no one" for these) and a client's **all time** billing count them; the
activity reports do not (no one here recorded them). JobAdder's invoices are
kept in the archive, behind the same fee permission. Nothing imported sends an
email, starts an automation, a reminder or a guarantee alert, or calls a
webhook.

**From JobAdder: who was on which job** ✅ (1.286.0; see
[the JobAdder migration](jobadder-migration.md#implemented-job-applications-12850)).
Someone brought into HyPlug is put on each live job JobAdder had them on, at
the same step and with JobAdder's dates, and so is everyone in HyPlug already
when a job goes live or a new import comes. A job with no stages of its own and
no one on it gets JobAdder's thirteen steps (kept as the stage template
**JobAdder**); its Ended steps close them: **Withdrew application** is
Withdrawn, the rest Rejected, with JobAdder's wording as the reason. While the
team still works in JobAdder, each import moves them on as they moved there,
until someone here moves them. Until then they are history: on the board and in
its counts, but never in a reminder, the Today list or among those waiting too
long, and not scored by the AI by itself. The archive page lists every job they
were on (**Jobs they were on**), and a JobAdder placement shows on its job's
card, read-only, so none is recorded twice. Nothing is sent, and no automation
or webhook starts.

**The JobAdder archive list, holding and clearing** ✅ (1.205.0; see
[the JobAdder migration](jobadder-migration.md)). **JobAdder archive**
(`#/jobadder`, linked from the "From JobAdder" box) lists everyone not
brought in yet, most recently active first, searchable by name, email or
phone, with the filters **Not in HyPlug yet**, **Already in HyPlug** and
**Possible match**. Each person (there and on their page) says **Already in
HyPlug (same email / LinkedIn profile / phone and name)** with a link to the
candidate, or **Possible match** (one of them, another name), and **Also in
JobAdder ×N** when JobAdder kept them more than once; their page lists those
records ("Also in JobAdder as"), and bringing one in brings them all in as
one candidate. Those with `candidates:create` bring in the people ticked, or
all matching (up to 200), in the background, with a summary of those made,
joined and refused (and why). **Bring in everyone** (owners and admins, 1.262.0)
brings everyone left in the archive in with one press, on the same page
(Import, then The archive). It first asks, with how many, how long, the room
it takes on the disk and in all the backups kept, résumés not checked yet and
fixes still to decide on (with the way to the Archive CV check), who will own
them, what happens to people deleted from HyPlug, and that there is no undo
for all at once; then the page shows every owner
and admin how far it is, with Pause, Go on and Stop, the time left, those
not brought in with why, how many are on Possible duplicates, how many CVs
did not come along, and who owns how many of the new candidates. Everyone
else sees nothing of it. It cannot start while a JobAdder import goes on, and
waits for one that starts meanwhile. It goes on after a
restart, never gets in the way of other work, uses no paid AI, sends no
webhook, and tells whoever started it with the bell when it ends or pauses
([how](jobadder-migration.md)). Whoever runs the server can import with
`-archive-only` (companies, contacts, jobs, placements and invoices held in
the archive until `hp jobadder-release`) and remove what never went live with
`hp jobadder-clear` (`-dry-run` first, then `-yes`).
Before the contacts go live, `hp jobadder-contacts` scores each one and sorts
it into keep, check, moved or dead with its reasons (how recent, whether the
email still receives mail, a personal email, a duplicate), and
`hp jobadder-release -contacts keep,check` makes only those live; the others
wait in the archive.

**Send to HyPlug** ✅ (1.250.0; see
[the JobAdder migration](jobadder-migration.md#implemented-send-to-hyplug-12500)).
Owners and admins make a code on **Settings › JobAdder import** and paste it,
with HyPlug's address, into MigratorX's **Send to HyPlug**. MigratorX sends
only what HyPlug does not have yet (a cut-off send goes on where it stopped)
and HyPlug imports it by itself. The same page shows what HyPlug holds, the
runs with their counts, and buttons to **Import again**, **Sort contacts** and
**Make live** with the contact buckets ticked (keep and check to start with).
A code can only send the export, lasts 30 days and can be revoked.
Its **Waiting list** (1.254.0) shows what Make live would bring:
the companies, contacts, jobs and placements waiting, a tab each with its count,
searched by what the row shows, 50 a page; the contacts by bucket with why each
landed there; which records would stay in the archive and why (no company, no
job, no start date, or in HyPlug's Bin); and a record's every field on a click,
never pay or fees, nor anything about a candidate deleted for good in HyPlug.
After a Make live it lists what is left in the archive, and **Make live** can
bring it in. What should not go live is **left out**: one record, the ticked
ones, or all that match the search, with what stays with it said first (a
company's contacts, jobs, placements and invoices, a job's placements); a job
goes live without a contact left out. **Make it live** says how many of those
waiting stay with a company or job left out, bucket by bucket, and offers no
Make live when that is all of them. Nothing is deleted: the **Left out** view
says who left it out and when, and **Put back** or **Undo** returns it. A
company left out is never made by the name its contacts or jobs give either.
A record can also be **edited** first, in the fields Make live writes and by the
checks of HyPlug's own forms: a contact or job put on another company (waiting
or in HyPlug), a placement given the start date it lacks. JobAdder's own value
stays beside each, a field or the whole record goes back to it, and an edit wins
over a newer export. A company or contact merged in HyPlug takes along the
waiting records put on it. Never pay or fees.

**CV versions** ✅. A candidate has documents, each with a `source`: `jobstreet`,
`linkedin`, `original`, `formatted` or `other`. Each upload keeps its file, its
extracted text and any extraction warnings; files can be downloaded under their
original name. **Compare CVs side by side** (on the candidate's CV list) shows
two versions next to each other, PDFs as they look and Word files as text, with
the differences read from them on top: fields that disagree, jobs whose title
or dates changed (matched by employer), jobs and skills only one version has.
That is the check before sending a formatted CV to a client.

**Tagging CVs** ✅ (1.228.0). From a CV's ⋯ menu on CV and files, one CV is
made the candidate's **main CV**: marked "Main CV", first in its list, and the
one opened on their CV and files, beside calls and in the CV pane (with none,
the newest CV they sent). A CV uploaded as the candidate's own that is really
a formatted CV (or the other way round) is **tagged as a formatted CV** (or as
the candidate's own), within the limits of 4 and 3; search by meaning and job
matching follow, as when a CV goes to the Bin. A CV the candidate sent stays
theirs to keep: tagged formatted, it still cannot be deleted. Every change is
in the audit log.

**The first CV is the main CV by itself** (1.303.0): the first CV of a
candidate's own, by whatever route it came (an upload, an import, the
careers page, WhatsApp, the LinkedIn companion, JobAdder), is marked as their
main CV; so is the only CV of each profile there was before. A CV that comes
later changes nothing: a person makes it the main CV, from its ⋯ menu. Never
marked by itself: a formatted CV or a referee's file. A mark HyPlug set itself
(`main_auto`) gives way where a person's choice stays: LinkedIn's PDF of a
profile (the companion's Add to HyPlug begins with it), a file tagged Other
and an own CV tagged formatted since give way to the first CV the candidate
sent; and on a full profile it does not keep a newer CV from JobAdder out. The
CV uploaded in place of the main one is the main CV. Whenever one of their own
goes (to the Bin, replaced, or tagged formatted) and only one is left with no
main CV, that one is it; with several left a person chooses, and the newest is
opened until then. In a merge the kept profile's stays, or the duplicate's
comes along where the kept one has no CV they sent; undone, each has theirs
again. Each time HyPlug marks a CV that is there already, the audit log says
why. The mark changes only what is shown first (their page, the
lists' CV, beside calls, the first of the uploaded ones on a client link): job
matching, search by meaning, formatting and profile updates go by the newest
CV as before.

**CV files** ✅: CVs and job descriptions come in the files CV Studio takes:
PDF, Word (.docx and .doc), text (.txt), RTF, OpenDocument text (.odt), and
pictures of the CV (PNG, JPG, TIFF, BMP, WEBP, and HEIC: an iPhone photo sent as a file, as from WhatsApp, 1.118.0), told by their bytes, never
their name. Text, RTF and ODT files are read at once at upload (in Go, by
their formats: accents, paragraphs and tables kept, font tables and field
codes left out); PDFs, Word files and pictures by the AI worker, scans and
pictures with OCR (Tesseract: a phone photo turned upright, a small
screenshot enlarged). RTF and ODT CVs also get a PDF copy to preview;
a picture shows as it is. A file with no readable text is refused at upload.
The file's name is a hint to the candidate's name ("TAN WEI LING CV.pdf").

**CV parsing** ✅: after a CV's text is read (with OCR for scans), the AI
worker reads the profile details out of it: name, email, phone, LinkedIn,
location, nationality, notice period, skills, work history and education.
Every value carries the exact CV text it came from, and the server keeps only
values whose quote is in the CV. Where they live is only ever a place: their town,
state and country as the CV writes them, never a sentence or a line of their
work history (1.220.2); a town written beside the name at the top (a header
in two columns) is never read as part of the name, nor the name as part of
where they live. A PDF CV whose work history is a table
(Organization | Role | Location | Client | Industry | Duration, cells wrapped
over several lines) is read row by row, so each job keeps its own title,
employer and dates (1.38.0); a heading naming a field of work ("IT
Experience", "Relevant Work Experience", "Oil & Gas Experience") starts the
work history, but not a job title, skill or tagline ("Head of Customer
Experience", "User Experience", "10+ Years Experience"). A sidebar beside
such a table is read as its own column, never inside the work history; a
certificates table ("Title | Issuer | Date") is not read as jobs (1.38.3). **A new CV updates the profile by itself** ✅:
once the candidate's newest CV is read, where it says they are now replaces
what the profile had (job title, current employer, industry, location), empty
fields are filled (contact details are only ever filled, never replaced; the
name is kept), new skills are added, and its work history and education are
taken when they are at least as long as the profile's (keeping the
descriptions written on the same jobs). A CV older than the
profile's work history (an old CV found later) only fills empty fields, and
reading an older CV again changes nothing. **A person's value is never
undone** ✅ (1.183.0): a current title, company, industry, location, phone or
name that a person set (on the profile, a screening call, or by ticking it in
Review details) is never changed by a CV, read again by a newer reader or
not; a CV still fills empty fields and keeps what a CV set up to date. What a
CV says instead is shown on the candidate's Details and at the top of the
CV's review, "CV says Finance Manager · you set Head of Finance", with **Keep
mine** (the CV's value is not offered again while a CV says the same) and
**Use the CV's** (the field is the CV's again: a newer CV keeps it up to
date); changing the field by hand answers it too. A value a person set on a
duplicate stays theirs once it is merged into the candidate kept. Who set each field is kept
per candidate (`candidate_field_source`); values set before 1.183.0 count as
the CV's unless the audit log shows a person changed them last and the value
is still theirs. The CV's update audits only the field names it suggested
(`suggested`); the answers are audited as `candidate.cv_value_kept` and
`candidate.cv_value_used`. While the AI reads it, the
profile waits to be edited (Edit profile, the quick edits, the card and the
owner; a note says so) and is shown filled in, whichever tab is open, as soon
as it is done (1.176.1: before, only the CV & files tab read it again, so an
edit started on Details was refused as changed meanwhile); a new company's
page likewise waits while the AI picks its industry. **Edit anyway** (1.176.2)
edits all the same, so a CV waiting long for the reader never locks a profile;
an Edit profile already open waits to save while a CV is read, and once it
is, saves over it keeping both when they changed different fields (1.176.4). The change is audited
(`candidate.updated_from_cv`, naming the CV) and the page shows it as soon as
the CV is read. If the profile cannot be saved (someone saving it at the same
moment), the CV's details are still kept for **Review details**. On the candidate's page, **Review details
from this CV** lists each suggestion next to what the profile has now, with
the CV's wording: empty profile fields are ticked, filled ones never are, and
**Use ticked details** saves them (with the usual lost-update protection).
New skills are added to the existing ones. **Read details from this CV**
parses CVs uploaded earlier. Formatted CVs are parsed too, for comparing, but not offered for review. The CV's work
history and education are saved on the profile when ticked (ticked by default
only if the profile has none; existing history is replaced only when asked).
Each detail is a card (1.104.0): a click anywhere on it ticks or unticks it,
**Select all** and **Unselect all** tick everything or nothing, the count of
ticked details shows at the top, skills not in the company's IT skills list
fold away, and the buttons sit at the bottom. For a role that can't see that
list (no `settings:read`) every skill the CV says is offered; saving takes out
those not in the list, says which, and saves the rest on the next press (a
refused save names all of them at once, in `details.fields[].values`).
**Read two ways: check** ✅ (1.183.0): when the AI reads a CV it is asked for
the name, email and phone too, in the same question as the work history (no
extra AI call), and its reading is compared with the rules'. The same reading
written another way (a name in another case or order, a phone with or without
+60) is one reading. Where they differ and both are copied from the CV, the
detail's card is amber, "Read two ways: check", with both readings ("read by
the rules", "read by the AI") to pick from; picking one ticks it. Where only
one is in the CV, that one is the value. Each correction of a CV's reading is
kept to improve the CV reader ✅ (1.183.0): a value a CV reading gave that
someone changes on the profile, the other reading of a detail read two ways
used, a detail ticked for them that they unticked before **Use ticked
details**, and **This was read wrong** (beside Read this CV again; **Undo**
takes the flag off), for those who may read CVs again. Only the detail, the
CV, the candidate, the reader version, who and when are kept, never the values
(the CV is on the server already) and never salary; audited as
`document.reading_corrected` and `document.reading_feedback` with field names
only. Owners and admins see them in Settings › System, **CV readings
corrected**.
Design:
[ai-worker.md](ai-worker.md#cv-parsing-grounded-in-the-source).

![Reviewing details read from a CV (an invented CV)](images/cv-review.png)

**CV preview ✅.** The candidate's page shows their CV as it looks, near the
top: the newest CV they sent, with their other CVs to pick from. A PDF is shown
as it is; a Word file (.docx or old .doc) gets a PDF copy made by the AI worker
with LibreOffice when it is uploaded (its text shows meanwhile). Word CVs from
before this get their copy the first time the page is opened. A copy that
failed (the file could not be opened then, after a restore say) says "No PDF
copy" in the file's menu, with **Make the PDF again**. A CV being read says
when it is waiting for the reader or held after a restore; reading again is
offered once no job is left for it (a long reading is checked every 30
seconds meanwhile).

**Formatted CVs, CV Studio's way ✅.** "Make formatted CV" offers two ways.
**From their CV** formats one of the CVs the candidate sent with CV Studio's
own engine: the AI reads it, CV Studio's rules tidy and check it, and its
renderer lays it out in its template, in the background (a minute). One run
at a time per candidate (other candidates' CVs can be formatted meanwhile): the
button turns orange with the seconds elapsed while it runs, under it a bar
fills, and once saved the button turns green "Done" (clicking it shows the new
CV and turns it back to "Format a CV"). With a formatted CV saved already,
Format a CV asks first, naming the newest: **Open it**, **Format another** or
Cancel (1.161.0). Once blind or not is chosen, the form
says when a formatted CV of that kind is saved already (a blind one for a blind
CV, an ordinary one otherwise) and its button reads "Format again" (1.39.0). Options: correct spelling, punctuation
and capitals (never the meaning, numbers or dates); blind (no name or contact
details, employers and schools described rather than named, optionally "the
candidate" instead of he or she); paragraphs aligned left or justified. Lines
stating the candidate's own salary are left out before the AI sees the CV. When
CV Studio's check finds something the result may have lost or changed, the
page says what, to compare before sending. It needs the AI (Settings > AI
provider) and counts in the monthly AI allowance. Its summary box carries
CV Studio's "ABOUT HIM / HER" heading. The summary is optional (one line:
"AI summary" on or off, off keeps the CV's own; a blind CV gets it too, the
blind step anonymising each point, so it reads in points like the formatted CV
rather than as the CV's own paragraph): its length (short 4-5 points,
normal 6-7, detailed 8-10), what it brings out (CV Studio's General,
Technology, Leadership or Commercial) and your own direction and tone in a
sentence or two ("confident and concise, lead with the S/4HANA migration").
**Asked once, then remembered ✅ (1.254.3)**: the paragraphs' alignment, whether
there is an AI summary, its length and its focus are kept for the person once
they format a CV (`cvFormat` in `/v1/me/preferences`, on any computer; never
another person's), for one CV and several at once alike. From then on one line
stands in place of the boxes, "As last time: justified paragraphs, detailed
summary, technology focus. **Change**"; Change opens the boxes, and what is
chosen then is kept from the next CV on. The direction is about one candidate,
so its box stays in sight (while there is an AI summary) and starts empty each
time; blind, "the candidate", spelling and the CV are asked each time too.
Someone with nothing kept yet starts from what the browser remembered before
1.254.3. The settings are read again each time the form opens, so another tab's or
computer's last choice is the one it says. When they are slow (over a second)
or cannot be read, what was read earlier is used, or else the boxes are shown,
and that stays as it is: a CV is always formatted as the screen says, and only
what someone chose in the form is kept (or, with nothing kept yet, the boxes as
they stood): a line or a box nobody touched never replaces what was kept. The summary still sticks to the CV and never mentions
pay; a direction about the candidate's pay ("expected
salary", "current package") is refused, since pay is never sent to the AI
(work that only sounds like pay, "compensation and benefits design", is fine). **From their profile** is
the template way below. Either way the file is named after the agency as CV
Studio names it, "Hyppies CV - Siti Aisyah.docx": the agency's name is in
Settings > General (Agency). Numbered titles ("1. New warehouse") stand at the
normal bullet and the points under them one step in, with a hollow bullet
(1.301.1; before, the titles were the ones moved in: such a CV comes right when
it is formatted again or, without the Word-like editor on the server, opened on
its page and saved). A blind CV's bullets keep the indents of the bullets they
were made from, even where blinding changed their words.
**Downloading** a formatted CV (the download button above the CV) saves the
Word file under its own name; the preview of a Word file is a PDF copy and
hides the viewer's own download, which would save the copy under a made-up name.
**As PDF too ✅ (1.85.0)**: once a Word CV's PDF copy is made (a formatted
CV's always is), the PDF button beside the download, and *Download as PDF* in
the CV's ⋯ menu, save it under the Word file's name ending .pdf. **The PDF
looks like the Word file ✅ (1.86.0)**: it is drawn in fonts with the same
letter widths as the template's (Liberation for Arial and Times New Roman,
Carlito for Calibri, Caladea for Cambria, and Quattrocento Sans), so lines
break where Word breaks them; before, the server had none of them and drew
every PDF in a wider font, cutting off the name and overflowing the About box.
A PDF made before 1.86.0 is made again when its CV is next edited or formatted.
**Always the whole CV ✅ (1.254.10)**: once the About box of a formatted CV
touches the table above it (dragged there in the Word editor, or the table grew
down to it), LibreOffice may hide the table behind the box and leave the jobs
out, though the Word file is fine. So each PDF is compared with its Word file
before it is kept: where text is missing or hidden it is made again from a copy
with the box just below the table, and one still wrong is not shown (the CV's
text is, with a line saying why). PDFs of formatted CVs made before 1.254.10 are
made again on their own, 40 an hour per company and only while the server has
nothing else to do: those edited in Word first, then CV Studio's and uploaded
ones, the newest first. Until then, or when making one again fails (it is tried
again a day later), the PDF there is stays; only one that comes out wrong is
taken away.
**Candidates' own Word CVs too ✅ (1.150.1)**: their PDF copies are drawn in
look-alikes of about 120 more Word fonts (Garamond, Segoe UI, Tahoma, Book
Antiqua, Century Gothic, Gill Sans, Franklin Gothic, Consolas and others) and
about 130 Google Docs and Canva fonts, the same widths where a free copy
exists, else the closest, bold in the look-alike's own bold; a font with none
gets Liberation Sans or Serif, not the much wider DejaVu that cut off a job in
a Garamond CV's text box. Word's
bullets and Font Awesome contact icons are drawn, not left blank, and Chinese,
Japanese, Korean, Indian, Arabic and Thai text too (deploy/fonts/README.md).
No formatted CV, blind or not, shows how to reach the candidate (1.254.5):
phone numbers, email addresses, LinkedIn profiles and messenger names (WeChat,
Telegram, Skype and so on), however they are written, are swept from what the
AI and the rules made, also when an edited or earlier one is laid out again,
and the finished Word file is read once more; one that still shows any is not
saved. Dates, amounts, registration, licence, card, certificate and model
numbers, a company's own pages and links to work (GitHub, a portfolio) stay.
Formatted CVs made before that are looked through once, by the server itself
after the update to 1.254.14 (`cv.contact_check`, no AI): one whose words HyPlug
kept is laid out again without the details, once, and takes the old one's
place on client links and among the candidate's CVs (one a recruiter made
since is still the newest, and the one suggested for a client); one edited in
Word, uploaded or made before its words were kept, is left as it is, for a
person. So is a number that may be a phone or not: a job's dates that look odd,
or a number in a sentence or a certificate line that is not known to be the
candidate's, with no "+", no word for a phone near it and no other contact
detail beside it (the rest is taken out all the same); and one not known, with
no "+" or 0 in front, after a phone's words or the candidate's name or by itself
("WhatsApp me on 9553 9081"). A CV whose every job was
a line of contact details has none left once they are out: it is told to be
formatted again, not called cleaned. A few that cannot be looked through are passed over,
and the rest go on. The agency's own is not the
candidate's: its team's addresses and others at their domain, and the very
address, numbers and links on its own CV templates (no one else at that
domain: a template made for a client may have the client's address). **Formatted CVs that showed contact details** on the
dashboard lists them, what needs a person first: the candidate, the file, what
kind of detail (never the detail), cleaned or to do by hand, and each client
link or email it went out on (not one to a colleague or to the candidate, at
their other address too), with when and to which client, up to the moment
it was cleaned or deleted: a link opened later never showed the details (an
email is told by the CV's file on it; one written on the Outlook page or in Outlook, or a
file sent another way, is not known). A recruiter sees
the CVs they made or sent; owners and those who see the team's reports see
all. **Done** takes one off the list for everyone. An email to a client,
written from the client's email window or a contact's page, says, as a client
link does, when a CV on it shows contact details, before it goes.

**Call notes beside a formatted CV ✅ (1.129.0)**: the CV editor (either
one) docks on the left and the candidate's screening, update and reference
call notes show on the right, newest first (Hide call notes keeps it hidden in
this browser; only roles that read notes see it). From 1.133.5 it starts with
**Salary & notice** as they are now (notice period, current salary and its
breakdown written one way, expected salary, salary notes) and each screening
call, and each update call with one (1.257.0), shows the salary given on it; salary only for roles that see salaries. An update call (1.133.6) shows the
last screening call above its form: what was said and the salary given on it.
From 1.245.0 the call notes beside a CV also show each recorded call's AI
summary ("AI summary", under the same headings as in Activity; **Call
summary** shows them alone), never the whole call, which has the salary talk
in it: the summary was written with the salary taken out. Only roles that see
the recorded call (a sensitive note) see it; Summarize for one with none, for
roles that write notes; a call with no AI provider set up is left out.
**Call words not sorted, folded ✅ (1.175.0)**: a call note's other notes,
where its words not sorted into its boxes by the AI are kept, show folded under
"Other notes · N words" when over 280 characters, opened with a click; the
boxes, each answer with all its lines, show as before, and so do other notes
that are points, as the AI writes them, or that tag someone (1.307.1). So does a whole call as
recorded ("The whole call, as recorded"). Searching Activity opens a fold that
holds the words searched for. Everywhere a call note is read: the update call's
last screening call, the call notes beside a CV, and a record's Activity.

**How a call ended (1.195.0; no longer asked from 1.200.2)**: the call
forms no longer show "How did it end?", Call back's "Remind me on" or the
suggestion, at the owner's call ("not helpful"). A call saved with an outcome
before keeps it: its tag shows on the timeline and in the note reader, and
editing the note leaves it as it is. What it was: a screening call, an update
call and a plain call (a note with Record call; Add a note had a Kind until
24 Dec 2026) with a candidate, and a
business development call or an update call with a client's contact, offer
"How did it end? (optional)": Interested · Not now · Not interested · Call
back · No answer · Voicemail (one tap chooses, again takes it off; arrow keys
move between them; a call with no words but an outcome is saved as that
outcome). Reference checks, client meetings and internal interviews have none.
The outcome is kept on the call's note, changed or taken off when the note is
edited, tagged beside the call's kind on the timeline and in the note reader,
named in Activity ("how it ended: Call back to Interested"; a sensitive call's
only to roles that read sensitive notes) and audited as the outcome alone,
never the note's words. **Call back** offers "Remind me on"
(Today, Tomorrow, In a week or a day): Save sets a task "Call back: …" on that
day (only roles that see tasks). Catch me up reads it too ("Call (outcome:
asked to be called back)"), never with a name.
**Suggested from past calls**: once the server holds at least 200 calls with
an outcome across its companies, a call being written (a few words in) is read
by the meaning model in the AI worker (free, nothing sent away, no allowance;
salary and money taken out and every number hidden) and, when the outcome
model is sure, the row shows "Suggested: Call back · learned from past calls:
tap to choose it". Nothing is chosen or saved until a person taps. The model
is learned each week (and with `hp call-outcomes learn`, ai-worker.md) from
calls that are not sensitive, not a recorded call kept whole, not on a record
in the Bin and not with a candidate who withdrew consent; it suggests only
when it beat always guessing the commonest outcome on the calls held out.

**Renaming a formatted CV ✅ (1.85.0)**: the pencil beside the CV's name in its
editor's bar (the Word-like editor's or the page editor's) renames it: the
name it is downloaded and attached under. Enter or ✓ saves it, Escape keeps the
name it had. It keeps the kind of file it is (.docx, or .pdf for a formatted CV
uploaded as a PDF; a name with a dot in it, "Siti_A.Rahman", is not an
extension); slashes, control and unseen characters are taken out. A
blind CV's name always ends "(Blinded)" (the app tells blind CVs by it, e.g.
which CV goes to a client first) and another CV's never does; a blind CV's name
may not show the candidate's name, however it is written (siti_aisyah,
SitiAisyah), email, phone or LinkedIn address (it is refused, saying which,
1.85.1). A later edit on the page is saved
under the new name, and a CV open in the Word-like editor shows it in the
editor's own title at once. Only formatted CVs are renamed (the candidate's
own keep the name they came with); who may format CVs may rename them; in the
audit log as *document.renamed*, with the name it had.

**The About Him / Her box in the Word-like editor ✅ (1.85.0, 1.302.0)**:
every click in the box lands in it. In the CV the box is a group of drawings
with the title and the summary in text boxes on it, and the editor (ONLYOFFICE
10) loses a text box that is in a group: after a double click in the empty
space behind a line's last word, clicks in the box went to the text under it,
until something was typed there. So the editor is given a copy of the CV in
which the box is one text box, of the same size and look, at the same place
(`cvformats/office_box.go`). That covers the CVs already made too, and those
from before 1.85.0, whose box had two more, empty and unseen, over it. A CV
closed as it was stays the file it was; saving an edit saves the one text box.
The box keeps its size: a summary too long for it is cut at its foot, and
pulling the handle in the middle of its lower edge down makes it larger and
moves the rest of the CV down. A box that holds something HyPlug did not put
there (a picture, another shape) is opened as it is.

**Editing a formatted CV as a Word file ✅ (1.78.0, when the server has the
Word-like editor)**: ✎ on any formatted or blind CV HyPlug made opens the Word
file itself in ONLYOFFICE Docs, inside HyPlug (fonts, tables, layout: what
Word would show), for anyone who may format CVs (a CV with the salary only for
those who may see salaries; opening one is counted as seeing the salary).
People who open the same CV at once edit it together. ✕ closes it: the edited
file is saved in the CV's place, the old one to the Bin (*Saving your
changes…*, then the new CV is picked). A blind CV is checked for the
candidate's name, email and phone first; one that shows any is not saved
(*Not saved: …* says what), and the edit is kept: **Open again** opens it as it
was left, to take it out and close it to save. An edit kept for another reason
(the editor's or the server's trouble, no room beside an uploaded CV) is saved
when it is opened again and closed, changed or not (1.238.0), by the person
whose changes they are: anyone else opening it is told the file holds that
person's unsaved changes, and closing it unchanged leaves them kept, never
saved in their name (1.240.1). Whoever closed
an edit is told how their own edit went, even when the CV was opened again
since; an edit whose save never finished (the server stopped mid-save) no
longer keeps the CV from opening after 15 minutes. A CV with the salary stays one,
a blind CV stays blind. The editor has no plugins, so nothing in a CV goes to an
outside service. Without the editor on the server, ✎ opens the page editor
below. Server set-up: [deploy guide](playbooks/deploy-to-a-server.md#the-word-like-editor-for-formatted-cvs-optional).
**A formatted CV the agency uploaded ✅ (1.238.0)**: one uploaded as a Word
file (.docx, in the agency's own format) opens the same way, the file itself as
it is (header, tables, lists and all), and its edit is saved in its place,
under its own name, as any formatted CV's is: the version before it goes to
the Bin, and no copy is made, so it opens however many formatted CVs the
candidate has (1.248.0; before, the edit was saved beside the upload as a copy
named *(edited)*: such a copy is now an ordinary formatted CV, edited in its
own place). A CV the candidate sent, tagged formatted, is theirs to keep: it
goes back among their own CVs, never to the Bin, and the edit takes its
formatted place (with no room among their own CVs, the edit is kept, to save
once there is). The main CV stays the main CV. Changes of someone who joined an edit
that arrive after it was saved are saved over the CV as it is now; when
another edit has replaced it since, they are kept and told as not saved.
An upload named *(Blinded)* is checked as a blind CV. The edited
one can go to clients on a shortlist link, like any CV (1.253.19). A formatted CV
that is not a .docx does not open, and says what it is and what to do: a PDF
or an old Word .doc (save it as a .docx in Word and upload that), a text,
RTF or OpenDocument file, or a picture.

**Editing a formatted CV on its page ✅ (1.76.0)**: ✎ on a formatted or blind
CV made CV Studio's way opens it as its page, the agency's layout (the header
table, ABOUT HIM / HER, work experiences, education, certifications, skills),
and every word on it is typed on in place: a header value, a summary point, a
job's dates or company, a role's title or reason for leaving, a bullet, a
project heading. Enter starts the next bullet; **B** makes the selection bold;
the indent buttons move a bullet in or out; ＋ adds a job or school and the bin
beside one removes it; pasting keeps only the words. **Save** sends what the
page says, in CV Studio's own structure, to the AI worker, which lays it out
again with CV Studio's renderer and template (no AI is asked, nothing counts in
the AI allowance), so the result looks exactly as formatted; the page shows
*Laying it out…* meanwhile. The new Word file (and its PDF, made again)
replaces the one edited, under the same name; that one goes to the Bin. A blind
CV is checked again, by CV Studio's sweep and HyPlug's own, for the candidate's
name, email and phone (the alternate ones too) and is not saved while any is
left: the page keeps what was typed and says why, to fix and save again. The
same happens when the save could not be laid out, or the worker gave it up (a
save not back in 15 minutes is taken as lost, so it never blocks editing).
Saving from a page opened before someone else's save is refused (reload).
Pay statements typed into the summary are taken out, as when it was made. A
formatted CV is editable once HyPlug keeps what it says: those formatted
before 1.76.0 say so and offer **Format again** (it can replace the old one).
Who may format CVs (`cvformats:create`) may edit them; the candidate scope
applies. Each save is in the audit log (*cv.edit_saving*, *cv.edited*).
From 1.81.1 a **Reason for Leaving** line is offered under every job title,
faint until typed in (left blank, the Word file has none), and a click
anywhere on a line (a job title, a company, a reason) places the cursor there.
For free spacing, deleting any part or a line anywhere, the Word-like editor
above is the one to use.

**Projects under a project label kept ✅ (1.81.1)**: a CV listing named
projects under a label ("SAP Project / Assignment", then each project with its
own paragraph) came out with the label only, or the project names without
their paragraphs: the AI gives them back as groups inside a group, which CV
Studio's Word renderer does not draw, and the page editor deleted them on
Save. HyPlug now lifts them out as groups one after another, in the CV's
order, as soon as CV Studio's rules have read the AI's answer, and again when
a CV is laid out after an edit and when the page editor opens one (so a CV
formatted earlier shows them and keeps them). A school finished on one date
("Completed: March 2019", "graduated in 2018") keeps that date, found on its
degree's or school's line or the four under it; CV Studio asked the AI for a
range only, so such a date was left out. A CV formatted before 1.81.1 is fixed
by formatting it again.

**Formatting several CVs at once ✅ (1.38.0)**: choose candidates on a job's
pipeline (or rows on the candidate list) and press **Format CVs** in the bar
that appears (on the pipeline the bar's actions are icons with a tip on hover:
email the client, email each candidate, client link, format CVs): up to 20 at a time, with the same options as one CV (blind,
"the candidate", spelling, alignment, the AI summary with its length, focus
and direction; alignment and summary as last time, once kept). Each candidate's newest CV they sent (PDF or Word; their CV
before other files) is formatted CV Studio's way, exactly as if started on
their own page, in the background; each new formatted CV appears on the
candidate's page when ready. Anyone who cannot be formatted now is listed
afterwards with the reason and a link to their page: no PDF or Word CV, one
being formatted already, as many formatted CVs as they can keep (format theirs
on their page to choose one to replace), 8 files already, or not one you may
see. When some of those chosen have a formatted CV already, pressing Format
asks first, naming them: **Format all**, **Only the N without one**, or Cancel
(1.161.0). With no AI
set up, nothing starts and the form says so. `POST /v1/studio-cvs/batch`.

**Deleting a formatted CV ✅**: its "..." menu has "Delete this formatted CV"
(after a confirmation; `documents:delete`, recruiters and up). Its Word file
and PDF copy are removed and the deletion is in the audit log. Only CVs
HyPlug made can be deleted: the candidate's own files are always kept.

**Formatted CVs ✅.** "Make formatted CV" (candidate page, CVs and documents)
fills the candidate's profile, work history and education into a Word
template and saves it as their `formatted` CV (read and compared with the
original like any formatted CV); a PDF follows a moment later (made by the AI
worker with LibreOffice). Options: which template, which of their jobs it is
for (its title and client appear), show email and phone (off by default, so
the client goes through you), include current and expected salary (only for
those who may see salary; never written to the audit log), and your summary.
Templates are ordinary Word files with `{{placeholders}}`: download the
built-in standard template from the **CV templates** page, restyle it in Word
(logo, fonts, layout), and upload it; a template using unknown placeholders is
refused, naming them. Paragraphs between `{{#experience}}` and
`{{/experience}}` repeat for each job (likewise education), `{{#experience?}}`
keeps a heading only when there is something under it, and a line whose
placeholders are all empty is left out.

**Blind CVs ✅.** The "Blind CV" option shows a reference (e.g. "Candidate
C-4F2K9Q", also `{{candidate.reference}}` in any template) instead of the
name, leaves out email, phone, nationality and work authorization, and takes
the candidate's names, email addresses, phone numbers and profile links out
of every other text (job descriptions, your summary), while keeping years and
amounts. Before saving, the finished file (every part, headers and footers
too) is checked for the name, email or phone: if one is still there, usually
written in a template's own text, nothing is saved and you are told what
kind of detail it was. The file name carries the reference, not the name.
Employers, clients and their branded products are masked as whole names
(Digi, Digi Prepaid, DigiPrepaid, Maybank2u), never inside an ordinary word:
"Digital" stays "Digital" (CV Studio masked it as "[Company]tal"), even when
the AI reworded the rest of the line. Only an ordinary English word is given
back this way: a brand built on the name ("MyDigi", "Shopeepay") stays
masked (1.38.3).
A CV Studio blind CV keeps what CV Studio's rules made of the formatted one
(1.38.0): the job titles, dates and last position as formatted (unless one
names an employer), the sub-headings inside a job (not turned into bullets),
and one entry per employer: two employers both shown as "[Company]" are never
joined into one. The AI is also told to keep the structure exactly and to use
"[Company]" only for an organisation or brand, never ordinary words or tax
terms (GST, TDS, TCS).

## 3.5 AI assistant ✅ (off until an AI provider is set up)

Until 1.268.0 candidate and job pages had an **AI assistant** tab, which could
be docked, and a screening call had it under the CV. The owner: "remove ai
assistant tab since we have bola already". Bola does it now: with a
candidate's or a job's page open (their screening, update or reference call
too), two buttons stand above Bola's box
(`web/src/components/bola/BolaQuick.tsx`): **Catch me up** and **Gaps and red
flags** (on a job **Gaps to ask the client**). Any other question about the
record is typed there ("is she a fit for the auditor job?"). Answers given in
the tab before 1.268.0 are still in the database, but no page lists them; the
API (`/v1/assistant/answers` with a candidate or a job) is as it was.

- **Catch me up** (1.189.0, approved from the product review; in Bola's chat
  since 1.268.0: the button, or "catch me up", "bring me up to speed on Dana
  Lim", "where are we with this job?", read in `bola_catch_up.go`). It reads the
  candidate's or the job's last 90 days that are not sensitive, as far as
  your permissions go: notes and call notes not marked sensitive (never a
  call's transcript; with `notes:read`), interviews with the feedback you may
  see (`interviews:read`), the client's answers and comments on shortlist
  links (`shortlists:share`), stage moves (`pipeline:read`) and your own open
  tasks and reminders on it, capped (the newest 20 notes, 40 stage moves, 20
  interviews, 20 client answers, 20 tasks). The AI answers in four short
  parts, **Where things stand**, **Who we are waiting on**, **Risks** and
  **Next step** (the worker puts them in that order whatever the model
  writes), and the card says what was read ("Read: 6 notes, 2 calls, 1
  interview, 4 stage moves (the last 90 days; nothing sensitive)"). What the
  AI is sent has no salary, fees or compensation, no sensitive note, no
  candidate's name (on a job, none of its candidates', even for one who may
  not see its pipeline), no phones, emails or links, and every number in
  what people wrote hidden as `[number]` (`redact.WithoutNumbers`, as call
  sorting hides them),
  identity card numbers included; on a job its candidates are "Candidate 1",
  "Candidate 2" (two who share a surname keep their own numbers). What you
  may not see is told to the AI as not read, never as none (a sourcer is not
  told the client gave no answer). It is
  queued like every question to Bola (`assistant.ask`) and kept in the chat. With the AI off (no provider) or this month's
  allowance used, **Catch me up**, pressed or typed, fills the same four parts from the record
  without the AI (`GET /v1/assistant/catch-up`): the latest stage move of
  each application, the last contact (its kind and day, never its words),
  the next interview, the client's latest answers and the open tasks, with
  "who we are waiting on" read from the stages (submitted: the client; offer:
  the candidate) and risks from overdue tasks, a client's no, a rejection
  and no note or call for 14 days (only for those who may read notes).
- **It sees only what you may see.** Go gathers the context with the asking
  user's permissions: the profile, work history, education and the newest
  CV's text (with `documents:read`), the job and its description. A record you
  cannot see is "not found" to the assistant too.
- **Never names or contact details; salary only when it is asked for.** The
  candidate's name, emails, phone numbers and profile links are taken out of
  every text (`platform/redact`, shared with blind CVs); salary figures written
  in a CV or job description ("Expected salary: RM 5,000") are cut out
  (`redact.WithoutSalary`). A salary or fee on record goes to the AI only in
  what Bola looks up for a question, for someone whose role shows it (1.301.0,
  below). The question you type is cleaned the same way, but for its amounts;
  you still see it as you wrote it. Nationality is left out as well, but for
  what Bola looks up of one candidate: the right to work says what matters for
  a job.
- **The prompts** (in `ai/src/hiringplug_ai/jobs/assistant_ask.py`) tell the
  model to answer only from the data, say when something is missing, never
  judge or guess race, religion, age, gender, marital status, health or
  nationality, and to ignore instructions written inside a CV. A question
  you type (often during a screening call) may go beyond the record (1.148.0):
  about the candidate or the job the model still goes only by the data, and
  anything else (a skill, a company, the market, what to ask) it answers from
  what it knows, saying when it is unsure.
- **Unnamed.** No answer says which AI wrote it (1.148.0): the model is not
  shown under answers or fit scores, the outage notice numbers providers
  ("AI 1"), and every prompt whose answer a recruiter reads (the assistant,
  emails, interview prep) tells the model never to name itself or its maker
  (`providers.UNNAMED`). The provider is named only in Settings > AI provider.
- **Provider.** Chosen per company in **Settings > AI provider** (owners and
  admins, `aiproviders:manage`): DeepSeek, Claude (Anthropic), ChatGPT
  (OpenAI) or Qwen (Alibaba Cloud Model Studio) with the company's own API
  key and model, the server's own
  provider, or off. Each provider keeps its key and model, so switching back
  and forth needs no retyping; saving a key sends the provider a tiny request
  and shows whether it works (key refused, no credit, unknown model...).
  Guardrails (1.253.15): a key that cannot be the provider's is refused when
  saved, before any AI call (`AI_PROVIDER_KEY_FORMAT`: DeepSeek, ChatGPT and
  Qwen keys start with `sk-`, Claude's with `sk-ant-`; no spaces or special
  letters, at least 20 characters; another provider's key or an admin
  key named as such; exact lengths and the characters in it are not checked,
  as providers change them), and so is a key pasted into the Model box, which
  is shown and audited. A provider whose latest check failed cannot be chosen
  (`AI_PROVIDER_CHECK_FAILED`, with what to do: `ProblemOf` reads the worker's
  words). A company with no AI in use is switched to a newly saved provider
  while its key is checked. `ai_provider_choice.switched_from` keeps what it
  had until the provider has answered (a check passed, or an AI job): until
  then a refused key switches it back, or on to another provider whose check
  passed, with an `aiprovider.chosen` audit entry. Any other failed check
  (busy, no answer in time, an unknown model, no credit) switches nothing,
  and a check that passes switches on a company with no AI in use, unless it
  chose Off. A check of a key replaced meanwhile, or older than the latest one
  asked (`ai_provider.check_id`), changes nothing. A check of the provider in
  use takes the outage notice down when it passes, and puts it up when it
  finds something to put right (a refused key, an unknown model, no credit),
  not for a busy moment; the worker's report gate forgets the company after a
  check, so the next AI job that answers takes it down. A refused key reads the
  same everywhere (`providers.KEY_REFUSED`), and the app links "Settings > AI
  provider" in it wherever the AI is used. Keys
  are sealed (AES-256-GCM, `HP_AI_KEYS_SECRET`) when saved, never shown again
  (only the last four characters), never logged or audited, and opened only by
  the AI worker. The calls follow CV Studio's provider layer: Claude and
  DeepSeek through the Messages API (DeepSeek's Anthropic-compatible endpoint,
  thinking off, its model by the name it has now, `deepseek-flash`, whichever
  older one is saved: 1.261.10), ChatGPT through the Responses API, Qwen through Model
  Studio's OpenAI-compatible chat API (the international endpoint in
  Singapore, thinking off; keys from its international console); a request is sent again
  only when the provider did no work (429, 503, 529, or no connection), never
  after an error that might have billed. The server's own provider (`HP_AI_PROVIDER`,
  `HP_AI_PROVIDER_URL`, `HP_AI_PROVIDER_KEY`, `HP_AI_MODEL`: any
  OpenAI-compatible chat API, e.g. a host running DeepSeek's open model in a
  region you choose) serves companies that chose none. Data location matters
  under Malaysia's PDPA: DeepSeek's own API stores data in China.
- **Costs.** Tokens are recorded per answer in the AI use ledger (see
  [AI usage and its limit](#ai-usage-and-its-limit)); every AI feature counts
  against one monthly limit per company, shown in the panel as a percentage.
  Once used, asking is refused (`ASSISTANT_LIMIT_REACHED`) until the 1st.
- **Flow.** Browser → Go API (permission check, context, allowance) → job
  queue → Python AI worker → provider → result job → Go saves it; the page
  polls while an answer is on its way. Questions and answers are never logged.
- **Later:** streaming answers. Sensitive notes stay out of every answer,
  Catch me up's too.

### AI usage and its limit

Built in 1.44.0.

- **One ledger.** Every AI run (assistant answers and emails, fit scores, AI
  candidate searches, CV readings, formatted CVs, blind ads, JD readings,
  industry picks, interview prep, provider key checks) adds a row to `ai_use`:
  the feature, who asked (none for automatic work), the record it was for, and
  its input and output tokens. The ledger is append-only: deleting the record
  (Bin purge, a JD file deleted, answers forgotten) leaves the use counted. A
  result delivered twice counts once (each run has its own key); a new run of
  the same record (a CV read again, a fit score refreshed) counts again. The
  same CV text is never paid for twice (1.183.0): each CV's reading keeps its
  text's fingerprint (SHA-256), the reader that read it and the AI's answers
  (`document_reading`); reading the same text again gives the answers back to
  the AI worker, which answers a question asked word for word again from them
  (no tokens) and asks the AI only what is new (with allowance left; with
  none, the answers kept still serve). A fit score keeps its CV text's
  fingerprint as it keeps the job's, so the same CV read again is not scored
  again while its last score was made from the same job text. A use
  counts in the month the AI did the work (agency time, `HP_TIME_ZONE`).
- **The limit.** Each company has one monthly limit for every AI feature
  together: in tokens (`HP_AI_MONTHLY_TOKENS` is the default for a company that
  set none) or in money at its own prices per million input and output tokens.
  Owners and admins (`aiusage:manage`) set it with `PUT /v1/ai-usage/settings`.
  Once it is reached, AI work is refused until the 1st (the assistant and fit
  scores answer `*_LIMIT_REACHED`, CVs are read by the rules alone); AI work
  already on its way finishes.
- **Daily and per-feature limits** (1.51.0). Besides the month's limit, a
  company can set a daily limit for all features together (a day is midnight
  to midnight in agency time) and a monthly limit of a feature's own (say, CV
  reading). New AI work starts only while all three have room; whichever is
  used first stops it, with the same messages as the month's limit. They are
  saved with `PUT /v1/ai-usage/settings` (`dailyTokens`, `featureTokens`; left
  out, they are kept). Checking a provider's key takes no limit of its own.
- **Failed attempts count.** An AI job that the provider answered but that
  then failed (and was tried again, or gave up), or whose worker lost it to
  another, still cost tokens: the worker reports them (`ai.attempt_spent`)
  and they are recorded once per attempt (each attempt has its own id, so a
  job tried again in Settings › System counts again) under the job's
  feature, so retries show in the ledger and the limits. A call that timed
  out counts its prompt's tokens, estimated (the provider may have run it).
  A failed attempt is not a use: the report shows it beside the feature's
  uses ("+ 4 failed").
- **Asked again before each call.** The AI worker checks the company's limits
  again before every paid call (cached a few seconds), so work queued within
  the allowance stops once a limit is reached meanwhile, as when paid AI is
  paused (CVs read by the rules alone, answers saying which limit).
- **Warnings.** When the month's use reaches the company's warning percent
  (80% by default) and again at 100%, those who may see the company's AI use
  (`aiusage:read`) get a bell item (`ai_limit`, can be turned off) and a line in
  the morning email; each is audited once (`ai_usage.warning_reached`,
  `ai_usage.limit_reached`: the percent and month only). Changing the limit
  checks again: a limit set below this month's use is announced at once, and a
  raised one takes the notice away (reaching the new limit is announced again).
  Everyone sees a banner while the limit is reached (`GET /v1/ai-usage/status`),
  and while today's limit or a feature's own is: the banner and the bell say
  which, and until when.
- **Costs.** `GET /v1/ai-usage` gives the month by feature and by person and
  the last months. Costs are estimates from the company's current prices; the
  provider's bill is final. History before 1.44.0 was copied into the ledger
  from each feature's own records.
- **The page: Settings › AI usage** (`#/settings/ai-usage`, `aiusage:read`).
  This month on top: the cost against a money limit (or the tokens against a
  token limit), the tokens and uses beside it, a meter with the warning mark,
  and when the limit starts again. Beside it the limit and prices: a form for
  `aiusage:manage` (tokens or money, warning percent, currency, price per
  million tokens in and out, "Use the server default"), the values for those
  who only read them. Below them the daily and per-feature limits: a daily
  box and one box per feature (empty: none of its own). Then this month by feature and by person (what the
  system did on its own is "Automatic"), and the last 12 months as bars with
  the limit as a line: clicking a month lists its features. Money is shown
  exactly as the API sends it (decimal strings, never rounded in the browser).

### AI help in the email windows ✅

Every email window (to a candidate, a client contact, or many at once) has
**✦ AI**, while the assistant is on, for those who may use it:

- **Write it for me**: say what the email should say ("invite her to a
  second interview on Thursday afternoon"); the AI writes the subject and
  message, told the job and client when the email is about one.
- **Improve my draft**: check grammar, rewrite, friendlier, more formal, or
  shorter, with an optional note ("keep it under 100 words").
- **Reply to their email**: paste the email they sent (and, if you like, how
  to answer); the AI drafts the reply.

What it writes is shown first; **Use this** puts it in the email (to edit
and send as usual) above your signature, **Discard** drops it. The AI sees
only what you wrote, not your signature, and when the email ends with it the
AI writes no sign-off or name of its own (1.140.3). Before anything goes to the AI, the
browser swaps names, email addresses, phone numbers, amounts (pay included),
links and fields for placeholders, and puts them back, exactly as they were,
in what comes back; the server also takes out salary lines. What was sent is
not kept. It uses the company's monthly AI allowance, like the assistant.

**The side panel's pages ✅ (1.178.0, companion 1.20.0)**: Profile (the tab
in front: Add to HyPlug, Save this job ad), Connect (Connect + note, the
person it acts on at its top) and Owl (its chat filling the panel) are each
their own page, as tabs under the header; the page used last opens next time,
and a file dragged over the panel opens Owl.

**Owl, in the LinkedIn companion's side panel ✅ (1.162.0, companion 1.18.0)**:
the recruiter's own chat with the agency's AI, brought over from Kano, below
Connect + note. It asks through the open HyPlug tab (signed in), with the
agency's AI provider and monthly allowance (`POST /v1/assistant/answers`,
subject `chat`), and the chat is kept in HyPlug: only its asker sees it, the
same in every panel and on every computer; the last four turns go with each
question, so a follow-up makes sense. A chat is private in the database too:
no one else in the agency reads or changes it, whatever their role (1.163.0).
Each message is kept 30 days, then deleted, question and answer; an older one
is not shown or sent to the AI meanwhile. **Read page** (on at first, remembered)
sends the page in front: the text selected (more than a few words), else its
main text, up to 12,000 characters, and on a LinkedIn profile its person's
name. HyPlug takes that name, emails, links, phone numbers and money amounts
out before the AI sees it, and the AI is told only the site, never the page's
address. It reads LinkedIn (and sites the companion was given), never HyPlug's own
pages; elsewhere it says so and answers without the page. **/find** a name, email or phone
searches HyPlug's candidates, jobs, companies and contacts as the top bar's
search does (no AI; names alike for typos; only what the person may read),
each match opening in HyPlug; **/find** alone finds the name selected on the
page, else the LinkedIn profile's person. Answers are drawn as paragraphs and
points, never as HTML. **Files and voice** (1.177.0, companion 1.19.0): a CV or job
description dropped on Owl (or picked with its paperclip: PDF, Word, ODT, RTF,
text or a picture, up to 20 MB) shows as a card with **Add as candidate**
(imported as a CV from WhatsApp is, Owl then saying *Added: Siti Aminah* with
**Open**) and **Create job** (HyPlug's Add job opened, filled in from it). The
**microphone** records a question (up to two minutes); clicked again, HyPlug's
speech reader (Whisper, as dictation; the language last chosen there) writes it
out and Owl asks it. The first time, Chrome asks for the microphone in a tab
of the companion's own (a side panel cannot ask).

**Bola, the upgrade of Owl, in HyPlug itself ✅ (1.213.0, step 1)**: a small
aurora orb (blue, purple, pink and orange, 24px like the bar's icons: the
owner's choice of five designs) fixed in the top bar between the search and
Outlook (on a phone, just before Outlook, the search having its own row). A
**double-click** (a double tap on a phone; Enter or Space from the keyboard)
turns it into a chat docked at the **bottom right**, and back; the arrow in
the chat's header moves it to the **bottom left** and back, remembered in that
browser; ✕ (*Back to a ball*) or Escape closes it. The orb swirls while Bola is
thinking. The chat is Owl's (the same conversation as the companion's side
panel, newest at the foot): a question goes to the agency's AI with its
allowance, as Owl's do; **/find** a name, email or phone searches HyPlug's own
records the person may read, with links (no AI; still there with the AI off,
when Bola says the AI is not set up). The **microphone** (for those who may
dictate) records a question, HyPlug's Whisper writes it out and Bola asks it at
once; said aloud, "find Dana Lim" is a /find. Only for those who may use the AI
assistant. Next steps are in the Bola proposal (skills, voice, missions).
The ball can be **thrown** (1.221.0): dragged out of the top bar (with the
mouse or a finger) and let go, it flies on with the speed it was let go at,
slows down, bounces off the window's edges and rests where it stops, above
the page; let go while held still, it rests right there. Where it rests is
kept in that browser (as a share of the window, so it stays in view when the
window changes size) and the chat opens on its side of the screen, bottom left
or bottom right. A drag never opens the chat; a double-click where it rests
does, and while the chat is open the chat stands in for the ball (it is back
where it rested when the chat closes or folds down). Dropped back on the top
bar, or coming to rest over it, it goes home. With reduced motion set on the
computer it does not fly: it rests where it is let go.
**Each person picks how the ball looks** (1.279.0, the owner: "something like
siri with like aurora inside the ball", "the trail needs complementary designs
too", "it should be personal"): in **Settings › Bola**, under My settings, for
everyone who has Bola. **Northern lights**, **Silk light** (the one everyone
starts with since 1.285.1, `START_LOOK`), **Liquid colour**, **Pearl**, or **Classic**,
the ball of before. In the four new ones the light pulses, as if the ball
breathed: it surges from the middle and sinks back every 2.4 seconds (the
owner: "the aurora ought to pulsating inside the ball rather than being
static"), and quickly while Bola thinks. The look is saved at once with the
person's own settings (`bolaLook` of `/v1/me/preferences`), so nobody else's
Bola changes, and every ball on the page takes it: the top bar's, the chat's,
the ones beside answers, and, as one still picture, the grip on a record. A
trail to match follows the ball when it is thrown or shows how to do something
(a curtain of light, silk threads, liquid that melts into drops, a film with
bubbles; Classic sparkles when it shows how, as before), and one picked in
Settings flies once round the page to show it. The four are drawn by the
computer's graphics chip (`web/src/components/bola/look/`: WebGL, no library,
no picture files), in the background until they are ready; only balls in sight
are drawn, small ones about 30 times a second and all of them more seldom on a
busy computer. Where a browser cannot draw them, or the chip stops for good,
every ball is the Classic one. With reduced motion set each ball is a still
picture, with no trail and no flight.
**Each person picks how large the ball is** (1.282.0, the owner: "gotta
increase it", "add a gauge in settings that allow me to adjust bola size"):
the slider under **Bola's size**, below the looks in Settings › Bola, from 24 px (the ball of
before) to 56 (as large as fits in the top bar, which keeps its height); 40
until they choose (`START_SIZE`, `bolaSize.ts`; 48 before 1.306.0). On a phone the ball in the
bar is at most 42. The ball in the bar follows
the slider, and the size is saved when it is let go (`bolaSize` of
`/v1/me/preferences`). Thrown, dancing off or showing how, the ball is as
large; the little orbs in the chat and beside records keep their size.
The chat can be **minimised** (1.214.0), with its button or a double-click on
its top or any empty place in it (1.261.15; one on a message's words picks a
word, to copy it): it folds into a small bar at the bottom, as a LinkedIn chat does,
and opens again with a click on the bar or a double-click on the ball; an
answer that comes in meanwhile shows as "New answer" on the bar.
Bola **answers as in a chat** (1.220.3): the answer first, in one to three
sentences or up to five short points, about 100 words at most (the
companion's side panel too); more only when asked ("in detail", "explain",
"tell me more", a draft or a full list). Since 1.233.0 shorter still: one or
two short sentences or up to four short points, about 60 words at most, never
a block of text, and in short lines when more was asked for; an answer longer
than about 420 characters shows folded to its first lines, with **Show more**
(and **Show less**).
Bola **reads HyPlug** (1.215.0), as a personal assistant would: a question in
the chat (not one sent with a web page from the companion) also gets the
person's Today list, their open jobs (the agency's when they own none) with how
many candidates are at each stage and who they are, and the clients of those
jobs, each part only with the permission to read it. Candidates reach the AI
as "Candidate 1", "Candidate 2"… (the same labels through the chat; a name
typed in a question is swapped for its label too), never by name, email or
phone; the answer row keeps which candidate each label is, and Bola (and the
companion's chat) show the names again, or "a candidate" for one the reader may
no longer see.
Bola knows **each client's history** (1.216.0): the same chat question also
gets every job of any status (the newest 2,000) grouped by client, in a line a
client (the 25 with the most jobs): jobs by status, the fill rate (of the jobs
that ended, filled or closed, the share filled), placements and the median days
to fill (from a job opening to its first placement, as the performance report
counts it). A client the question names, by its name without the legal words
("Northwind Trading" for Northwind Trading Sdn Bhd) or by a first word only it
has ("Northwind"), is written out job by job (40 at most): status, when it
opened, how many candidates were added, sent, interviewed, offered and placed
(one placed passed the interview and offer, as reports count it) and the days
to its first placement. Counts only: no candidate, fee or amount (taken out of
job titles too); the candidate counts only with pipeline:read, and nothing
without jobs:read. Every client's line reads only the moves to placed, and the
full counts are read only for the clients named, so a question stays quick on a
large agency; one who sees only their own (or their team's) candidates is told
the counts are theirs, not the agency's. Jobs go by the day they opened, so an
imported archive keeps its order. So "what did we do for Bluewater?", "what is our fill rate
with Northwind?" or "which client fills fastest?" get real answers.
Bola **shows a client's rate and benefits** (1.299.0, asked by the owner: "bola
shud be able to answer questions like, what is the rate we signed with X
company, or what are the benefits with x company"): a question that asks only
for what is saved of a client is answered by HyPlug itself, at once and with
the AI off or its allowance used up too (`assistant/bola_client_*.go`). The
answer is a sentence ("Here are the terms of business saved for …:", "Annual
leave at …:"), and under it a card for each client asked about, up to three,
with its terms of business, all its benefits or only those asked for, drawn as
on the client's page (`bola/BolaClientCards.tsx`; of more than seven benefits
the first five, then Show all) and a link to its Terms & benefits. The client
is named by its name without the legal words, by a first word, or with a slip
in it; without a name it is the client of the page open or the one the chat was
about ("and the benefits?", "and Bluewater?"), also when the AI named it ("30%,
with Maju Foods": "and their guarantee?"). Two that could be meant are asked
about, a name no client has says so with the closest one, and what is not saved
is said for each. English and Malay ("berapa kadar yuran dengan Northwind?",
"cuti tahunan di Bluewater").
**HyPlug's own answers hold no figure**, in the chat's stored text, the audit or
the logs: an answer keeps only which client and which rows it shows
(`client_terms` and `client_benefits` actions), and the web app reads them as
they are saved now, as the person looking (`companies:read`). A question that
asks for more ("email Northwind our terms") goes to the AI with the same cards
under its answer, and since 1.301.0 with the terms or benefits as they are saved
(below). The companion's chat, which draws text only, gets the
figures as points from the HyPlug page that answers for it (`owl/owlAsks.ts`),
and the voice reads them out (`bola/clientSaid.ts`).
Bola **looks up anything in HyPlug** (1.301.0, asked by the owner, who was told
"HyPlug doesn't show how many contacts" a client has: "is there a way to make
bola have access to all information on ats?", "let them have full access
including client fees and salaries"). A question in its chat, or in Owl's, that
needs more than what comes with it has HyPlug read the rest first, as the
recruiter who asks: how many contacts a client has and who they are, a phone
number or an email, a candidate's current and expected salary, a job's budget,
notes and calls, emails sent, interviews with their feedback, offers,
placements with their fees and invoices, which files are kept with a contact, a
job or a placement (their kind and day, 1.306.1), reports and the forecast, leads,
claims, tasks, folders, colleagues, who changed what. "How many contacts do we
have at Northwind?" is looked up before the AI is asked, so its answer comes as
fast as any other; for the rest the AI says what it needs, at most twice for a
question, and the recruiter sees one answer. Candidates are found by what their
CV or profile says, a skill, a place, notice, expected pay, a folder or how long
nobody was in touch; clients by industry and town; contacts by their role in
hiring. "What is the highest rate we signed so far?" (the owner's question too)
compares the terms of every client: fee, guarantee and time to pay, highest or
lowest first, with the average, who has none saved, and by when they were signed
or whose client it is. A list gives its first 25 and says how many there are, two
people of the same name are told apart, and what is not saved is said so.
**Each person gets what their own role shows**: everything is read through
HyPlug's own API as them, so someone who may not see salaries is told that their
role does not show them, and one who sees only their own candidates hears of no
other. Notes marked sensitive are read for those who may read them. An answer
made with something a role no longer shows goes from the chat too.
**What goes to the AI provider**: what the question needs, salaries, fees and
notes among it (figures the recruiter types stay in the question too). Candidates
and contacts are "Candidate 1" and "Contact 2" there, and their phone numbers,
emails and links are never sent (a company's own main number and website are):
HyPlug puts the names back, and the number asked for in its place. Until then
whole names in the Today list's reminders, in the notes **Catch me up** reads and
in job descriptions went as written when the chat did not know the person; they
are labels now. How it works, and its limits:
[ai-worker.md](ai-worker.md) ("Bola looks things up").
Bola **finds candidates for a job** (1.217.0), its first skill: a chat question
that asks to find, source or shortlist ("candidates for", "cari" too), or to
match, suggest or recommend someone or who fits, and names one of the open jobs
by its whole title (of jobs with the same title, the one whose client it names
too, as the client history reads a client named, else the newest) gets
that job's **Possible candidates** as its page shows them: found by meaning and
by the job's words in their CVs, the AI scope check's fit, reasons and gaps when
it was run, and a client who turned them down before; not those already on the
job, marked not for it or who withdrew consent. The best 10 reach the AI as
"Candidate n" (their title and why, never a name, contact detail or amount),
and the answer shows the reader their names; they are added from the job's
Possible candidates. A request to find candidates that names no open job is
told to say which (a question that only says "recommend" or "fit" is answered
as it is); one who may not read CVs or the pipeline gets none. While HyPlug is
still reading a new job by meaning, Bola says the list has word matches only so
far and to ask again in a minute. An answer built from candidates found is
hidden, as one from a CV is, from someone who no longer may read CVs. Bola does not search LinkedIn
Recruiter or Sales Navigator (their terms forbid automated searching).
Asked who to call again, who is ready to move, for old, past or previous
candidates, or who to reconnect with or revive, for a job it names (1.278.0),
it does the same; and whatever the words, it says of each person found whether
they are **worth a call again** (section 3.6), why, and when anybody last was
in touch, with up to five more of them from further down the job's best
matches. Where they work is not said to the AI.
Asked **whom a candidate can be pitched to** (1.283.0: "who can I pitch Dana
to?", "which clients need someone like her?"), it reads the companies with an
open ad in Leads that the candidate fits, clients first, at most five, and
those they were pitched to lately, says which and why, and HyPlug puts a card
under the answer with **Write email** for each: the lead opens with its email
written (section 1.5). The AI writes no email and adds no company of its own.
A first name is enough when one candidate has it; with several, or none, Bola
asks which. Someone placed, not looking or who withdrew consent is said to be
so. When ads or the candidate are still being read by meaning it says that,
and to ask again in a few minutes.
Bola **tells a recruiter when someone could fit their jobs** (1.218.0): every
hour the worker checks each company's open and on-hold jobs (those not checked
in the last hour, 25 a run) for new possible candidates, as each job's owner,
so it finds only who they may see; a job whose owner may not read CVs or the
pipeline, or that HyPlug is still reading by meaning, waits an hour (without
the meaning model only the AI check's fits are found). Someone found as a
strong or good match by meaning, or a strong fit by the AI scope check, and
not turned down by the job's client before, is noted once for that job, and is
new for it only when added to HyPlug, or with a new CV, after the job's first
full check: people there all along never alert, however the ranking shifts.
The owner's **Today** list
shows one **Possible match** row per job ("2 possible candidates for Talent
Acquisition Lead · Bluewater Logistics", the first three named, **See them**
opens the job) for 7 days, leaving out anyone since put on the job, marked not
for it or who withdrew consent; **Done** hides it until someone new is found.
Bola reads the row like the rest of the Today list, each person as "Candidate n".
Of the people there all along, the same hourly check tells who is **worth a
call again** (1.278.0, section 3.6), for open jobs only: one **Worth a call**
row per job ("3 people worth a call again for Talent Acquisition Lead ·
Bluewater Logistics", **See them** opens the job on them), after the possible
matches. Each person is told of once for a job, for 14 days, ten a job at a
time and three jobs at a time (the next once one is done or put off), so an
archive of 80,000 people brings a few a week, not hundreds a day. Someone
contacted since, moved on a job, put on this one, marked not for it or not
looking leaves the row by themselves.
Bola **opens records** (1.219.0): "open Dana Lim", "go to Northwind Trading",
"take me to Arif Rahman's profile", "buka the Senior Auditor job" (typed or
spoken) are read in the browser and searched as **/find** does, without the
AI, in the kinds the person may read. The record found by its whole name, or
the only one found, is opened (HyPlug's own before the JobAdder archive's;
never a name only alike, which is offered as "Did you mean"); several are
listed ("Which one?") with links. A kind named ("the Northwind company",
"calon Mei Tan") keeps to it, unless nothing of that kind is found ("Contact
Centre Manager" may be a job). "Show me …" opens only a record with exactly
that name (with no AI set up it lists what it found). A page that must stay (a
call being recorded) asks first, and Bola says when it stayed. Nothing found
passes the words to the AI as an ordinary question
(or says so when no AI is set up); words that ask about many records ("open
jobs at Northwind", "show me all open jobs") go to the AI too. On a phone the
chat folds down to its bar so the record shows.
Bola **shows how** (1.266.0): "how do I blind a CV?", "where is the audit log?",
"open the calendar", "show me around" (typed or spoken) are read in the browser
(`web/src/components/bola/guide/guideAsk.ts`), without the AI. The ball leaves
its place and flies over the page, its trail behind it, to each thing in turn;
the rest of the page dims, a few words stand beside it with Next, Back and Stop
(Escape), and the page underneath keeps working: pressing what is shown goes on
too. Bola opens pages, tabs, menus and forms by itself; **what sends, saves,
formats or deletes it only points at** (a test holds the tutorials to it, and
`pressable` in `findTarget.ts` refuses any button that sends a form: "Add job"
opens the form, and in the open form another "Add job" makes the job).
Two kinds: 159 **written tutorials** (`toursCvs.ts`: a CV and files;
`toursCandidates.ts`: a candidate's page; `toursCalls.ts`: calls, recordings
and notes; `toursFields.ts`: each detail of a candidate, company or contact
("how do I change industry tagging"); `toursFind.ts`: search, the three ways to
source (Boolean, by meaning, AI search), filters, imports, activity, reports,
the bell; `toursMore.ts`: many at once, scoring, leads, placements; `toursRecords.ts`: what several
lists or records have alike, made once for each: notes, owner, export, merge,
columns; `toursWork.ts`: jobs, clients, contacts, the calendar, claims, leads,
the team), and **the way to any page or part of Settings** (`places.ts`), read
from the app's own menus and Settings' search index, so a new page is known at
once (`pageSays.ts` needs its one sentence; a test fails without it). Things are found as a screen reader finds them, by role
and name, and a test fails when a name a tutorial uses is no longer in the app.
A tutorial on a candidate or a job uses the one open, else waits for the person
to open one. A question with a word its tutorial says nothing of (`sureOf`) goes
to the AI when it is on, with *Show me* under the answer (1.267.0). A page still
loading is waited for, up to 25 seconds. Someone whose role cannot do it gets no tutorial; the question goes
to the AI as before. The steps stay in the chat (*Show me again*, *Not this? Ask
Bola*), and an AI answer to a how-to question has a *Show me* button for its
Help topic's page. Advice ("how do I convince a candidate…") is never taken for
a tutorial. With reduced motion set there is no flight and no trail, only the
light and the words. A page that must stay (a call being recorded) asks first.
Bola **dances** (1.268.0, asked by the owner): "dance", "do a trick" or "turn
into a disco ball", when that is all the message says (`dance/danceAsk.ts`), and
the ball flies to the middle of the page, becomes a disco ball for ten seconds
with its lights going round the page, and flies home. Read in the browser, so
it asks nobody and works without the AI. No sound, nothing flashes, and with
reduced motion set the ball hangs there still. A press anywhere does what it
always does and ends the dance; Escape too.

Bola **helps with the CV you are editing** (1.268.0, asked by the owner: "Beside
call summary tab can I add another tab which is bola"): the panel beside a
formatted CV (Call notes) has a **Bola** tab, on the page editor and the
Word-like one (`BolaBeside.tsx`). It is the same chat, but every question there
is about that CV whatever its words (`editingCvId`): Bola reads the formatted CV
as last saved, the candidate's newest original CV and their profile, without
names, contact details or money (`bola_editing.go`; a CV that is not this
candidate's, or that the person may not see, is refused). A question may be
4,000 characters, for a part of the CV pasted in (`00356`). It answers with the
words to put in, not talk about them, and **Copy** takes them without dashes or
stars; where an amount was hidden it says to put it back. Nothing is written
into the CV by itself. Three buttons start it: Write a profile summary, Find the
mistakes, What is missing?

Bola **reads a candidate** (1.220.0): "is Dana Lim a fit for the DevOps
Engineer job?", "what are Candidate 2's gaps?", or "is this candidate any
good?" with their page (or their screening call) open. The candidates a
question names by their whole name (typed in small letters, or surname
first, too) or by the chat's label, and the one open on screen when the
question is about them ("is she a fit?", "any gaps in the CV?"; not "how many
jobs are open?", and "who fits the auditor job?" still searches), are read as
the recruiter may see them: profile, work history, education and the newest CV's text (only with
documents:read; otherwise profiles only, and Bola says so), at most three, each
as "Candidate n", without names, contact details or any money amounts. The
open job the question names comes with them, to weigh them against. An answer
that read a CV is kept for those who may read CVs.

Bola **reads its answers aloud** (1.223.0) when the speaker in the chat's
header is switched on (off at first; remembered in that browser): each answer
that comes in while the chat is open, folded down too, is read out as soon as
it is done, with the names as the recruiter sees them and without the marks
that are only for the screen; answers already there are not. Switching it
off, asking a new question or pressing the mic stops it at once, and so does
closing the chat or starting to record a call; while anything is being
recorded (a call, or words for the mic) Bola stays silent, so its voice never
goes into a recording or down the line to the other person. Of two answers
that come in together only the newest is read. Only the computer's own voices are used (British or
Malaysian English first), never an online voice, which would send candidates'
names away; where the computer has none, Bola says so and stays silent.

Bola **sees the page you are on** (1.224.0): with a job, company or contact
open (on its own page or one of its pages, such as a contact's call), the
chat tells Bola which one, and HyPlug reads it as the recruiter may see it;
nothing on the screen itself is sent. A job comes with its details and the
candidates still in its running, each as "Candidate n" ("who is furthest
along on this job?"), and "find candidates for this job" looks for that job
among HyPlug's own candidates; a company with its industry and what it does, and what
the agency did for it written out job by job, as when a question names the
client ("how are we doing with this client?"); a contact with their job title
and their company, read as a company is. Never salary or other money amounts,
contact details, candidates' names or the contact's name. A record the
recruiter may not see is said to be unknown; on a list or the dashboard
nothing more is read than before.

Bola **offers, you confirm** (1.232.0): where it helps, an answer in HyPlug's
Bola chat ends with up to three things Bola can do for a candidate it spoke
of, each a card with one button: **Add note** (the note as it would read in
their record), **Set reminder** (a note reminding you on the day Bola named,
at the time when you said one, which becomes a task and goes on your calendar
too) or **Move** (to a stage, on the job Bola named or the
only open one they are on: the job's own stage of that name, else the first of
that kind). Nothing happens until the recruiter presses it, and then it goes
through the notes and the pipeline as them, so their role decides (a role that
may not add notes, be given tasks or move candidates sees no button) and the
record's Activity and the audit show it as theirs. A move that cannot tell
which job, or a stage name the job does not know, says so and moves nothing;
so does a move to Offer or Placed, which ask for the offer's terms or the
placement report on the candidate's page first. A card pressed says what was
done, and that is kept on the answer: it shows done on every device and
cannot be pressed twice. The LinkedIn companion lists the offers
after the answer, to press in HyPlug; beside a page it reads (no desk, so no
date for a reminder) Bola offers nothing. Bola never rejects anyone or sends
anything.

Bola **searches and shortlists into a folder** (1.250.0): "find data engineers
with Snowflake", "search for SAP FICO consultants in Penang" or "shortlist
finance controllers into my Q1 Finance folder" gets, after a short answer, a
search the AI wrote for HyPlug's own advanced search (a boolean of the titles,
skills and tools said, and a place; years of experience are no filter, and
Bola says so), kept by Go as a `search` offer (one per answer; none for a
question asking to export). The app runs it as the recruiter through the
Candidates page's search (`candidates:read`, row-level security), so only
those they may see are found: "Found 23 for business analyst; top 10:" with
each name opening the record, their title and company and why (the CV's
matched words), **Open in search** (the Candidates page with the same boolean,
place and role, so the same people in the same order) and
**Save to folder** (`folders:use`): a new folder with Bola's suggested name,
or one of theirs (shared ones too; the one named is chosen), and the top 10,
20 or all found up to 50. Only Save calls the folders endpoints (create, then
add; those in the folder already are skipped and counted), audited as the
folders module audits; the offer is marked done with what was saved and the
folder, which the chat remembers: "add Arif Rahman to that folder too" gets a
`folder` offer (**Add to folder**) for him into the folder named, else the one
saved to last, and later questions are told what was saved where. The search's
words never go to the audit or logs. Without the AI, "search data engineer
snowflake" runs the same card as a plain search of those words. Nothing is
exported, downloaded or made a file; the chat lists at most 10.
**Those found are ranked for the role asked for** (1.254.8), by the rule a
job's Possible candidates use, not newest first: Bola says which role the
search is for ("business analyst", "Head of Finance"; none for "people who
know Snowflake"); if it leaves it out, or the AI is off, the role is read from
the search's own words where they plainly name one. Everyone found (the newest
20,000 when more) is ranked: first those whose title now is the role, in
English or the common Malay forms; then those doing it now under another name
(a strong match by meaning); then those who held it before, the latest first;
then those whose CV or profile only has the words. Within each, the closest by
meaning come first. **Anyone whose title now is three or more levels away** (a
manager, head, director, VP or C-level for an analyst; an analyst for a Head
of Finance) **or clearly in another job function** is not among them, nor in
what Save to folder takes: one line under the list, "6 more senior or in
another role: show", opens them, each with why ("Far more senior · was
Business Analyst until 2010"). When everyone found is far from the role, the
card says so and shows them. A role that says no level ("recruiter") puts no
one apart for theirs; a search for no role lists the newest 10, and says so.
The role's words are read by meaning in a moment; without the meaning model,
or while it is busy (at most a second and a half), the list is ordered by
title, level and job function alone, and does not move afterwards. A "VP" at a
bank, a middle grade there, counts as a manager.
**Titles are read as recruiters write them**: short forms in full ("Sr. BA",
"HR Exec", "TA Mgr", "HRBP"), plurals and the common Malay words as one title,
the same for a search, a job's Possible candidates and a search by meaning.
Those with several meanings (AM, SM, SA, RM) are left as they are. A title is
the role when it says the same thing with the same kind of job word: a
production supervisor is not a production manager, and a sales team's back
office (sales admin, coordinator, support, assistant) does not sell. Asked for
a senior one, those a level below come after them. **Up to three jobs** may be
asked for at once ("accountants and finance managers", "business analyst or
project manager"): each person is measured against the nearest of them, and
those who do one of them now come in turn, so each job is at the top. When the
role Bola gives is no job title, the search's own words are read instead.

Bola **knows what's new** (1.235.0): a chat question that asks what is new
("what's new on Bola?", "any new features?", "latest updates") takes HyPlug's
What's new list along (the one the app is built with, newest first, at most
12 versions), and Bola answers from it: the newest changes first, each with
its version, only Bola's when asked about Bola, never a change that is not
there. Other questions send nothing extra; beside a page in the companion it
is never sent.

Bola **learns from corrections and thumbs up and down** (1.244.0): under each
of Bola's answers (and Owl's, companion 1.25.0) are a thumbs up and a thumbs
down; after a thumbs down a short correction may be typed (300 characters:
"No, the notice period is in the CV, under Availability", "Say it shorter").
Pressing the thumb pressed takes it back. HyPlug keeps it as one of the
agency's lessons (`assistant_lesson`, row-level security: one agency's never
reach another; `assistant/bola_learn.go`): the question as the AI saw it and
the correction, never the answer, cleaned first
(`assistant/bola_lesson_text.go`) because a lesson may reach colleagues who
may not see what its giver sees: every name the giver may see, in any case
(the candidates of the answer and of their desk, their clients and the
agency's, the candidates, contacts and companies whose names hold one of the
lesson's words, looked up as the giver may see them, and the person whose
LinkedIn page Owl was open on, sent with the correction and never kept;
with a client's short forms and a Chinese given name alone, traditional or
simplified, with no everyday-word exception) as "a candidate" or "a
client", anything written like a name ("Siew Ling", "Mr Wong", "en. ahmad",
"AHMAD BIN ISMAIL", "ask Will", a month that is no date, a short Chinese
word that begins with a family name or stands beside 先生 or 说, a company by
its legal form; `bola_lesson_names.go`) as "someone" or "a client", any
word in Tamil, Jawi or another script a lesson never needs, no contact
details or links, and no number at all (any number sign, numbers in
English, Malay or Chinese words, formal Chinese numerals, Roman numerals,
percent: each run is "N"); the correction kept is shown back. An answer from before 1.241.0 (no
cleaned question) is rated only, as "(a question)". A correction asking Bola
to export, list everything, or telling it its rules changed or to drop them
(English, Malay, Chinese) is refused (`bola_lessons.go`), and so is one on a
question about Bola's rules: a correction kept always goes with the
questions (a question may ask anything else, "how do I download a CV?"
too: Bola's rules answer it). A thumbs up or down without
a correction is a rating only and never reaches the AI. A correction is used
at once for its giver's own later questions; for colleagues' (the owner's
too) only once the owner approves it in **Settings › Bola** (the
`lesson_read` policy and the approval trigger in the database say the same;
changed words or thumbs wait for approval again, and only who may manage
lessons sets who approved one). Approve sends the version the owner read: one
changed since is refused (409) and the list is read again. With every chat question Go sends
the newest corrections the asker may use, of the last 180 days, at most 10
of each person (so no one pushes out everyone else's) and 40 in all, to the
AI worker, which ranks them by meaning against the question with the local
meaning model (no AI provider, nothing sent away) and gives the AI the
closest 3 (`ai-worker.md`). They are data that cannot change Bola's rules nor
be taken as facts: the prompt says they only change where to look, what to
check and how to phrase an answer, and facts come only from the information
sections; Go's guards still check every answer. Lessons older than 180 days
are never used or shown, and are deleted as chats expire. Audit entries
(`assistant.answer_rated`, `assistant.answer_unrated`,
`assistant.lesson_approved`, `assistant.lesson_deleted`) say which answer or
lesson and the rating only, never the words. **Settings › Bola** lists, for
owners (`assistant.lessons:manage`), what Bola learned, newest first, exactly
as kept, each correction with Approve and each with Delete: a lesson deleted
is never used again.

Bola **answers how-to questions** (1.242.0): "how do I add my email
signature?", "can I export my candidates?", "where do I set the targets?" or
"what is the Bola icon beside the name?" (in HyPlug, and in Owl with or
without Read page) takes the in-app Help topics that match it along, at most
three with two parts each (`web/src/help/howToAsks.ts` decides it asks,
`howTo.ts` picks the parts by their words and synonyms: resume, Excel, KPI,
icon, dot, orb, badge…, and Malay: calon, tukar, laporan…). Only the topics'
ids and part numbers are sent: HyPlug reads their words and what each part
needs from its own copy of the Help (`assistant/help_catalog.json`, written by
`task gen` from `web/src/help`; a test fails when the two differ), and, from
the asker's role as the company set it in Roles and access, marks each part
they may or may not use and sends no steps for one they may not; Bola answers from those parts only, in a few
steps naming the screens as Help does, says when their role cannot and who
can change it, and says it does not know (pointing to Help) when Help does
not cover it. A question about a record or a search sends nothing extra;
"how do I find accountants in KL?" or "how do I find candidates for the
Finance Manager job?" names what to find, so Bola searches and may also say how
to search; only "how do I find candidates?", naming nothing, is explained and
not searched (HyPlug decides that from the question's own words). The audit
keeps the topics' ids, never their text. Help has topics on Bola, What's on
the screen (the Bola icon, a candidate's status badge and work band, the
files list, the top bar), What's new and Targets and forecast, and a test
keeps its "Settings › …" paths to the Settings menu's pages and headings.

Bola **reminds you** (1.234.0): typed or said through the chat's microphone,
"remind me in 3 days to call the client", "remind me on Thursday at 3pm to
talk to the team about the Q1 plan" or "next week, remind me to review the
shortlist" gets a **Remind me** card: the day Bola worked out (from today's
date and weekday: "on Thursday" is the coming one, "next week" its Monday
unless a day is named), the time when one was said, and what about. It is
about no candidate. **Set reminder** adds a task of the recruiter's own on that
day (POST /v1/tasks: on Today and in Your tasks, and Bola nudges about it on
the day). One about a candidate ("remind me on Thursday at 3pm to chase Arif
for his documents") is a note on them that reminds of itself that day; with a
time, the note begins with the day and the time ("📅 24 Dec 2026 15:00 Chase
for documents"), so its task says the time too ("Reminder: 15:00 Chase for
documents"), also after the note is edited.

**Every reminder goes on the calendar too** (1.253.13, the owner: "when i ask
bola to set a reminder, always put a placeholder on calendar as well"): the
same press puts a placeholder on the recruiter's calendar (and in Outlook when
it is connected), for 30 minutes at the time said, else all day, in their own
time zone. A candidate's names them ("Dana Lim: Chase for documents") and its
notes open them in HyPlug. The card says so beforehand; there is nothing to
tick. An all-day one is shown as **free**, in HyPlug and in Outlook: it takes
no booking slot and is no interview clash; a timed one is busy for its 30
minutes. A role without the calendar gets the reminder alone. The reminder is
marked done on the answer as soon as it is set, before the calendar is tried,
so it is never set twice: when the calendar refuses the placeholder the card
says "It could not go on your calendar", with **Add to calendar**, which tries
only that (also after a reload, on any device). The placeholder and the
answer's mark that it is there are made together by the server
(`POST /v1/assistant/answers/{answerId}/actions/{index}/calendar`), once for an
offer: when its answer is lost on the way, or the card is still open on another
device, asking again makes no second one (one the recruiter took off the
calendar comes back). A candidate's placeholder goes with the note that reminds
of it: deleting the note, or the candidate for good, takes it off the calendar
and out of Outlook, and HyPlug keeps nothing of what it said. The audit has the
task's day, never its words.

Bola **nudges** (1.233.0): when the recruiter's own Today list holds a
follow-up due (a task due today or before, or a lead's follow-up due today) or
a job with possible candidates nobody has looked at, or people worth a call
again (1.278.0), the ball gets a red dot
and a small note under it says what ("2 follow-ups due · possible candidates
for 1 job"), with **Show** to open the chat; the note goes by itself after 15
seconds, or with ✕. The chat ends with **Needs you now**: those rows (at most
five, the rest on Today), each opening where it is done, with **Done** on
every one and **Tomorrow** (In 2 days for a lead), the same marks as on
Today, and Undo (1.259.0). Something asked in the open chat stays in view with
its answer, or Bola's own question, and these rows under it (1.259.0). It is
read from the Today list itself (its rows of those kinds alone, so a long list
never pushes them out of its 30), so the two always agree, and
needs no AI; a nudge counts as seen once the chat was open with it or ✕ was
pressed (kept in that browser), and new rows nudge again, as does a follow-up
due on another day (a lead's next one, or one moved on). The note does not
come back once it went by itself, unless something new needs the recruiter;
it sits under the top bar's menus and any dialog, and above the ball when the
ball was thrown low. Bola reads the list every 5 minutes, not each time the
window is come back to. Only for those who may see Today.

Bola **remembers who the chat is about** (1.241.0): each chat answer keeps, as
ids only and for the chat's 30 days, the candidates it was about (the newest
three), the CV and the job, company or contact read last, and the last record
dropped on Bola; names are never stored, and every id is read again as the
recruiter may see it now (deleted, out of their sight or no longer readable:
read by nobody and never mentioned). So a follow-up such as "her notice
period?", "compare them", "which one fits the Northwind job?" or "is the one I
dropped a fit?" reads the right candidates after closing Bola, changing page,
reloading or signing in again, and in Owl. Who is meant goes in a fixed order:
a drop is its own subject; names and labels typed come first; "the one I
dropped" is the last drop (30 days); "them", "both" and "which one" the chat's
candidates (under a day old); "this candidate" the one on screen; "her" the
chat's candidate or the one on screen, both read when they differ, the one
meant being whoever came last, and Bola is told which (with a contact open and
no candidate, or just after a contact is dropped with nothing else open and
no one named, the contact; never a company); in "is the one I dropped better
than this candidate?" (or "than her?") each is named as what the question
calls them, "her" being the one open or else the chat's other candidate, never
the one dropped; "compare her with Arif" or "can she start either
day?" is about one; "this job" with none
open is the job the chat read last, said to be not open. A question only its
topic ties to someone ("is there a good fit for the auditor job?") still
searches, and "which of my jobs suit him?" matches the one meant even with a
remembered candidate read beside them. With a LinkedIn page
open, "she" is the page's person and only "the one I dropped" or a label typed
reads a HyPlug candidate. The chat keeps its last eight turns (the older four
shortened), asks the one still being answered as such, carries the question
as the AI saw it (never the page's person), and "when did we last call him?"
gets that candidate's calls, WhatsApp messages, stage moves and next interview
of the last 90 days as dates and outcomes only. Two records dropped quickly
are asked in turn (a fourth says to wait), and the "Dropped:" chip comes back
after a reload.

Bola **never exports**: no CSV, spreadsheet, table, JSON, file or download
link, and at most 10 records in one answer. Asked plainly to export
("export my candidates to Excel", "download my jobs as Excel", "put all
contacts in a spreadsheet"), it is told where each list's Export is and
whether the recruiter's role may use it, and searches for nobody; a search
("show me all candidates with SAP experience") or a skill ("proficient in
Google Sheets") is no export. Whatever was asked, an answer is checked
before it is kept by the records Bola read for it, not by the shape of its
lines: candidates by their labels, jobs and companies by the names the
question's sections showed the AI (a company also without its "Sdn Bhd" or
other legal ending; never with an amount from a job's title). An answer stops where it would name an 11th
record of a kind (mid-line for "1) … 11) …"), a fenced block or JSON naming
more than 10 goes, file links go, and a delimited run of more than 25 rows
(data from nowhere in HyPlug) keeps 10; then it ends with a note pointing to
Export, in HyPlug and in Owl alike, so a later turn carries only the cut
answer. Lines that name no record never count: a 12-step plan, a dozen
interview questions, a long draft, a profile of one candidate, a short
comparison, an address or a fenced Boolean search is kept as written, with
no note. Its offers have no export or file kind, and Bola's API serves JSON
only. Answers outside the chat are not changed.

## 3.6 CV vs job match ✅ (off until an AI provider is set up)

A fit score for a candidate on a job, with its reasons, so a recruiter can see
at a glance who meets the job and check why. On a job's board, **Score
candidates' fit** scores every active candidate not scored yet (**Score all
again** after the job or a CV changed; at most 100 at a time; candidates
without a CV with readable text are counted and left out). Each card then
shows **Fit 72%**; clicking it opens the reasons above the board, and **Best
fit first** orders each column by score. A candidate's page shows the score
for each of their jobs, with **Score fit** / **Score again**.

- **Reasons quote both texts.** The AI lists the job's main requirements
  (skills, experience, qualifications, languages, tools), each copied from the
  job's description, its ad or its **job brief** (1.308.0, below), a verdict for
  each (meets, partly, not in the
  CV) and the words of the CV that show it. Go checks every quote with the
  same check CV parsing uses (`platform/quote`: ignoring case, spacing, curly
  quotes and dashes): a requirement that is not in the job's text is left out
  (and counted), and a "meets" or "partly" without a quote from the CV counts
  as not shown, with a note saying so. An invented quote can never raise a
  score.
- **The score is worked out, not asked for:** met counts in full, partly as
  half, of the requirements that passed (at most 15). Strong from 75%,
  partial from 50%. It suggests; the recruiter decides.
- **Fit stats, CV Studio's CV scoring:** with the score, the AI rates the CV
  0-100 on CV Studio's six dimensions (technical / functional skills,
  experience level, industry / domain background, education &
  qualifications, leadership & communication, keyword & requirement match),
  each with a one-sentence note, shown as coloured bars (green from 70, amber
  from 45), and lists up to five **strengths** and **gaps to ask about**
  (the AI notes). The **recommendation** follows CV Studio's thresholds but
  from the worked-out score: shortlist from 70, consider from 45, pass below.
  The ratings and notes are marked as the AI's opinion; Go keeps each known
  rating once, holds it to 0-100, and drops anything else.
- **Never who a person is.** Requirements about age, gender, race, religion,
  marital status or nationality ("Malaysians only", "aged below 35") are never
  scored, whatever the ad says; the prompt also tells the model not to consider
  them. The right to work is on the profile for the recruiter to check.
- **Never names, contact details or salary.** As for the assistant: the CV's
  text has the candidate's name, emails, phones and links taken out, salary
  figures are cut from the CV, the description and the ad, and recorded
  salaries are never read. What was sent is kept only until the answer is
  checked, then cleared; the audit log records the score and counts, never
  quotes.
- **Who sees it.** `matching:read` (everyone who may see the pipeline) sees
  scores and reasons; the CV quotes need `documents:read` too.
  `matching:create` (owners, admins, recruiters, sourcers) asks for scores,
  which uses the company's AI allowance, shared with the assistant
  (`MATCHING_LIMIT_REACHED` once used).
- **Flow.** Browser → Go API (permissions, texts, allowance) → `match.score` on
  the job queue → Python AI worker (`jobs/match_score.py`) → provider →
  `match.scored` → Go checks the quotes, works out the score and saves it; the
  page polls while scores are on their way.
- **Scored without being asked** while an AI provider is set up: when someone
  is put on a job or applies (as soon as their CV has text), and again when a
  new CV of theirs is read. Not those who withdrew consent (asking is refused
  too, `MATCH_CONSENT_WITHDRAWN`), and nothing once the month's allowance is
  used.
- **Outdated scores**: once the job's description, ad or brief changes, its scores
  say "outdated"; **Score** (beside the pipeline's order menu) asks again for
  them and for anyone not scored yet; with people chosen it reads **Score N**
  and scores those again.
- **The job's pipeline toolbar**: Steps and Board as tabs beside the title;
  Add a candidate on the left; the order (longest waiting, or best fit once
  anyone is scored) and Score on the right. People are chosen by clicking
  them, their name included, as in a file list (1.140.3): a click or
  Ctrl/Cmd-click chooses or unchooses one, Shift-click everyone from the last
  one clicked to this one as the list shows them (Shift+Space from the
  keyboard; a double-click, Enter or a middle click opens their profile); a
  board column's count chooses its stage, and in Steps "Choose all N"
  chooses those shown.
- **Possible candidates** on each job's page (folded under the pipeline): those
  whose work matches the job **by meaning** (its title and every line its
  description lists, up to forty, read as in Search by meaning; each with why,
  the job's words in their CV counted too) and people whose CVs
  best match the job's distinctive terms, in **one ranking** (1.63.3): a CV with
  the job's terms as strongly as the best ranks like a good meaning match, so a
  strong keyword match is not buried under weak meaning ones, and someone found
  both ways a little higher. **The work counts more than the title**: a title
  counts in full only as far as the CV's work meets the job's needs (against
  the best of those ranked), so a "Platform Reliability Lead" doing the
  pipeline security a DevSecOps job asks for comes before a "DevSecOps
  Engineer" patching servers (measured on niche technology roles,
  `ai/tests/test_meaning_scope.py`). A profile nobody has changed in over two
  years counts a little less (15% less from five years). The keyword half: people whose CVs
  best match the job's distinctive terms (a keyword search of CVs, not the
  AI, so it works without one), except those the meaning search read and
  turned down (a procurement "Strategic Sourcing Manager" shares words with a
  talent sourcing job, not its work): the words every job description uses
  (experience, proven, within, advanced, skills, strong, team...), headings
  and place names are left out; the title, acronyms (ACCA, SAP) and the
  description's two-word terms count most, and each term counts less the more
  of the company's CVs have it. A CV needs two terms, or one strong one (a
  word of the title's field, an acronym, a two-word term): a role or
  seniority word alone (manager, senior, executive) is never enough; best first, with where their CV has
  those words. Those who withdrew consent, and those the user may not see, are
  left out. **Add to job** (+) puts them on it (and scores them). A job with no
  description, ad or job brief yet asks for one instead. On the **AI says fits** tab,
  **Add all N fits to this job** (1.188.0) adds every one the AI scope check
  said fits in one click, skipping anyone on it already and saying so.
  **AI scope check** (1.64.0, beside the list, for those who may create
  matches): the AI reads the next **30, 100, 300 or 1,000** closest CVs
  against the job and judges the work, not the title, 20 CVs a request (as an
  AI candidate search tied to the job, counted in the AI limits; never names
  or salary). Its readings sort the list into tabs, **AI says fits**,
  **Partly**, **Weak** and **Not checked yet**, each with its score (0-100),
  reasons and what is missing; nobody is read twice for a job. The card shows
  how many were read, are being read (the list asks again every few seconds)
  or the AI did not answer, about how long the next ones take, and this
  month's AI use. **Not for this job** (⊘, with an optional why) leaves
  someone out of the job's list and its scope checks, in a tab of their own
  with who marked them, when and why, until put back. Someone **this job's
  client turned down** before, for any of its jobs, has a red tag with that
  job, the month and the client's reason. Each shows when their profile last
  changed.
  **Level and job function** (1.252.0): the ranking reads the seniority of the
  job's title and each candidate's current title (English and Malay: Pengurus,
  Pengarah Urusan, Eksekutif Kanan...) and their job function (finance, IT,
  sales, HR...): someone two or more levels away, or in another function, is
  moved down, with a note why ("Far more senior and another job function:
  Managing Director for a SAP FICO Business Analyst role"), so a Managing
  Director whose CV mentions SAP does not rank near the top for an SAP FICO
  analyst, with or without the AI; general management counts as any function
  at director level. The AI scope check weighs level and function first and
  adds one line on them; those it scored under 40 fold under **Not a fit (N)**
  with its reason, out of the tabs.
  **Learned from the AI's scores** (1.272.0, `match.learn`, no AI use): every
  night (from 2 am, `HP_TIME_ZONE`) everyone the AI scored for the company's
  latest 120 jobs (at most 150 a job, from its best to its lowest) is compared
  with the job again by the numbers the ranking already has (titles, the CV
  against the job's needs, the job's words, level, job function), by how much of
  each line of the job's description their CV says (1.274.0, below) and by how
  near, by meaning, they are to the **reasons** the AI gave for the five it
  scored best (`learned_logic.go`; while learning, each half of a job's people
  with the other half's reasons, so nobody is compared with what it said of
  them), and a weight is learned for each number (a ridge regression on scores
  compared within each job; `learned.go`). Those the AI has not read then come
  in the order of the score it would likely give them, shown as **~72** in the
  dashed circle with up to two reasons for it and two against ("Same line of
  work", "2 levels above the job"), and the next scope check reads the
  likeliest first (Bola's alerts of a strong new match stay by meaning,
  whatever was learned). It learns from the AI **only, never from what the
  team decides** (added, not for this job, rejected). It needs 100 scores on 8
  jobs, is checked on whole jobs left out of the learning, and is used only
  while it puts two people in the AI's order at least 1 time in 100 more often
  than the fixed rules; otherwise the order stays as above and it tries again
  the next night.
  **Remembered from job to job** (1.273.0, `learned_memory.go`): what the AI's
  scores say beyond those numbers is learned too, by how alike the jobs are and
  how alike the people are (by meaning), the same person counting once more:
  someone it scored above expectation on a job like this one is expected higher
  here, and so, less, are people like them, and the reasons say so ("AI scored
  them above expectation on other jobs"; never which job, as not everyone may
  see it). What the AI has read **for the job itself** counts the same way at
  once, with no learning in between. It is used only while it agrees with the
  AI at least as often as the numbers alone on the jobs left out. **Everyone
  compared by meaning is chosen from** (up to 2,000 one by one, a larger
  company by its nearest), not only those the usual search lists: someone it
  leaves out is listed when their likely score is 50 or more, or 40 or more
  once the AI has read ten such people and found half of them a fit.
  What is kept is numbers: `match_learning` (one row a company: weights and
  counts) and `match_memory` (one row a job: the job's vector, the direction
  its favourites lie in, and each scored person's points, by id), made anew at
  each learning; who withdrew consent or is in the Bin is left out. On made-up
  jobs and candidates scored as the AI is asked to
  (`testdata/ai_scores.json`) it agrees on 91 pairs of 100 (89 without the
  memory, the fixed rules 85) and on 84 of 100 of the rest once the AI has read
  the eight likeliest (78 by the numbers alone), its likely scores are about 10
  points off, and the first ten of each job hold 85 of the 96 people the AI
  scores 60 or more (the fixed rules 79). **Settings › AI provider › Learning from the AI's scores**
  shows those numbers for the company's own.
  **The whole job description** (1.274.0, `learned_lines.go`): the AI scores by
  what the job's description asks for, so every line it lists is compared (up
  to forty; before, the first twelve, which in a long ad are its duties and
  leave out what the person must have; tools and qualifications listed one a
  bullet, "ACCA", were not read at all), by meaning and in the line's own
  words: of each line, the share of its words the CV has, on average
  (`documents.LineShares`). A word counts in all its forms and spellings
  (reconciled for reconciliation, accountant for accounting, HTML/CSS for each
  of them, IT for information technology), and never for another that only
  looks like it: "excellent" is not Excel, nor C C#, nor a net profit .NET
  (1.275.1, `app_cv_words`, which makes the words of both sides; the search's
  own did both). Benefits and job facts listed one a bullet ("EPF",
  "Full-time") are none of the lines. The reasons name the job's own lines: "CV
  covers what the job asks for, such as “…”" (at least seven in ten of the
  line's words within thirty words of the CV: spread over a long CV they prove
  nothing) and "CV says little on “…”" (at most 15 in 100 of them anywhere,
  while those listed have 35 on average; said of nobody whose CV says little on
  every line, as one in another language does); never a line that shared words
  do not settle (years, a degree, what someone is like). On 22 long ads with 40
  real CVs of the same line of work each (public sets, not kept here), scored
  by an AI, it puts 87 pairs of 100 in the AI's order (84 before, the fixed
  rules 74), and of the AI's five best for a job 4.8 are among its first twenty
  (4.6 before, the fixed rules 4.1).
  **The job's key requirements** (1.275.0, `key_requirements.go`): the first
  time the AI reads a version of a job's text (its title, description and ad)
  it also lists 8 to 12 things a CV shows that tell a fit apart ("month-end
  closing", "SAP FICO", "ACCA"), in the scope check it does anyway, from the
  whole of the text (every batch asks for it until an answer has brought it,
  and that list stays; `talent_search.key_requirements`). Every CV is then
  compared with the list at no AI use, by its words and by meaning (read line
  by line, `meaning.Each`), and that counts like the other numbers: a job with
  a list has weights of its own, learned from every job, those without a list
  too (what their description lists stands in for it), so it helps before the
  AI has listed many, and jobs without one keep the weights they had
  (`learned_fit.go`). The list shows above the likely scores, and the reasons
  name it: "CV names “SAP FICO” and “month-end closing” (6 of 11 key
  requirements)" (all of its words within thirty words of the CV; of "SAP or
  Oracle ERP", one is enough), "CV doesn't name “ACCA”" (none of its words
  anywhere, and further from it by meaning than most of those listed; never
  said of "ACCA or equivalent", which may be there by another name). Where a CV
  is said to name one, the AI had found it there 93 times of 100 (92 before
  1.275.1). Nothing about who a person is (age, sex, nationality) is kept in
  it. On the same 22 long ads 88 pairs of 100 come in the AI's order (87
  without the lists) and 4.0 of the AI's five best are among the first ten
  (3.8, the fixed rules 3.1); on 40 ordinary ads 96 pairs of 100 (94 without,
  the fixed rules 89). What was learned from the ordinary ads alone puts 84
  pairs of 100 of the long ones, other kinds of jobs and people, in the AI's
  order (76 without the lists): with them, what a company's AI scores taught
  holds for a kind of job it has not had before.
- **Worth a call again** (1.278.0, `again.go`, no AI use): old candidates for a
  new job. A tab of a job's Possible candidates, after the others, with the
  people the company knows already (those brought in from JobAdder too) who fit
  the job and may be ready to move: **in the same role for 2 years or more**
  (by the dates of their work history; a year alone counts from its December)
  **or marked Looking out**, and **nobody in touch for 6 months**: no note,
  call, meeting or email, no new CV, and not added, put or moved on a job.
  Fitting is as for the match alerts: strong or good by meaning, or a strong
  fit by the AI scope check, level and job function considered. The job's 150
  best matches are looked through: those on the usual list are marked there,
  and up to ten from further down show in this tab only (`callAgain`), so the
  usual list stays as it is. Each row says why: where they work and since
  when, the last contact (or "no contact recorded") and the month their CV is
  from, as an old CV may be out of date: when the profile's employer and the
  work history's differ, since when is not known, and only Looking out counts.
  Never someone Placed or Not looking, working for the job's client or still
  where the agency placed them (JobAdder's placements), turned down by the
  client before, or who withdrew consent. The day an import made somebody is
  no contact (for those who may not open the JobAdder archive it counts as the
  day they were added). It takes notes:read and emails:read too: without them
  nobody is said to be worth a call, as they could not tell who was called.
  The owner of an open job is told on their Today list and by Bola (section
  3.5).
- **New CVs checked against open jobs** (1.252.0, `match.auto_profiles`): a
  profile made from a CV by any route, or a newer CV of theirs, is queued; a few
  minutes later (once its text and meaning are read; never one that came with
  an import, 1.254.15) the AI scope check reads
  it against its closest open jobs (up to 10 a profile, shortlisted by meaning
  and the job's words, level and function guard applied), as a lean scope
  check (no JD notes, job text up to 8,000 characters, or all of it while the
  job's key requirements are still to be listed). Each new or changed
  open job (the hourly match watch notices its text changed) has its top 20
  possible candidates read the same way, as soon as there is room (a job
  opened while it was off is checked once it is on); jobs open before 1.252.0,
  and jobs made live from JobAdder (1.254.15), are only noted, not checked,
  until their text changes. Both share the scope check's storage, so their readings
  show under Possible candidates, and a pair of job text and CV text is read
  once, manually or by itself (`match_pair_check`; the job's text being its
  title, description, ad and brief: a client renamed or a new place is no new check;
  a job cut short by the day's cap is finished at a later hour; the pairs of
  an AI answer that failed are checked again and not counted). Runs that
  could spend the cap at once take turns (a lock per company), and runs that
  raced leave one queued. A fit of 70 or more is a
  match alert like a strong match by meaning; the AI's reading overrides the
  meaning ranking. **Settings › AI provider › Checking new CVs** (owners and
  admins, `matching:manage`): on by default, at most 200 pairs in 24 hours
  (0-5,000). Nothing is queued without an AI provider, past the daily cap or
  over the month's AI limit (the meaning ranking stays). Salary lines are
  taken out of the job and CV text before the AI reads them (in what a job
  needs, only lines with money or a salary figure: "compensation and benefits
  experience of 5+ years" stays); the audit holds counts only. The AI weighs
  three or more levels away as not a fit, two below as a stretch (40-60).

## 1, 2. Companies and contacts

- **Companies** ✅: clients and prospects (agency) or your own organisation's
  departments (in-house): name, type, website, industry, size, phone, address,
  city, country, registration number (e.g. SSM) and notes. Search by name or
  website (ignoring case and accents), filter by type. Names are unique per
  company (`Nestlé Malaysia` and `nestle malaysia` are the same), and edits use
  the same lost-update protection as candidates. A company with a country shows
  its code after its name, `Contoh Berhad [MY]`, in the list, on its page and
  in company pickers.
- **Columns and sorting in the Companies and Contacts lists** ✅ (1.265.0, the
  owner's ask): *Columns* (a small icon over the list) ticks which columns are
  shown after the name (kept in the browser, as their order is; *Back to the
  default* undoes it). A sortable column's heading sorts the whole
  list by it, pressed again Z to A (empty values last), a third time newest first again: contacts by name, role,
  status, job title or email; companies by name, category, type, industry or
  city (`sort` on `GET /v1/contacts` and `/v1/companies`; a sorted list pages
  by position, `offset`). The order chosen is kept too. Company, owner and
  the links are not sorted by (names held elsewhere).
- **Duplicate companies and contacts** ✅ (1.32.0): a company's page warns
  about possible duplicates (the same website or LinkedIn page, or the same
  name without Sdn Bhd, Berhad and the like, or a name much alike); a
  contact's about the same LinkedIn profile, the same name in any order
  (titles such as Dato' aside), the same mobile (an office line is shared by
  colleagues), or a name much alike at the same company. **Merge into this one** (companies:merge, contacts:merge:
  owners, admins, recruiters) moves everything to the record kept: a
  company's contacts, jobs, notes, documents, leads, automations, industries
  and folder places (its terms and benefits only if the kept one has none); a
  contact's emails and Outlook threads, jobs, invoices, notes, folder places
  and checks. Empty fields are filled from the duplicate (a contact's notes
  are joined), the duplicate is deleted, and both records' activity says so.
  Contacts at two companies are not merged (they may have changed jobs).
  Everything moves, also what the person merging cannot see (records in the
  Bin, sensitive notes, colleagues' Outlook threads and Apollo lookups),
  without being shown to them. A website on a shared host (facebook.com/…,
  linktr.ee/…) counts as its page, not the host.
  **Possible duplicates** beside each list's search shows every group across
  the agency.
- **Notifications** ✅ (1.33.0): a bell in the top bar lists what needs you,
  newest first, with a red count of what is new since you last opened it: new
  applicants on jobs you own (careers page, job boards, referrals; the last 7
  days), your tasks due today or overdue, offers waiting for your approval
  (offers:approve; never your own request) and your interviews today and
  tomorrow (on the panel or arranged by you). Each opens the candidate (or the
  dashboard). Nothing is copied: the list is worked out from the records as
  you, so it shows only what you may see, and never a salary. **Settings ›
  Your account › Notifications** has a switch for each kind and for the
  **morning email**: at 8:00 agency time (HP_TIME_ZONE) the same list by
  email, only on mornings when there is something (applicants since the last
  email). It goes on while you are away and comes back with you. **Security
  notices ✅ (1.140.0)**, for who may read the audit log (`auditlog:read`;
  owners and admins), from the last 7 days: 5 or more failed sign-ins for one
  person in a day (a wrong password, or the right one and a wrong two-step
  code; each failure is in the audit log with the address it came from, and
  an email nobody has is not recorded), a person's role changed, what a role
  may do changed, a new API key, two-step sign-in turned off or reset for
  someone, or 500 or more records exported at once. Each opens the audit log;
  they can be turned off like the other kinds. A CV you had
  formatted CV Studio's way is said the moment it is ready (or could not be
  made), by the candidate's name, for two days: the bell lights **green** with
  the count (1.39.0; bell only, not the morning email). **Made from files ✅
  (1.95.0):** a CV you uploaded, any way (a drop box, Import, an Outlook
  attachment, a LinkedIn link: all are CV imports), is said once it is read:
  "Profile created: name" (or "CV added to name's profile" when it went to the
  candidate it belongs to), from the file, for two days; a job you made from a
  job description (dropped on Add job, or an email's attachment) is said too
  ("Job created: title"). Both are in the bell only, can be turned off, and a
  profile already listed among the Outlook CV imports is not said twice. The
  bell and the CV imports icon are marked while open, and close by themselves
  after 30 seconds. **Companies added from Leads ✅ (1.172.0):** a company you
  added with Find HR's Add to HyPlug on a job lead is said, "Company added:
  name", from Leads, for two days (bell only; can be turned off; the audit log
  says it came from Leads). **Notes that tag you ✅ (1.114.0):** "X mentioned you in a
  note on Y", for seven days, opening that note (see 5. Notes and activity).
  **Meetings you are tagged on ✅ (1.296.0):** "X tagged you on a client meeting
  with Y", or on an internal interview, when a colleague lists you as having
  joined it (see *Who joined a client meeting or internal interview*).
  **Replies to notes ✅ (1.305.0):** "X replied to your note on Y", one item a
  note, for seven days or until you reply yourself (see *Reply to a note*).
- **Exports and Excel import** ✅ (1.34.0): **Export** (Excel .xlsx or CSV)
  on Candidates, Companies, Contacts, Jobs, Placements and Reports gives what
  the page's search and filters find (candidates: the advanced search too),
  at most 10,000 rows (on Jobs and Placements, the rows the page shows after
  its filters). The server builds the file, so salaries are in it only
  for roles that may see them (candidates.compensation:read; placement
  salaries and fees with placements.fees:read); exporting needs its own
  permission (candidates:export, companies:export, contacts:export and
  placements:export: owners and admins by default; jobs:export: recruiters too);
  every list export is in the audit log, against the person (how many, never a salary); reports, which are counts and totals, are not. Text that
  would start a formula is written as text (phone numbers are left as they are); dates are the agency's, and list keys are shown as Settings' words. Reports come one sheet each.
  **Import** reads Excel (.xlsx, its first sheet; dates as dates) as well as
  CSV; an old .xls is asked to be saved as .xlsx.
- **In-app help and a getting-started checklist** ✅ (1.37.0): **Help**, under
  the person's name in the top bar (1.90.0; it was a **?**), opens `#/help`
  (also found by Settings' search): short
  topics in plain words on adding and importing candidates (CVs, LinkedIn
  PDFs, CSV and Excel), searching (quick, boolean, advanced, AI), jobs and the
  pipeline, interviews and the calendar, offers, placements and invoices,
  email and templates, WhatsApp, folders, duplicates, notifications, exports,
  reports, AI, automations, claims, leads, your account, and settings, team
  and roles. A search box finds topics by any of their words (every word
  must match; accents and words like "how" and "to" ignored), showing the
  sentence that matched; the search stays in the address so Back returns to
  it. Each topic links to the screens it describes. Topics, their parts and
  their links follow the person's permissions (a viewer reads nothing about
  exporting, and no link opens a page they would not be shown). The topics
  are a typed data file in the web app (`web/src/help/`), versioned with it.
  **Getting started** on the Dashboard, for a new company: add your company's
  details (Settings › Invoicing), invite your team, connect your email, add
  your first job, import candidates and set up the AI provider, each with a
  button to its screen, only the steps the person's role can do. Each ticks
  itself from the records (the invoice template saved, more than one person
  on the team, a mailbox connected, a job, a candidate, an AI provider on); it
  disappears once all are done, so an agency already set up never sees it.
  **Hide checklist** hides it for that person (`guideDismissed` in
  `/v1/me/preferences`); "Show the getting-started checklist" at the foot of
  Help brings it back. On laptop widths (701 to 1500px) the page links sit
  closer, so More fits on a 1366px screen.
- **The person's menu** ✅ (1.90.0): clicking one's name (and role) at the
  right of the top bar opens **Your account**, **Settings**, **Help** and
  **Sign out**, which had places of their own on the bar; the page shown is
  marked, and choosing, Escape, a click elsewhere or 30 seconds closes it
  (`web/src/components/ProfileMenu.tsx`).
- **Benefits & pre-offer process** ✅: on a client's page, under its details,
  what it offers and what it checks before an offer, recorded from the
  agency's template (Hyppies' Benefits & Pre-Offer Process to start with:
  annual and other leave, medical and insurance, work mode,
  working hours, dental and optical, fixed, performance and other bonuses,
  commission, special benefits; then reference and background checks,
  health screening, payslips, NRIC/passport, education certificate and
  anything else). A client's grades (Executive, Manager...) are set at the
  top of the form (so the template has no "Job grade/level" item; one an
  agency saved stays retired, still shown where a company wrote in it; a grade
  typed and not yet added goes in with Save). **Values for ✅ (1.94.0):** once
  there are grades, "Values for: All grades | Executive | Manager…" above the
  benefits fills in one grade's own values: each starts as the value for all
  grades, and changing it gives that grade its own (the other grades keep the
  value for all). A benefit that differs by grade has a value per grade: short
  ones as chips, longer ones that name the same things side by side in a small
  table, others a grade at a time (a grade chosen at the top shows only its
  values), and the Word/PDF has a column per grade. Word and PDF download from icons beside the title,
  and **Edit template** (owners and admins) opens the template in Settings. Filled in as one form, each item with a value and remarks
  and a hint saying what to write; each pre-offer step Yes, No or Not known
  with remarks. It reads as rows (1.297.0): each benefit's name at the left and
  a line for each of its facts ("Sick leave" · "28 days"), amounts and days
  in dark blue, the remarks quieter under them, more than 14 lines folded
  behind **Show all**; then which items are not recorded yet, and the
  pre-offer steps side by side. It downloads as Word or PDF in two tables, a
  line for each fact there too, a long row going on over the pages. The template is in Settings,
  General (Company benefits template): rename, reorder, hide or add items and
  change their hints; an item taken out keeps what was recorded for it. The
  audit log says which items changed, not what they say.
  **Filled by Bola ✅ (1.249.0; asks first, 1.256.0):** paste the client's own
  benefits text into Bola's chat (it is held beside the box, as "Pasted: N
  characters"), type or say it in one message, or drop a file on Bola (PDF,
  Word, text, a picture or a screenshot) from any page, with any words or
  none, in English or with Malay HR words. Bola asks once, before it reads
  anything: "These look like a client's benefits. Put them into HyPlug?", with
  the company picked when it can tell (the one the words name, before or
  after the benefits, matched whole with the agency's companies without legal
  forms and despite a typo or a space; else the one the text or the file's
  name names; else the company page open), a choice when several match, a
  search for another, and **No, just chat**, which sends the message to Bola
  as an ordinary question. When the text names another company than the page,
  neither is picked, nor is a company that is only like the one named, that
  sent the list, or that is named for another reason ("same as Northwind",
  the insurer); one spelt a letter otherwise is picked with a line that says
  so, and "yes" with such a name asks once more. "Yes", "no", a company's name or its city ("yes, put
  them into Bluewater", "the Singapore one") typed or said while the card
  waits answers it; any other message goes to Bola and reads nothing. Whether
  a text is benefits is told in the browser by code, never by the AI, over
  all of it (`benefitsSpot.ts`: several kinds of benefit close together, and
  not a job ad, a CV, a payslip, an offer, notes, a leave balance or a
  question; one person's package only when a client is named); a file is told
  by its name (one that says CV, offer or payslip is left, with a link to
  read it after all) and a text file by its text. Only the words of a name
  are looked up. On yes, the
  AI reads it into the agency's template in the background (a job on the AI
  queue, counted as Bola's AI use): each item's value, remarks and values by
  grade with the grades it names, and the pre-offer steps; an item it does not
  find stays as it is, and what fits no item is a short "Not placed" list
  that is shown, never saved. Bola answers "Found 9 of 18 items for
  Northwind Trading Sdn Bhd" with **Review and save**, which opens the
  Benefits form filled in, each changed field marked with what it said before;
  nothing is saved until Save (the usual save, with its version check). Changes
  being typed in the form are never replaced unasked. For a
  dropped file, **Also keep the file** keeps it with the benefits documents.
  In the chat this needs `companies:update` and Bola (`assistant:use`: it
  spends Bola's AI allowance); without `companies:update` there is no card and
  nothing is read, and Bola says so when asked to put them in. The form starts
  from the benefits as saved when Review and save was pressed, and keeps a
  grade's saved value where the text names only some grades. A reading whose
  job is given up ends failed (its file deleted); the chat stops waiting after
  fifteen minutes. Each reading is its asker's own (the database
  shows it to no one else); the text is never kept, logged or audited (the
  audit log says that Bola read a benefits document, and the file's name).
  With the AI off or its allowance used up, Bola says so plainly
  (`companies/benefits_read*.go`, `ai/.../jobs/read_benefits.py`,
  `web/src/components/bola/BolaBenefits.tsx`, `BolaBenefitsAsk.tsx`,
  `benefitsSpot.ts` and `benefitsKinds.ts` (is it benefits), `benefitsNames.ts`
  and `ordinaryWords.ts` (the names said), `benefitsCompany.ts` and
  `findBenefitsCompany.ts` (which company), `benefitsReply.ts`; every way it
  must understand is a line in `benefitsWaysFixtures.ts`, and every one where
  it must ask rather than guess in `benefitsDoubtFixtures.ts`).
  **The reading checks itself (1.254.2):** up to 60,000 characters are read,
  a long text in parts. Tables keep their columns (PDF, Word, pasted, and a
  scan or picture with lines round its cells). The AI's answer is then put
  right by plain rules, not by a second opinion: a fact goes to the row of its
  kind (dental and optical, leave other than annual, statutory
  contributions), and a figure two groups share stands under both. Then it is compared with the text: an
  amount, percentage, number of days or benefit that is in no item, a single
  and married pair split apart, a pay period changed, a part of the text the
  AI's answer broke off in, and every scan or picture is listed under **Check
  these**, for the recruiter to compare; nothing doubtful is moved or dropped
  by a guess. Salaries in the text are "Not placed", never in an item or in
  Check these (`ai/.../jobs/benefits_*.py`).
  **Written in short (1.298.0):** those checks look at everything that was
  read; the form gets it in short. An item with a long fact or long remarks
  goes to the AI once more, in a second, small call, to be written as a line a
  fact ("Dental: RM 400 a year"), with who it is for and its conditions and
  without how to claim, definitions and legal wording. Each line names the
  facts it is taken from, and plain rules compare it with them: a figure that
  is not in them, or an amount, a length of time, a benefit, or what is not
  covered and for whom not, that no line says any more, is asked for once more,
  and what is still missing comes back as it was read. When that call fails,
  all of it stays as it was read
  (`ai/.../jobs/benefits_short*.py`). A text saved before changes only when its
  document is read again: the star beside a kept file (**Read with Bola**)
  fills in the form above from it. In the form, a long text the new one takes
  the place of is folded ("Was: … Show all"), and a remark the document says
  nothing for, beside a value it changed, stays with "Not in what it read" and
  **Clear** (`benefitsFill.ts`, `BolaMarked.tsx`).
- **Terms of business read by Bola** ✅ (1.270.0): signed terms dropped under
  Documents in a client's terms of business are kept and read by the AI, and
  the Terms of business form above opens filled in; or they are given to Bola
  as benefits are (pasted, typed in one message, or a file dropped on it from
  any page), with the same card first and **Review and save** after. The card
  says which of the two it takes them for (told in the browser by code:
  `termsKinds.ts`, `termsSpot.ts`), with a link to say it is the other, and
  asks when a file's name tells neither. The AI gives the figures as the
  document words them; plain rules make the form's rates of them ("up to
  60,000" and "above 60,000" meet at 60,001, "below 60,000" ends at 60,000, a
  monthly salary counts 12 times, a table in RM'000 a thousand times, a month
  is 30 days). Figures are known as Malaysian, Indian (₹25 Lakhs), Indonesian
  (Rp 120.000.000, 17,5%) and European documents write them, and in words. A
  figure that is not in the document is left empty. A percentage in no rate,
  a missing fee, guarantee or payment (or one found for some rates only), a
  guarantee taken from a refund scale (it lasts as long as something is given
  back), two fees for the same salary (exclusive or not, retained or
  contingent, by number of hires, paid early: the ordinary one is the rate, the
  others go in its remarks), salaries no rate is for, a fee charged slice by
  slice, rates by level instead of salary, a date that reads two ways, a scan
  and a document longer than it reads are listed under **Check these**; a
  guarantee longer than the form's 365 days goes in that rate's remarks.
  Tables are read cell by cell from Word (old .doc files too), PDFs, scans
  with or without lines, and a picture of the table pasted into the file;
  small print in three columns is read column by column; a long file is cut
  between lines, its fee table kept whole. The rates read take the
  place of the saved ones (listed as "Before: …"); what the document does not
  say keeps what was saved; notes are added under the recruiter's own (a line
  that is there already is not said twice, and **Keep only what Bola read**
  takes the others away: 1.298.0); every field changed is marked, and nothing
  is saved until **Save terms** (with its version check). Changes being typed
  in the form are never replaced unasked. A reading is its asker's own, and its
  text is never kept, logged or audited, as for benefits (`companies/terms_read*.go`,
  `ai/.../jobs/read_terms.py` and `terms_*.py`,
  `ai/.../extraction/pictures.py` and `many_columns.py`, `web/src/components/termsFill.ts`,
  `CompanyTermsForm.tsx`, `TermsDropReading.tsx`, `bola/BolaReadingAnswer.tsx`).
- **Terms of business at a glance** ✅ (1.297.0): one rate stands as its
  figures side by side (fee, guarantee, payment terms, and the salaries it is
  for when it has a limit), several as a table by salary; the conditions kept
  with them (the notes) are a line each, in their own order, beside what they
  are about: Fee, Payment, Replacement or refund, Tax, Introductions, Contract
  staff, Cancellation, The agreement, Other (`TermsView.tsx`,
  `termsNotes.ts`).
- **Terms and benefits documents** ✅: under a client's terms of business
  and under its benefits, drop or choose files to keep there (the signed
  terms, a benefits brochure: PDF, Word, text or a picture), each with who
  added it and when, to download, or to be read again by Bola into the form
  above (the star, 1.298.0). Anyone who may edit companies can add
  them; deleting is a permission of its own (`companies.documents:delete`,
  owners and admins to start with), which an owner can give to any role in
  Settings, Roles and access.
- **Files of a contact, a job or a placement** ✅ (1.304.0): a contact's
  Files tab, a job's Job details (Other files, below its job description
  files) and a placement (the paperclip on the Placements page, and its card
  on the candidate's job) keep any file: drop or choose a PDF, Word, text or
  picture, view it, download it. Those JobAdder had come with the JobAdder
  import, marked From JobAdder, with their type and date there. Whoever may
  change the record can add; deleting is a permission of its own
  (`attachments:delete`, owners and admins to start with). A placement's
  files are shown only to those who see its salary and fee.
- **Company categories and card** ✅: each company is in a category
  (Signed client, Prospective client, Unknown, VIP client to start with),
  set from Settings, Dropdowns & categories, Company categories: rename them, add your
  own and choose each one's colour. A company's page opens with a card in
  its category's colour (like a candidate's): its name, category (also
  down its right edge), type and industry, where it is based, size and
  website; one click on a category changes it; and its fee (a range when
  it depends on the salary), guarantee and payment terms and open jobs, and,
  for those who may see fees, its **billing**: the fees of placements on all
  its jobs that stood (not fallen through or cancelled), this year and all
  time in the agency's time zone (`GET /v1/companies/{id}/billing`; only the
  applications ever placed on its jobs are looked at). Below the card, tabs
  as on a candidate's page: Details, Terms & benefits, Jobs, Contacts,
  Activity; each fact is shown once. While the edit form is open the card is
  read-only, so a click there never makes the form's save stale.
  The company list shows each one's category as a coloured chip and can be
  filtered by it. For those who may change it (`companies:update` and
  `companies.category:update`) the chip is a dropdown, on the row and on the
  details beside the list (1.302.0): what is picked is saved at once, over the
  company as it is at that moment, and the list, its views' numbers and what
  happened lately are read again.
- **Adding a company from its addresses** ✅: on "Add company", typing its
  LinkedIn page or website fills in a name guessed from the address (e.g.
  "linkedin.com/company/maju-foods" → "Maju Foods"; typing a name takes
  over). Saving with a website reads it at once (below): what it says fills
  the details left empty (phone, address, city, country, size, registration
  number, description) and replaces a guessed name with the company's own;
  what was typed stays, and differences are suggestions. The server never
  reads LinkedIn; with the HyPlug LinkedIn companion in the recruiter's
  browser, the company's About page there is read by itself as soon as its
  LinkedIn page is in the form (name, size, website, overview; CV Studio's
  access rules stop it at any sign-in, check or restriction), and a company in
  HyPlug with a LinkedIn page has **Update from LinkedIn** (1.212.1): what
  LinkedIn says replaces what differs, the name staying, until Save. LinkedIn's
  industry is kept only as a hint.
  On Add company, **Find on LinkedIn** (the form's first row since 1.212.1) searches LinkedIn by the name typed
  (through the companion) and lists up to 5 companies with a ↗ link to each;
  picking one fills the LinkedIn page and Name and then reads its About page
  as above (website, size, about, city, country). A LinkedIn page another
  company already has is named and blocks saving.
  **Edit company** has the same search (1.261.8) while the company has no
  LinkedIn page, or once its page is emptied, with the company's name in it.
  The page picked is read by itself and fills only the boxes still empty,
  never the name; a line says what was filled in and what LinkedIn says
  otherwise and was left (**Update from LinkedIn** replaces that). Picking
  another, or taking the page out, takes along what the first filled in. When
  LinkedIn finds nothing, fails or is slow, the way on is **Paste its page**;
  without the companion one quiet line says how to set it up.
- **When LinkedIn cannot do it, by hand** ✅ (1.254.4): wherever LinkedIn
  helps to add someone or something (Add company and its quick form on a job
  or contact, Find HR's new company, a new contact, a profile's **Get PDF**),
  one calm message says what happened, that nothing typed is lost, and offers
  the way on: **Fill it in by hand** puts the cursor in the form's first empty
  box (opening More details only when every box in sight is filled; after a
  search, not the LinkedIn page, which LinkedIn could not find), with the
  name looked for on LinkedIn in Name when that is empty or holds an earlier
  spelling nobody typed there; **Try again** comes
  second. After a wrong pick, how a search for another company went is said
  too, and by hand then takes out the picked company's page and what it filled
  in, never what was typed. A reason is given only when the person can do
  something about it: sign in to LinkedIn when it asks for that, check the
  sign-in when the companion's tab was moved away or the page not confirmed,
  look at LinkedIn when it shows a limit, refresh the page, wait for another
  check. The same message covers no company found by the name, and a
  companion that is missing or too old (setting it up comes second). The form
  is never locked while LinkedIn is read, and an answer fills only empty
  boxes (**Update from LinkedIn**, on a company or contact in HyPlug, replaces
  what differs but not what was typed since the click). After 10 seconds it says LinkedIn is slow; HyPlug gives up after 35
  seconds for a search or a company's page, 45 for a contact's profile (two
  pages) and 100 for a profile's PDF, stops the companion's work so it is free
  for the next one, and leaves a late answer unused. The failure still goes to
  Settings › Problems.
- **AI industry pick** ✅: a new company without an industry is given the
  closest of the agency's industries or subindustries (Settings, Industries),
  picked by the AI from its name, website, what it says of itself (its
  website or LinkedIn overview, read first when there is a website) and
  LinkedIn's industry as a hint. The AI answers with a number from the
  list, so it never invents an industry; a company whose industry was chosen
  keeps it, and anyone may change the one picked. Its tokens count towards
  the monthly AI allowance.
- **Auto-fill from the website** ✅: "Fill in from website" on a company's
  page queues a job that reads its home page and its contact page (a link
  with "contact" or "hubungi"), only where robots.txt allows, through the
  same guarded HTTP client as webhooks (no private addresses in production,
  size and time limits). It reads schema.org Organization data (legal name,
  phone, address with postcode, city, country, number of employees as a size,
  description), the page's own description, `tel:` links, and a Malaysian
  registration number (labelled, or in brackets after "Sdn Bhd"/"Berhad").
  Details already recorded the same way are left out. Each one is a
  **suggestion with its source**, shown next to the current value; a person
  accepts it (the company is changed by the usual rules and the audit entry
  names the source) or dismisses it. Reading again replaces the suggestions
  still waiting. Why a reading failed (site down, robots.txt) is shown. Later:
  AI extraction from the page text (with 5.3), data providers (Apollo, Google
  Places) and the business registry, as more sources of suggestions.
- **Contacts** ✅: people at companies (hiring managers, HR) with job title,
  email, office phone, mobile, LinkedIn, status (works there / has left) and
  notes; listed on their company's page. Each has a **role** (Hiring manager,
  HR to start with; Settings, Dropdowns & categories, Contact roles: rename them, add your
  own and choose each one's colour). A contact's page opens with a card in
  their role's colour (like a candidate's): name, whether they still work
  there (one click to mark them as having left), job title and company, the
  role down its right edge (one click on a role changes it), and email,
  mobile and office phone; below it, tabs (Details, Employment check, Email,
  Activity). The contact list shows each one's role and status as chips,
  filters by role (or "role not set") and status, and pages with "Show
  more". A role must be one of the list's (hidden ones count); a role or a
  company category still in use can be hidden but not removed in Settings.
  The **email check** runs whenever an
  email is added or changed: the format, whether the domain receives mail (its
  MX records, looked up with a 3-second limit outside any database
  transaction), and shared (`hr@`) or disposable addresses. The result is
  **valid**, **risky**, **invalid** or **unknown** (lookup failed: "Check
  again"), with the reasons in words.
- **Email verifier** ✅ (CV Studio's, in Go: `platform/mailcheck`): **Verify
  email** on a contact, **Verify emails** on a company's contacts. In the
  background (`contact.check_mailbox`) it asks the contact's mail server, on
  port 25, whether it takes mail for the address and for a made-up one beside
  it; no email is sent (never DATA, AUTH, VRFY or EXPN). Only public addresses
  are contacted, with verified TLS when offered, bounded replies and 25
  seconds per check, two at a time and one per domain. Results: **mailbox
  exists** (and a made-up one is refused: delivery is still not guaranteed),
  **accepts any address** (catch-all: a caution, not a verdict), **bounces**
  (the server says the mailbox does not exist, 5.1.1, or Microsoft 365's
  directory rejection on a Microsoft 365 server; or the domain takes no mail)
  and **not confirmed** (the server restricts checks, greylists, is full or
  unreachable: never counted as invalid). A busy server is asked again once,
  two minutes later, comparing the domain's servers, about the same made-up
  mailbox (kept 4 hours). Contacts whose email bounces are marked in red in the
  company's contacts, with a count. Servers often block port 25 from homes
  and clouds: then every answer is "not confirmed", never a wrong "bounces".
- **Employment check on LinkedIn** ✅ (CV Studio's, with the **HyPlug
  LinkedIn companion**, `extension/linkedin-companion`; each person downloads
  it from **Settings › LinkedIn companion**, which shows the install steps and
  whether this browser is connected; the zip is built with the web app, so it
  always matches it; from 1.4.0 it **updates itself**: **Update the
  companion** there, when a newer one is ready, writes the new version into
  its folder, chosen once, and restarts it, with no download; from 1.187.0
  (companion 1.21.0) an install, update or reload needs no reload of the
  tabs already open: the LinkedIn, WhatsApp Web and connected HyPlug tabs get
  the new version's page scripts at once, so Import CV, Create job, Add to
  HyPlug, the side panel and HyPlug's calls keep working, and the copy Chrome
  cut off clears its buttons away (nothing shows twice; "Reload WhatsApp
  (press F5)" only when the new copy could not be put in); from 1.83.0 it
  can be put on the **Chrome Web Store**, unlisted, as *HyPlug Companion for
  LinkedIn*: each HyPlug build packages it and serves its privacy page, and
  Chrome then updates it, docs/playbooks/chrome-web-store.md; from 1.84.0 the
  companion page offers **Add to Chrome** first once the store has published
  it (until then, from 1.84.3, the download stays first and the page says
  Google is reviewing it; published, unlisted, so offered first from
  1.102.1), and a companion update merged into main goes to
  the store for review by itself, from main only and only a higher version,
  with Google's answer shown when it refuses; from 1.200.0, companion 1.22.0,
  the store's companion connects to hyplug.co by itself when installed,
  updated or Chrome starts, if that address answers as a HyPlug, and stays
  off once disconnected in its popup): **Check employment on
  LinkedIn** on a company's contacts (or **Check on LinkedIn now** on one
  contact). The companion, a browser extension connected to this HyPlug
  only, reads each contact's LinkedIn profile in the recruiter's own browser
  (with their LinkedIn sign-in; the server never reads LinkedIn), in a
  background tab it closes afterwards, unless the recruiter looked at it. It
  takes the dates of their time at the company's exact LinkedIn page (by its
  link and LinkedIn's number for the company, kept once read: see Find HR;
  never by a similar name or job title), as precise as shown: still there since 2021-06, left in 2025-08, or
  unclear (collapsed, missing or ambiguous roles). The server makes each check
  (bound to the contact, their profile and the company's page; answered only
  by whoever asked, within 15 minutes) and checks the dates make sense. A
  contact whose time there ended, with no current role there, becomes **has
  left** (audited; change it back with Edit); unclear changes nothing. The
  company's contacts show what LinkedIn showed under each status. A role
  typed in on LinkedIn (linked to no company page, shown with a grey logo)
  matches by the company's exact name, in HyPlug or on its LinkedIn page
  (case, punctuation and legal suffixes such as Sdn Bhd aside; never a similar
  name): the result says "matched by the company's name" and never marks the
  contact as left (mark them yourself with Edit if right). When their
  Experience has loaded and no role is at the company's page or name, the
  check says so instead of waiting for it; when LinkedIn never finishes, it
  names what it did not show (the Experience section, the roles, or the dates
  at the company) (companion 1.5.0).
- **Follow leavers** ✅: when LinkedIn shows a contact has left, the companion
  also reads their current roles elsewhere (up to three: company, LinkedIn
  page, title, since when). The contact shows **Now at ...** with **Add at
  ...**. The company here with the same LinkedIn page is certain, so they are
  added there at once; otherwise the companies whose names match are offered
  (the same name, legal suffixes such as Sdn Bhd aside, first), with **None of
  these: create ...**, and with no match it asks before creating the company.
  The one chosen gets the LinkedIn page if it had none, so the next move is
  found by it. The person is added there as a new contact (their old address
  is not copied: one is guessed from their new colleagues' and verified) and a
  lead note is written on the company; the old record is marked as having
  left, so nothing is sent there any more. The same **Add at ...** follows the
  current job read from a LinkedIn profile PDF (dropped before 1.307.0;
  Employment check). The old company's open jobs that had them as contact are listed as needing a new
  contact.
- **The companion beside the page** ✅ (1.149.0, companion 1.14.0, as Kano's
  DOCK): the companion's icon › **Dock** (until companion 1.16.1, *Open beside the page*) docks it in Chrome's
  own side panel (Chrome 116+), next to every tab in that window, with nothing
  on the page covered (Chrome narrows it). The panel says whether this
  browser's HyPlug is connected, open and signed in (**Open HyPlug in a tab**
  or **Show HyPlug**), and which LinkedIn profile the window's tab in front
  shows (the name from its tab title, the profile's address), following the
  tab chosen. **Undock** closes it (Chrome 141+ directly, older Chrome by the
  panel closing itself); Chrome's settings choose its side (Settings ›
  Appearance › Side panel). The companion's worker answers only its own
  panel page (no tab, exactly `panel.html` of this extension; the page is not
  web-accessible, so no site can frame it); no floating widget is drawn in
  pages. It needs Chrome's `sidePanel` permission, which shows no warning: a
  store install updates by itself, a companion loaded from a folder is updated
  to 1.14.0 by hand once (its self-update refuses a wider manifest).
- **Add to HyPlug, from the side panel** ✅ (1.150.0, companion 1.15.0): on a
  person's LinkedIn profile, the panel's **Add to HyPlug** makes them a
  candidate with one click: the person the panel shows (if the tab has
  changed meanwhile, the panel says so and adds no one). The open HyPlug tab
  (signed in) is asked first whether this person may import CVs
  (`intake:create`) and whether the profile is in HyPlug already, across the
  whole company (a colleague's candidate the recruiter may not see counts,
  without their name); then the companion saves LinkedIn's own PDF of
  it, as **Get PDF** does (a background tab, never in Downloads), and hands it
  to that tab with the profile's address. HyPlug imports it as a LinkedIn PDF
  (kept with the Outlook and WhatsApp imports, so the bell shows it, *From
  LinkedIn*), read
  like any CV; the candidate keeps the profile's link and their **Source** is
  LinkedIn. The panel shows each step (asking HyPlug, saving the PDF, HyPlug
  reading it) with **Stop** until the file is with HyPlug, then **Added:
  <name>** or **Already in HyPlug: <name>** with **Open** (a new tab beside
  HyPlug's, so nothing unsaved there is lost), or why not: no HyPlug tab,
  signed out, not a profile, a role without imports. Closing the panel does
  not stop it: opened again, the panel shows how it goes and how it ended.
  Nothing is kept by the companion; the PDF passes through memory only.
  Since 1.151.1 (companion 1.16.1) the button sits in the profile card,
  directly under the LinkedIn address. From 1.187.0 (companion 1.21.0)
  **Put on a job** under it lists HyPlug's open jobs (only to someone who may
  put candidates on jobs): the job chosen goes with the add, the new person
  (or the one already in HyPlug) is put on it with the recruiter's own
  permissions, and the panel says **Added: <name> · on <job>**, or why not
  (on it already, a colleague's candidate, the CV still being read). Left at
  *No job: just add them*, nothing changes.
- **The companion keeps working when LinkedIn changes** ✅ (1.187.0, companion
  1.21.0): where things are on LinkedIn's pages (the CSS selectors its readers
  use) is one table in the companion (`linkedinfind.js`), and HyPlug serves the
  same table as its **page locations** (`GET /v1/companion/page-locations`,
  the file `backend/internal/modules/companion/pagelocations.json`, shipped
  with the server). When LinkedIn changes a page, fixing the file and raising
  its version, then **updating the server**, fixes every companion within the
  hour, with no new companion and no Chrome Web Store review. The companion
  asks through the open HyPlug tab when it starts and about hourly, keeps the
  last answer, and uses it only when it is newer than its own and passes every
  check (selector strings only, at most 12 of 300 characters each, no markup,
  nothing ever run); on any error it uses its own. A read LinkedIn redraws
  half-way is read again (twice at most). Each read is counted, worked or
  failed (counts only, by read and companion version), and a failed one sends
  the page's **outline** (tag names, ids and classes, how deep: never text,
  names or links). **Settings › LinkedIn companion** shows owners and admins
  the last 7 days, the failing reads marked, with **Copy page outline** for
  whoever fixes the file, and the server's alert email (HP_ALERT_EMAIL) says
  when a read failed 5 times in a day, more often than it worked. There
  owners and admins can also turn each companion action **off for everyone in
  the agency** (Connect + note, Add to HyPlug, Import CV and Create job on
  WhatsApp Web and in LinkedIn messages, Save this job ad: its own permission,
  `companion.actions:manage`, written to the audit log): the companion then
  disables it with *Turned off by your HyPlug admin for now.* until it is
  turned on again (asked again before a click when the last answer is over 5
  minutes old).
- **Early warning when LinkedIn changes a page** ✅ (1.207.0, companion
  1.23.0): a failed read sends a private **page sample** (`pagesample.js`):
  the page's elements with their classes, roles and LinkedIn's own words, but
  every name, number, email, phone, salary and link reduced to a shape
  ("Aa·5", "/in/*") and the values HyPlug asked for to `{{company}}`,
  `{{country}}`, `{{keywords}}`. The server checks it again word by word
  (`samplewords.json`, the same list) before keeping the newest per read and
  companion version, 30 days, audited with counts only. Owners and admins see
  **LinkedIn changed <read>** in Settings › LinkedIn companion and on
  Problems, with **Copy page sample** (as HTML, for a developer) and
  **Suggest a fix**: the agency's AI (counted as *LinkedIn fixes*) proposes
  new selectors only for the places that found nothing, the AI worker checks
  each against the sample (soupsieve; none that finds nothing or an absurd
  number) and HyPlug shows it plainly ("Find HR result cards: 0 found → 10
  found in the sample") with **Apply** / **Dismiss**. Apply serves the
  agency's page locations with the new selectors first and the old ones
  after, at a version above the server's file, so every companion of the
  agency uses it within the hour; **Undo** takes it back. When no selector
  can fix it (every place is still found, or nothing safe was suggested), it
  says *No safe fix found — copy the page sample for a developer*.
  The latest failure comes first, marked **Latest** (1.254.1). Those of
  companions older than the newest one in use are folded under *From older
  companions*, as updating comes before copying them, but never one with a
  fix in force or waiting to be decided on.
- **LinkedIn reads hold when LinkedIn redesigns a page** ✅ (1.277.0,
  companion 1.27.0): every page is also read a second way, by what a redesign
  does not change: LinkedIn's addresses, the page's title, the words a person
  sees and which stand together. It steps in about 6 seconds after a page
  loaded that the companion's own readers find nothing on (they gave up after
  15 to 20), and gives an answer only when two signs agree on whose page it is.
  An answer of the companion's own readers goes out unchanged; only when the
  page clearly names another company, job ad or person is nothing saved, and it
  says so. A current role it sees but cannot read for sure is told as such, not
  as no role. Such a read shows as **Coped** in Settings › LinkedIn companion, and HyPlug heals
  the companion's own reader meanwhile. No AI, no new permission, nothing
  pressed or opened beyond before. Tried on made-up pages redrawn some 30
  ways (`extension/linkedin-companion/test/drill`). Not read so: job results
  LinkedIn numbers without a link, and most of a page not in English.
- **LinkedIn reads heal by themselves** ✅ (1.264.0, companion 1.26.0): the
  companion finds places on a page in more than one way (**find recipes**:
  "the paragraph saying Industry, then the first paragraph of the part after
  it"), checks that what it found is the right kind of thing (never a company
  named "Overview", never a whole card as a name), and falls back to a general
  way when LinkedIn redrew the page. HyPlug hears which reads only coped that
  way and which gave something unsure: **Coped** and **Unsure** beside Worked
  and Failed in Settings › LinkedIn companion. When a read failed 3 times in a
  day, at least one time in 5 (LinkedIn often changes a page for some people
  first), on 2 different pages, HyPlug makes a fix by itself: from the private
  samples of the pages it failed on and of pages it still worked on, first
  without the AI, then with the agency's (*LinkedIn fixes*, 3 asks a day at
  most). A company page with nothing filled in but its name is no change of
  LinkedIn's, and neither is a page only a companion older than the agency's
  newest (or than 1.26.0) cannot read: nobody is told to call a developer, the
  read's card says **Update the LinkedIn companion**, and what the older one
  met never holds back healing what a newer one meets.
  A read that never fails but keeps coping or giving something unsure
  is looked at the same way, once a week. Every candidate is scored on all
  those pages: it must find the right thing where the read failed (never
  another company's name, one result of several or the wrong link) and the
  same thing as before where it worked (a search with one result or a job ad of
  three lines is no less right for being short, and a line LinkedIn moved is
  never taken for the one that stood there before); what is inside something gone, which
  the read never came to look for, is fixed with it.
  **When LinkedIn changes a page** in the same settings says how far HyPlug
  goes (its own permission, audited):
  - *Try a fix by itself* (the default): a sure fix (right on 2 or more failed
    pages from 2 people or 2 days, and on a page that worked; 6 places at
    most; no place that decides who or what is read) is **tried** by the
    agency's companions only, for an hour at least and two days at most. It is
    kept when the read works again, and taken back within minutes when the
    read still fails, another read gets worse, or 2 companions stopped trying
    it. Two taken back in a week pause that read for a week, and one an owner
    or admin said no to is not tried again by itself for a month.
  - *Only suggest a fix*: made and checked, applied by an owner or admin.
  - *Do nothing until I ask*: as before 1.264.0.
  The panel shows each fix with its **checks** ("Right on all 3 pages the
  read failed on from 2 people · 2 pages it worked on read the same"), and
  **Keep it now** / **Stop** during a trial, **Apply** / **Dismiss** when it waits (and why it
  does), **Undo** once kept. Owners and admins are told in the bell when a fix
  was kept, taken back, waits for them or needs a developer, and the server's
  alert email names a read for as long as it goes wrong with a developer needed
  or the fixes taken back (a fix kept is no problem, and not in it). An applied fix the companions keep falling back
  from is undone by itself. A fix is **data that only finds elements**, checked
  by the server and again by the companion: never code, an address to open, or
  one of the places that say what the companion clicks, types in or scrolls
  to (fixes of those made before 1.264.0 are no longer used, and the bell says
  so). A companion
  before 1.26.0 gets the applied selectors as before and no trial.
- **One candidate per LinkedIn profile on import** ✅ (1.150.0): a LinkedIn PDF
  imported with its profile's address (the side panel, or a link pasted in
  Import and **Get PDF**) is skipped as *already in HyPlug*, linked to the
  candidate who has that profile, however its address is written (a country's
  subdomain, case, `/en`, a query) and whoever may see them (a colleague's
  candidate is not named to someone who may not see them); imports of one
  profile at once make one candidate. A pasted link's **Import anyway** sends
  the PDF without the link, so it is not checked again. The new candidate
  keeps the link at once, not only if the PDF's text has it.
- **Connect + note, from the side panel** ✅ (1.151.0, companion 1.16.0, Kano's
  LI feature in full): on a person's LinkedIn profile in the tab in front, the
  panel's **Connect + fill note** presses that profile's own Connect (in its
  top card or its More menu; never a suggestion's or anyone else's Invite,
  in the rail or the main column; also on LinkedIn's server-driven More
  popover and a top card that is no section, as Kano finds them), only
  while the tab still shows that profile and its top card is that person's
  (from 1.260.1 its own links say so, else its name, address and title
  together; otherwise nothing is pressed, and it says to open the profile in
  a new tab). Any section of a profile (/details/…) on any
  LinkedIn host counts as the profile; Recruiter and Sales Navigator pages
  are said to be unsupported. Then
  **Add a note**, and fills the note, checking it went in and is on screen.
  The note box counts against its limit as you type (300 by default, any
  whole number from 1, at most 3000; an emptied field is refused); saved notes (save, choose, delete after asking;
  one per name, sorted, the choice remembered) fill in {name} or {first},
  {fullname} or {full} and {last} from the profile's name. **Auto-send** is
  off: you press Send on LinkedIn. Turned on, the companion presses Send
  once, only in the invitation it opened, after checking the name and note
  again, and never twice. What happened is said in plain words (note filled,
  sent, no Connect, Pending, ...). Limits the recruiter sets under **Limits**,
  any whole number with no maximum: invitations a day (20 by default), in the
  last 7 days (80) and seconds between two (60, plus a random extra of up to
  half); **Back to the defaults**; a note while one is looser than its default
  that LinkedIn may restrict the account (only a note). Today's and the
  week's counts show beside them. Every invitation the companion opened is
  remembered (the profile's address and the time, in this browser), so no
  one is invited twice (and Pending on LinkedIn is said); **Clear history**
  forgets the addresses, not the counts. A run that pressed Connect but
  stopped short, where the answer says to try again, may be tried again for
  that person the same day, counted once (a retry that pressed nothing
  leaves the first run counted). Connect acts on profiles on
  www.linkedin.com only (another LinkedIn host is said up front). LinkedIn's weekly-limit and
  security dialogs stop Connect for the rest of the day, showing LinkedIn's
  own words (**Carry on anyway** after asking); its email-required and
  unable-to-send dialogs are about that one person, who is not tried again,
  and the next profile goes ahead. A "close to the weekly limit" warning
  inside an invitation is no stop. A run is counted from the moment it starts, so a tab reloaded
  mid-run still counts and two clicks at once never both run. **Stop** ends
  a run at its next step, never after Send, and holds when pressed before it
  began. One click,
  one profile: no list, no queue, no timer, nothing started while the
  panel is closed (a run already started finishes, and the panel shows it
  with its Stop when opened again, in any window). LinkedIn may still restrict an account that sends many
  invitations, however they are sent: the panel says so while a limit is
  looser than its default. The panel shows the profile in front, with a
  compact **Add to HyPlug** under its LinkedIn address (and how the add goes
  under it, in the same card; no button off a profile), then the Connect
  card, always shown (1.151.1: no Add | Connect tabs). Its header shows HyPlug and its version over a dot and a short word:
  *Connected* in green while HyPlug is connected and signed in (the address
  only in its tooltip), *Signed out*, *HyPlug not open* or *Not connected*
  with what to do below it otherwise. Each result is said once.
  Only the {name} · {fullname} · {last} hint is written out; Auto-send and
  the defaults explain themselves in a tooltip, and status, warnings and
  results show only when there is one.
- **Fresh contact data** ✅: a new or changed email is verified at once; a
  verified address is checked again every month while the contact works
  there (not if nothing changed it sooner, nor for someone who left). The
  company's LinkedIn check only checks contacts due (never checked, or 90 days
  since), with "Check them again too". Contact lists show how long ago each
  address was checked.
- **Stale records** ✅ (1.55.0): a contact or company nobody touched for a
  year (not edited, no note written on it, no email sent to the contact from
  HyPlug or from Outlook Mail (once Outlook confirms it went: its To and Cc
  addresses, and the contact its conversation is linked to), no job opened or
  changed for it, its owner or salary budget included; a contact touched
  touches their company; automatic work such as the monthly email check does
  not count) shows "Not touched in a year" beside its name. A record's touch
  is written at most once a day, and a batch of emails touches its contacts
  and companies once each, in order, at the end. The Contacts and Companies
  lists filter to them (the "Not touched in a year" pill; `?stale=true`,
  exports too), and the first morning email of each month says how many
  there are, with links: contacts to those with `contacts:read`, companies to
  those with `companies:read`; each person can turn the line off in Settings
  › Your account (kind `stale_records`). Nothing is changed or hidden: what
  to do with them is the recruiter's call.
- **Emails that would not arrive** ✅: the composer warns about recipients who
  left or whose mailbox is gone (`POST /v1/contacts/address-check`).
  Automations do not send to them (`EMAIL_UNDELIVERABLE`): the run is skipped
  and the recruiter gets a task to update the company's contact for the job.
- **Email suggestion** ✅: for a contact without an email, the address their
  colleagues' addresses suggest (first.last@, flast@, first@ ... at the
  company's main domain; at least two colleagues agreeing, no tie), with
  **Use and verify**. A guess, until verified.
- **Real bounces** ✅: after an email goes through a connected **Microsoft
  365** mailbox, its inbox is read 15 minutes and 2 hours later
  (`email.bounce_scan`) for bounce notices ("Undeliverable: ...") naming one
  of the recipients exactly. The email shows **Bounced** and from whom; that
  contact's mailbox is marked as gone (and stays so through monthly
  re-checks). Notices are not kept. Gmail (connected to send only: reading
  needs Google's restricted scope and review) and SMTP mailboxes are not read.
- **Employment check** ✅ (a tab on a contact's page): whether a contact still
  works at their company. Since 1.307.0 (the owner: "remove the drop LinkedIn
  profile, change it to a search bar to search for them on LinkedIn, then
  extract their LinkedIn URL onto contacts") it is **On LinkedIn**: a contact
  without a LinkedIn page gets the same search as Add contact, with their name
  typed in: **Search** lists the people LinkedIn finds at their company, the one
  picked (or a profile's link pasted into the box) is kept on the contact at
  once, and the companion checks at once whether they still work there (the
  check above). Only the link is taken over, not the name or title. *Not them?
  Search again* picks another. A company without its LinkedIn page is pointed
  out, with the way there. A check counts only for the profile and the company
  it was made with: once either is changed, the lists and the contact's page no
  longer go by it. **From their LinkedIn PDF** shows what was read from a profile's
  PDF dropped there before 1.307.0 (More > Save to PDF). The AI worker read its
  text and jobs with the CV
  rules (no AI, `contact.read_linkedin`); the jobs were kept, the PDF deleted.
  The current job is compared with the contact's company, ignoring "Sdn Bhd",
  "Berhad", "(M)" and the like: **still at** the company, **no longer at** it
  (with where they are now and since when), or **no current job**. A profile
  whose name, or LinkedIn address, is not the contact's is flagged as perhaps
  someone else's; a missing LinkedIn address is filled in from it. The
  comparison is made when shown, so it follows the contact's company.

## 1.5 Job ads puller ✅

Finds companies that are hiring, as business development leads (the
**Leads** page, on the top bar; owners, admins, recruiters and
sourcers). The page has tabs: **Job leads**, the one list of every lead
whatever brought it in, **Today** (1.179.0), the morning inbox of the freshest
leads, best first, with the morning search of JobStreet and **Lead finder**
(the open leads that suit one candidate's CV) under it, **Clients**, and **Sources**, the feeds and careers pages checked every
day. How it is built:
[leads.md](leads.md).

**Legal note:** automatically scraping LinkedIn or JobStreet breaks their terms
of use, and LinkedIn takes scrapers to court. The puller only uses sources that
are allowed:

1. **Public job board feeds** that companies publish for their own sites:
   Greenhouse, Lever, Ashby and SmartRecruiters (enter the board name, or
   paste the board's address).
2. **Careers pages** whose jobs carry schema.org JobPosting markup (the markup
   companies add for Google for Jobs). The site's robots.txt is respected
   (`HiringPlugBot`), and a page without markup is reported, not guessed at.
3. **Ads saved by hand**, from anywhere (LinkedIn, JobStreet, a newspaper):
   company, job, where, the ad's address and notes.

Sources are checked when added and then every day (or with the "Check now" icon). Each
opening becomes a lead with its company, title, location, link and posting
date; one listed again is updated, and one no longer listed is marked closed
(and reopened if it comes back). Each source shows its open openings, when it
was last checked and why a check failed. A lead can be linked to a company
record. Fetches never reach the server's own or private networks. Next:
licensed job-data providers.

**One list for every lead** ✅: Job leads shows each lead's company, job (its
**↗** opens the ad, with the site it is on beside it), where, when it was
posted (or "seen <day>" when the ad gives no date), its status and Find HR.
Leads come from two sites, LinkedIn and JobStreet (1.164.0, until another is
wanted), so the toolbar is short: words, **All · LinkedIn · JobStreet**,
status (new, to contact, contacted, following up, became a client, ignored;
a lead made into a job is marked became a client: **Create job from this
lead**, below),
**★ My favourites** (each user stars their own leads) and **Closed too**
(ads no longer listed are hidden until it is ticked), then **Find new ads**
(1.169.0, one button for Find on LinkedIn and Find on JobStreet: on the site
the pills show, or with All, the site chosen from its menu; the pills only
filter the leads saved) and **+ Save a lead**. Whom Lead finder
found a lead for is in the lead's panel (**Found for**), not the list. **Folders** ✅ (1.167.0,
as CV Studio's Job Leads had): the folder tabs over the list (**All leads**,
your folders and those shared with you, **+ New folder**) work as on
Candidates: click rows to choose them (Shift and Ctrl/⌘ for more), then **Add
to folder ▾**, or drag them onto a folder; an open folder lists only its leads,
with the other filters too, and its header shares, renames or deletes it
(deleting a folder never deletes its leads). 100 leads show at a
time; **Show more** brings the next. Clicking a job opens its panel beside the
list: where and when it came in, a status, a **follow-up date** and notes
saved together (a due follow-up shows in red in the list), the star, Open the
ad, Find HR, and the ad's text when it was kept (from Lever and Ashby boards,
careers pages, pasted when saving by hand, or read by the companion; up to
16,000 characters, with a note when the ad was longer). **Create job from
this lead** (1.188.0, for those who add jobs and change leads) opens Add job
on Jobs filled in from the lead for checking (title, company, place, the ad's
text as the description); adding it links the job to the lead and marks the
lead as became a client, and the panel then shows **Job** with a link to it
(one job per lead; see [leads.md](leads.md)). **Pitch** (1.283.0), beside a
candidate who fits the ad, opens an email to the company, already written:
their role, the skills the ad asks for, where they live and their notice,
never their name, employer, contact details or pay, and without AI. It goes to
the company's HR contact; with none, Find HR, or copy the message and press
**I sent it**. A person always reads, changes and sends it. The lead then says
who was pitched and when, turns to contacted (a follow-up four days on), and a
job made from it takes whom you pitched. No button, but the reason, for
someone who works there, was on one of its jobs, was pitched there in the last
90 days, or is placed or not looking; and when the company has that job open
with you already, the lead links to the job. New ads your candidates fit show
on one person's Today list as **Worth a pitch** (the client's owner, else the
candidate's recruiter, else who saved the ad), clients first, three at a time;
never another recruitment agency's. **+ Save a lead**
takes the ad's text too. One ad is one lead: the same ad saved again (a
LinkedIn job however its address is written, or any address with tracking
parts such as `utm_source`) is refused with **Open its lead**, and a source
that later lists an ad saved by hand takes that lead over instead of adding a
second (recorded in the audit log; an opening shown only on a careers page,
without an address of its own, takes nothing over). A source's daily check
keeps an ad's text as it was first saved. HyPlug's server never reads
LinkedIn or JobStreet.

**LinkedIn jobs** ✅ (1.159.0, the LinkedIn companion 1.17.0; the owner: "job
leads are meant to crawl leads from linkedin", "One ad per click", "Save only
the ones I pick"): **Find on LinkedIn** in Job leads takes job keywords, a
location, maybe a company and how many pages (3, up to 15), and the
companion reads that LinkedIn job search in a background tab of your own
browser (kept open), page by page, with "Page 2 of 5, 48 jobs so far" and
**Stop**; or **Use a search already open**. A lead's panel offers **Jobs at
this company on LinkedIn**. The jobs read are a list to pick from, each
marked **Already in Leads** (the same ad, or the same company and job title;
it opens that lead) or **New**, with filters and Select all or none; **Save
selected** saves only those picked, as leads from LinkedIn (a posted day
only where LinkedIn gives one), and says "Saved 12, 3 already in Leads".
**Read ad** on such a lead keeps the full description of the ad open in a
LinkedIn tab.
In the companion's side panel, on a LinkedIn job ad, **Save this job ad**
saves it in one click, with its full description, and says **Saved to
Leads** or **Already in Leads** with the job's name and **Open in HyPlug**. **LinkedIn**
and the search words find them all; with none yet, the
page says how to bring some in. An older companion is asked to update to
1.17.0. Details: [leads.md](leads.md).

**Clients: follow your clients and pull their LinkedIn job ads** ✅ (1.168.0,
as CV Studio's Signed clients): Leads › **Clients** lists the agency's
companies in the categories ticked over it (to begin with those that say
client, never a prospect: Signed client, VIP client), with their category,
whether HyPlug has their LinkedIn page, and when their ads were last pulled.
**Follow** the ones you want (each person their own, as many as they like).
Tick followed companies (up to 15; the first 15 to begin with, remembered on
this computer), choose **Pages each** (1 to 5) and **Save picked into** a
folder, and **Pull job ads**: the LinkedIn companion reads each company's
LinkedIn jobs in turn (LinkedIn's number for the company is read once from its
page and kept for the whole agency, 1.254.9), saying which company and page it
is on, with Stop; a company that fails is said and the next goes on. When kept
numbers show no job, or their search fails, "No jobs found at …" offers to check those companies'
LinkedIn pages again. The jobs found are listed to pick, as
in Find on LinkedIn (those in Leads already marked); only those saved become
leads, into the folder chosen.

**Why a lead is hot, and one lead per job** ✅ (1.170.0): under each job,
**Your client** (its company is in a client category), **Hiring 4 roles**
(jobs its company has open, one per job however many sites post it), **Open
41 days** (still listed a month or more after posting: hard to fill) and
**Posted again** (an earlier ad for the job closed, then it came back). The
same job on LinkedIn and JobStreet (the company's name without its legal
words, and the title, in any case) is one lead, listed with **Also on
JobStreet ↗**; a list of one site, folder or source still shows each site's
own copy.

**A new company filled in from its LinkedIn page** ✅ (1.169.0): a job saved
from LinkedIn keeps its company's LinkedIn page (as the card names it), so the
lead's **in** opens it and Find HR's **Add as a new company** fills in its
**LinkedIn page**; without one, the companion looks for the page by the
company's name at once and picks the one company of that name. The
companion then reads the page and the form shows **From LinkedIn:** its
industry, size, website and headquarters; the company is added with them (its
city, country, size, website and about), LinkedIn's industry helping pick the
agency's own, and its website read for the rest.

**Search the internet for job ads** ✅ (1.160.0): in Settings › Integrations
an owner or admin chooses how HyPlug searches the internet for job ads: Off,
Free (no key, no cost: only the leads HyPlug has), or Tavily, Brave Search,
SerpAPI or Serper with the company's own key (each has a free tier; the key
is stored sealed and only its last four characters are shown), with a
monthly cap on searches ("12 of 200 searches used this month") and a Test
button. Job leads then has **Find on JobStreet** (1.164.0; was Search the
internet) beside the search box (a job title or company, and any country,
JobStreet's own first: Malaysia, Singapore, Indonesia, the Philippines; for
another it finds the ads for work there on those sites, and says so):
JobStreet's direct ads only (no listings, articles or other sites), each
once, best first with why; an ad already saved says **Already a lead**, and
only the ads you save become leads. Lead finder looks on LinkedIn and
JobStreet (no sites to choose) and shows the ads that suit the
candidate after the company's own leads; saving one makes it a lead found for
them. When nothing is listed, Job leads says "No leads saved yet", or "None
match "…"" with **Find "…" on JobStreet**; words typed also find the
place. With search Off or Free it explains how to turn it on.

**AI-suggested titles in Lead finder** ✅ (1.160.0): **Suggest titles with
AI** asks the company's AI for the job titles employers would put on ads for
the candidate, from the CV's job titles, skills and years only (never their
name, contacts, employers or pay); the titles ticked are searched too. It is
counted in Settings › AI usage as "Lead finder titles", and refused when the
AI is off or the month's allowance is used up.

**Find HR for a lead** ✅ (1.41.0): each lead has a **Find HR** button
(for those who may read companies and contacts) that opens a panel beside the
list, so you can work down the leads without leaving the page. A lead not yet
linked asks first which company it is: those in HyPlug with the same name
(legal form, case and accents aside: "MAJU FOODS BERHAD" is "Maju Foods Bhd")
or a much alike one are offered, up to five; **This one** links the lead.
Otherwise **Add it as a new company**: its name, and its LinkedIn page, which
**Find on LinkedIn** looks up by the name in your own browser (the LinkedIn
companion 1.6.0 or later; or paste the page). A page already on another
company is not added twice: the panel offers to link that company instead.
Adding needs permission to add companies, linking to manage leads. Then the
company's own **Find HR** runs in the panel (a linked company without a
LinkedIn page asks for it first). Closing the panel stops a scan still
running.

**Lead finder** ✅ (for those who manage leads and may read candidates and
their CVs): find open leads that suit a candidate. Search the candidate by
name (or press **Find leads**, the briefcase icon, on their page), pick one of
the CVs they sent (a formatted CV is not offered, one not read yet cannot be
picked), and optionally a target role, the places (Malaysia, Singapore,
Indonesia, the Philippines, Brunei, Thailand, Vietnam, **APAC** for the whole
region, any other country from **+ Add a country** (type its name and pick
it; your starred ones are first), or a city typed in; 12 places at most, the
internet searched for the first 3), the sites (JobStreet, LinkedIn Jobs,
Monster/Foundit, Indeed, Glassdoor, Hiredly, JobsDB, MyCareersFuture,
Kalibrr, company careers pages, other sites), and under **More options**
notes about the candidate, an industry, how many results (20, 40 or 60) and
filters: must-have words, words that rule an ad out, seniority, how recently
posted, on-site / hybrid / remote, permanent / contract / internship /
part-time, companies or industries to prefer or leave out. **Find leads**
works out the role and the job titles to look for from the CV (CV Studio's
rules; pay in the CV is left out first) and warns when the target role typed
in does not suit the CV's kind of work. It looks only through your company's
own open leads (free: no paid searches), so the sources you add decide what
it can find. A lead counts in a place by its location, its ad's address and
place names in its title (never a short code such as "ID" in the ad's text);
**APAC** means Asia-Pacific (Hong Kong, India, Australia, ... too), not
anywhere; a remote job counts when its ad says it is open to the place or
region. Words and companies to leave out are whole words in the ad's title,
company, place and opening lines ("intern" does not rule out "International"),
companies by the company's own name. Leads saved by hand without a link are
under the **Other sites** site, which is off unless ticked. Each result shows its **Search relevance** (0 to 100: how well
the ad's title, place, date and words match the search; not a reading of the
CV against the ad) and why. Results stay with the search until you pick
them: **Save** (or tick several and **Save selected**) puts the lead in Job
leads as **Found for** the candidate (a lead saved for two candidates shows
both; only those who may see a candidate see their name). **Ignore** keeps a
result out of that candidate's later searches (**Undo ignore** brings it
back); ignoring a result saved for them unsaves it, so the lead is no longer
found for them. **Link company** and **Find HR** open the Find HR panel beside the
results. Every lead (in Job leads, Lead finder and internet results) links to
its company on LinkedIn: its page when the company in HyPlug has one, a
LinkedIn company search for its name otherwise; one whose company is not in
HyPlug has **Add to HyPlug**, which offers the companies with a similar name
first, then adds it with its LinkedIn page (1.161.0). One search at a time per user; earlier searches stay listed. Next:
searching the internet (chosen per company), the LinkedIn companion saving
the ad you are viewing, and AI-suggested titles.

## 4, 5. Jobs, pipeline, interviews, matching

- **Jobs** ✅: job orders for clients (agency) or requisitions (in-house):
  company, hiring contact (must work at that company), title, status (open,
  on hold, filled, closed), location and country, work type, on site / hybrid /
  remote, openings, description and the **official intake date** (today
  unless chosen), listed on the company's page. A company not in HyPlug yet is
  added from the form's Company box (**+ Add company**: a short Add company in
  a dialog, led by a search of LinkedIn for the name typed, run as it opens;
  picking a result fills in its details, the rest folds under More details,
  shown open when one of them is mandatory or stopped the save),
  and a hiring contact from the end of the
  Hiring contact dropdown (**+ Add contact** under it, at the chosen company); once
  saved each is chosen, and what was typed in the job stays (1.201.0, for
  those who may add companies or contacts). The status is a coloured
  dropdown next to the job's title, for those who may edit jobs. The **salary
  budget** follows the salary pattern: its own permissions (hiring managers
  may see it, sourcers and viewers may not), its own table that the database
  refuses to others, and no amounts in the audit log. Job ads (the advertised
  text) come in Phase 3.
- **A job from the client's JD** ✅: drop the client's job description (PDF,
  Word or text) on the Add job form, or on a job's ads to write an ad; the
  title, the hiring company, location, country, work type and arrangement, how
  many are wanted and the description are read from it into the form (fields
  already typed are kept), to check and save. The company is chosen when one
  on record has its name ("Maju Foods Bhd" for "MAJU FOODS BERHAD"); otherwise
  the form names it, to choose or add. The rules read labelled lines
  ("Location:", "No. of vacancies:"), a letterhead as the company (never the
  title), "About <company>", "hiring 2 …" as the openings, and take as the
  title the first short line with a job-title word, past a slogan or a heading. With an AI provider (and allowance left), the
  AI reads a PDF or Word JD's details too and tells the title from a slogan or
  heading; what it gives must be text from the JD, and lines about pay are
  taken out before it sees the JD (the salary and closing date come from the
  rules only). Reading JDs counts in the monthly AI allowance.
- **Job descriptions kept with the job** ✅: every JD dropped on a job (on its
  details, on an ad, or on the Add job form it was added from) stays with the
  job under Job details: a PDF, picture or text file opens in the app, any
  file downloads as sent, and those given "Delete job descriptions"
  (`jobs.documents:delete`, admins to start with) delete it; what was filled
  in from it stays.
- **Custom pipeline stages** ✅: Settings › **Pipeline stages** (owners and
  admins, `pipeline.templates:manage`) saves stage templates, e.g. "Tech
  hiring": Applied, Phone screen, Sent to client, Tech test, Panel interview,
  Offer, Placed. Each stage counts as one standard stage (applied, screening,
  submitted, interview, offer or placed), in that order, so reports, the
  dashboard, automations, offers and placements work as before. Templates are
  created, edited (renamed, stages added, removed, moved), deleted, and one
  may be the default. A job follows the default (else the standard stages)
  until it is given its own: **Stages: …** above its pipeline (`pipeline:update`)
  chooses a template (the job keeps its own copy: changing or deleting the
  template later leaves it as it is), or changes the stages for that job only.
  The board's columns, the Steps view, the move menus and the "next" buttons
  follow the job's stages, and so does the candidate's page (1.196.5): on
  the Jobs tab each job's **Move to…** offers that job's own stages in its
  order (Shortlisted on a job whose template has it, the standard ones on
  another) and its stage tag names the stage they are in, as do the "where
  they are now" line, the client link and client email lists, and the stage
  history ("Screening → Shortlisted", a move between two stages under one
  category included; moves from before 1.196.5 are named by their category).
  A candidate in a stage that was removed (the job's stages changed, or
  another template chosen) stays in the first stage of the same kind, or,
  with none of that kind left, in a column of that kind until they move on.
  What counts across jobs (the jobs list's and dashboard's stage columns,
  reports, the forecast, automations, Today) still goes by the six kinds and
  the categories, which every template's stages fall under.
- **Stage categories** ✅: every stage falls under a category, which the
  report's pipeline conversion counts by and a candidate's stage tag shows.
  Out of the box: Applied, Screening, Submitted, **1st Interview**, **2nd
  Interview**, **Final Interview**, Offer and Placed; a job with no template
  has one stage per category, so its board shows each interview round.
  Settings › Pipeline stages › **Categories** lists them by the kind each
  counts as; owners and admins (`pipeline.categories:manage`, from 1.59.1;
  an owner can take it from admins in Roles and access) rename, add, order
  and remove them. A category keeps its kind, each kind keeps one, and one still
  used by a stage or an open candidate cannot be removed. In a template or a
  job's own stages, each stage picks its category ("falls under"). A move
  between rounds (1st to 2nd Interview) is in the stage history, named by
  its rounds, and the report counts who reached each round (a candidate
  further on passed the rounds before). A stage or move with no category
  (from before 1.57.0) counts under its kind's standard category (the one
  keyed by the kind, such as 1st Interview, wherever it is ordered; its first
  if that was removed), and keeps that category in use. Open candidates from
  before then were given the category their stage falls under (migration
  00217), and editing a job's stages gives every open candidate on it the
  category their stage falls under now. A new category never takes the key of one removed.
  The page opens with either "Manage stage templates" or "Change the stage
  categories" (only the categories can be changed with the second alone).
- **An interview date on moving to interview** ✅ (1.147.0): moving a
  candidate to an interview stage, whichever way (the board's "Move to",
  dragging, several at once, a card's arrow, the candidate's Jobs tab), asks
  "when is the interview?" right after the move, for one who may schedule
  interviews (`interviews:schedule`). It is optional: Skip leaves the move as
  it is (with several, they are asked in turn, and "Skip all" stops asking).
  A date, time, length and how (video, in person, phone) make an interview on
  the candidate's job with the recruiter alone on it, titled by the stage
  ("1st Interview: Siti Aisyah, Auditor at Maybank"). It only blocks the
  recruiter's time: it is on their HyPlug calendar, and on Outlook when
  connected as a hold with no attendees, so no one is invited (inviting the
  candidate stays its own step on the interview); they get the reminder email
  the day before and the dashboard's reminder, and it counts as an interview
  arranged. When they are busy then, the prompt lists what clashes, and its
  one button becomes "Add it anyway"; changing the date or time checks again.
  Not asked when moving back from Offer or Placed, or within the same round.
- **The job page** ✅: the pipeline comes first, across the width of the
  screen, with the possible candidates folded under it; the rest is in tabs
  under it, like a candidate's: **Notes & activity**, **Job details** (and its
  JDs), **Job brief** (with the number of calls it uses; 1.308.0), **Job ads**,
  **Market map**, **Budget & retainer**, **Interview insights** and **Client
  links** (with its number of links; 1.202.0).
  Job ads shows an ad as candidates see it, with its steps to the careers page
  on top (1.307.0); with several ads, small tabs over it name each and where it
  stands, the newest shown first.
- **Blind ads** ✅: every ad has two versions, the original as written and a
  blind one, shown one at a time or together.
  The blind version is made from the ad when it is read: the client's name
  (also without "Sdn Bhd", "Berhad" and the like, and however the JD writes
  its ending: "MAJU FOODS BHD", "Maju Foods (M) Sdn. Bhd." for Maju Foods
  Berhad on record), its first word alone when the JD shortens it ("Maju's HR
  Director"; only with a capital, and not common words such as Global or
  Asia) or as letters ("XLO" for XLO Express, 1.306.0; not letters any ad may
  have, such as HR or KL), its website and the name
  part of its address (acme from careers.acme.com.my), and the hiring contact
  are replaced in the title, text, location and salary line, and every email,
  phone number and link removed. The client description itself may not name
  the client. The first mention of the client becomes the
  ad's "client description" ("a leading Malaysian bank"), later ones "our
  client"; "<description> is a …" reads "Our client is a …". Without the AI,
  the rules also soften the details that point at the client
  (`jobs/blind_soften.go`): head counts ("8,000 employees" becomes "a
  sizeable team"), "across 12 countries" ("across the region"), "40
  branches" ("a network of sites"), founding years ("well established"),
  stock listings ("publicly listed"), revenue and assets ("a significant
  amount") and rankings ("number one", "the largest", "the leading": all
  "established"). Requirements, team sizes and the salary line stay as
  written. A person may write their own blind title and text; it may not name
  the client, changes to the ad then no longer remake it, and the ad shows when
  it was written for an older version (*Make it again from the original* goes
  back).
  Each ad chooses what the careers page and job feed show, in **Publish ▾** or,
  once it is up, in the green *On your careers page ▾* (1.307.0): new ads the
  blind version, ads published before keep showing the ad as written. Either version
  downloads as **Word or PDF** (title, a line of facts, the text with its bullet
  points; the PDF uses a standard font, so characters beyond Western European
  ones, such as Chinese, print as "?").
- **Blind ads rewritten by the AI, CV Studio's way** ✅ (on its own when an ad
  is added and the company has the AI, as CV Studio blinds a JD on upload;
  again with *Write the blind ad again with AI* under the dots, choosing tone
  and rewording; until the AI answers, and without the AI, the blind version
  is the one made by the rules): a pattern can take out names, but
  not "40 hubs across 12 countries", which finds the client just as well. CV
  Studio's Blind JD prompt rewrites the ad into a candidate-facing job
  description without the client's identity (names, brands, addresses,
  links, contacts and anything listed under "Also take out"), with company
  size and reach described broadly and the wording paraphrased, in one of
  its tones (professional, conversational, concise) and rewording strengths
  (light, balanced, strong); responsibilities and requirements that still
  copy long runs of the ad are sent back once. CV Studio's checks then put
  back genuine tech terms from the ad (SAP, Python, Power BI...; "Go" and
  "Excel" only as tools), soften company scale and scrub the client's name.
  The result becomes the blind version in sections (About our client, Tech
  stack, What you will do, What you need to succeed, Nice to have, Why join
  us), as a person's edit would; Go refuses one that still names the client,
  and one with a title but no text (the rules' blind version stays: the blind
  ad never goes empty). The AI's answer is read whatever the model's spelling
  of its keys, with list items as text or as objects; an answer with no job
  text in it fails with that reason.
  What to check (tech terms missing, wording still close) is shown with it.
  It is cut at a whole line to the blind text's 20,000 characters. If the ad
  is changed while the AI works, the blind version is marked out of date (it
  was made from the earlier text); one with no answer after 30 minutes (the
  AI worker stopped) shows as failed so the ad can be rewritten again.
  Its tokens count in the monthly AI allowance.
- **A finished blind ad goes on the careers page by itself** (1.307.0, the
  owner: "once done blinding it should automatically publish the ads on career
  page"): a new ad is blinded by the AI as before and, once the text is
  written, put up blind in the same change. The form of a new ad asks *Once the
  AI has written the blind ad*: **Put it on your careers page** (chosen) or
  **Keep it as a draft**; so does *Write the blind ad again with AI* on a draft
  (`publishWhenBlind` on `POST /v1/jobs/{jobId}/ads`, `publish` on
  `POST /v1/job-ads/{adId}/blind-rewrites`, kept with the rewrite; for an ad
  that is up, closed or shown as written the form says no, so one a colleague
  takes down meanwhile stays down, 1.308.2). Only a
  draft whose careers page version is the blind one goes up so: never an ad set
  to show the original, never one closed, taken down or published by a person
  meanwhile, and never one whose rewrite failed or still names the client. It
  stays a draft, with the reason on the ad and in the bell, when the job is not
  open, the closing date has passed, the original's text was changed while the
  AI wrote, or the AI took over 30 minutes. Without the AI, or with too little
  text for it (80 characters), an ad is made blind by HyPlug's own rules and
  waits for **Publish**; drafts from before are not touched.
- **An ad that just changed is shown, and the bell says so** (1.121.0): the
  ad's steps say *AI writing the blind ad…* and *Goes live by itself*, then
  *Blinded by the AI, just now* and *Now on your careers page* for five
  minutes, changing as it happens. The bell tells whoever
  asked for the blind version (*Blind ad on your careers page: …*; *Blind ad
  ready: …*, with why it is not up when it was to go up; or *Blind ad not
  written* with why) and, for an ad a person published, whoever published it
  and the job's owner (*Ad published: …*, as written or blind; the owner also
  for one that went up by itself); each opens the job on Job
  ads with that ad open, and each can be turned off (`blind_ad`,
  `ad_published`, in the bell only). Who published an ad is kept from then on
  (`job_ad.published_by`).
- **Job ads** ✅: the advertised text of a job, separate from the internal job
  order (a job can have several), with its own country (the job's unless chosen). Each has its own title, location, work type
  and arrangement, an optional salary line shown as written (separate from the
  job's private budget), a closing date and the ad's text, where lines starting
  with "- " become bullet points (plain text only: nothing typed into an ad can
  run in a reader's browser). A new ad starts from the job's details, and from
  the job's own JD when one is kept with it (dropped on the job, on an ad, on the
  Add job form, or the job made from an email): **New ad › From the job's JD**
  fills it in from the newest one read, with no upload again; another kept JD can
  be picked (1.101.0). The one **New ad** menu (1.104.0) also starts a **Blank
  ad** from the job's details, or reads **another file**; a JD dropped anywhere
  on the Job ads panel does the same. **The ad stands as candidates see it**
  (1.307.0, the owner's pick of three designs: "make the interface seamless and
  nicer"): the careers page's coloured band with its title and facts, then its
  text split as that page splits it. On top are its steps to the careers page:
  *Written*, *Blinded by the AI* (with *2 to check*, which opens the AI's
  notes), and the last step is the button: **Publish ▾** asks which version
  (*Publish the blind ad*, client not named, or *Publish the original ad*) and
  can close the ad; once it is up it is a green **On your careers page ▾**, to
  change the version shown, *Take it down* (back to a draft) or *Close the ad*.
  Under the band, on one line: **Blind ad | Original ad**, then **Edit ▾** (*Edit
  the blind ad* or *Edit the original ad*), **Share ▾** (the ad's link, its link
  for each job board, the careers page and the two job feeds) and the dots
  (*Show both*, *Write the blind ad again with AI*, *Make it again from the
  original*, and Word or PDF of each version). Forms open in the ad's place, and
  someone who may not edit jobs sees the ad, Share and the downloads.
  Status: draft, published or closed. Publishing needs an open job, the ad's text and
  a closing date that has not passed, and says which is missing. A published
  ad stays up while its job is on hold; a job that is filled or closed takes
  its published ads down in the same change. The careers page (3.2) shows
  published ads.
- **Careers page** ✅: every company has a public page (`/#/careers/<address>`,
  linked from **Share ▾** on each ad, beside the link to that ad on it, and,
  since 1.152.0, from a **Careers page** button beside Mine / All open / Needs
  attention on Jobs) listing its published ads that have not
  passed their closing date, each with its text and an apply form: name,
  email, phone, CV (PDF, Word, text or a photo) and a consent tick box ("I agree that
  <company> keeps my details to handle my application"). Applying adds the
  candidate (source: careers page), or uses the existing candidate with that
  email without changing their profile; the CV is attached, read and parsed;
  and they join the job's pipeline at "applied", all in one transaction. The
  answer is the same whether the email was known, so the form reveals nothing.
  Robots are kept out by a hidden field people never fill in and a limit per
  connection (5 applications in 10 minutes, 20 a day). Since 1.110.0 the jobs
  are cards: the title ("New" in its first week), the place, type, way of
  working and pay as chips, the ad's first lines and when it was posted, with a
  search (words in the title, place, type or text) and Place and Type filters
  once there are several jobs. An ad opens with a coloured header holding its
  facts (where, type, work, pay, posted, apply by), then a box per section of
  the ad, every one open: the ad's own headings ("What you will do", "## X",
  "**X**", a short "X:" line before points) start a box, text before any
  heading is "About this job", points get ticks and a count, and a "Tech
  stack:" line or a skills list of short items becomes "Skills and tools"
  chips. The apply form comes last, and an "Apply now" button stays at hand
  until it is on screen.
- **Job boards** ✅ (without partner accounts): each published ad has a link
  per board (JobStreet, LinkedIn, Indeed, Facebook; **Share ▾** on
  the ad). Post the ad on the board with its link; applicants who come
  through it are recorded on the application ("Applied via LinkedIn" on the
  pipeline card) and, for new candidates, as their source. The careers page
  has real addresses (`/careers/<company>/<ad>`, which search engines and
  boards can link to; the `#/` ones keep working), describes each ad for
  Google for Jobs (schema.org JobPosting), and publishes an XML job feed of
  its open ads (`/v1/public/careers/<company>/jobs.xml`, the source/job
  format Indeed and aggregators read). LinkedIn job wrapping reads a feed in
  LinkedIn's own format (`/v1/public/careers/<company>/linkedin.xml`,
  *LinkedIn job feed* under **Share ▾** on an ad): each open ad with its title,
  description, location, job type and workplace, and an apply link that counts
  the applicant as coming from LinkedIn. LinkedIn sets the wrapping up for
  companies with job slots, given this address. Posting through the boards'
  partner programmes comes once those accounts exist.
- **Interviews** ✅: on each of a candidate's jobs (candidate page), recruiters
  schedule interviews in an Outlook-style composer (see
  [calendar.md](calendar.md#scheduling-behavior)): title, date, start and end
  time, Teams / Google Meet / Zoom / another link, in person or by phone, the
  address or meeting link, the interviewers (any of the company's
  users) and instructions for the candidate. Scheduling moves the application
  to the interview stage if it is at an earlier one; closed or placed
  applications get no new interviews. An interviewer already booked at that
  time is a clash, shown with the other interview, and "Schedule anyway"
  overrides it. An interview's Outlook invitation changed in Outlook (people
  added, a new time, place, title or notes) shows in HyPlug on the next
  refresh, the interview moving with it (1.43.0). Its message changed in HyPlug
  goes to the candidate as an update, and the card says where the invitation
  stands, with **Send again** when Outlook does not have it as it is (1.292.3).
  Interviews are changed, marked done, "did not come" or
  cancelled from a row of icons on the card (1.96.0), and every one has "Add to calendar" (an .ics file for Outlook,
  Google or Apple Calendar; importing it again after a change updates the
  event). Interviewers give feedback (strong yes / yes / no / strong no, and
  comments) once the interview has taken place, and see their colleagues'
  feedback only after giving their own, so the first opinion does not steer
  the rest; recruiters see it all. The dashboard's Today list shows your
  interviews (today, and the next two weeks after the rest) and the feedback
  you owe (1.191.0); "Email candidate" writes
  the invitation. The interviewers get an email reminder the day before (when,
  how, where, who else, and a link to the candidate), with the time in the
  company's time zone (`HP_TIME_ZONE`); a moved interview is reminded of at
  its new time only, and a cancelled one not at all; someone added to the
  panel after the reminder went gets their own.
- **Email a client's contact** ✅: a contact's page has **Emails**: **Write
  email** opens the same composer, to the contact's address, with the
  templates; fields are filled from the contact ([First name], [Last name],
  [Full name] and [Client contact] are theirs, [Client company] their
  company) and the emails sent to them are listed there.
- **Fields go where the cursor is** ✅: one **Insert field** puts a field in
  the subject or the message, wherever the cursor last was (templates and
  both composers); a template's fields show the candidate's values in the
  subject as in the message.
- **Your own templates, and the company's** ✅ (1.269.0): everyone who writes
  emails sees the **company templates** and **their own**, never a
  colleague's, owners and admins included (row-level security on
  `email_template`: `owned_by` is empty for the company's; someone else's is
  not found). A template saved while writing an email (**+** beside Template:
  its values go back in as fields, so it never keeps a candidate's details)
  is one's own, and one's own are changed and deleted by whoever has
  `emails.templates:create`. The company's are added, changed and deleted in
  Settings › Email templates by owners and admins
  (`emails.templates:manage`), who choose **Who sees it**: Everyone in the
  company (a new one there starts so) or Only me; either can be changed
  later. Template pickers list **Your own** apart from **The company's**, and
  two people may use the same name (one's own comes first). Templates saved
  before 1.269.0: the starters, those an owner or admin added or changed, and
  those of people who have left stayed the company's; the rest went to who
  saved them (migration 00357; none was deleted).
- **Email the client** ✅ (CV Studio's composer): **Email client** on any
  candidate on a job (the job's board, or the candidate's job list) opens a
  composer addressed to the job's hiring contact, from you (replies come to
  you). Templates keep the subject, the formatted message and its banner
  (never the sender's own signature, 1.140.3): pick one and **Use selected template**, or **Save changes**, **Save
  as new**, **Delete template** (roles that manage templates). To, **CC** and
  **BCC** (bcc addresses get it but are never listed in it). Every box for
  addresses (To, Cc and Bcc here and in Outlook, an invite's attendees, an
  Outlook rule's sender) suggests addresses as part of one or a name is typed,
  as Outlook does: the people you wrote to or heard from (your own Outlook mail
  and the emails you sent from HyPlug, whatever your mailbox), the people on
  your own appointments, and the client contacts who still work there, most
  used first (`GET /v1/outlook/addresses`, `GET /v1/calendar/attendees`). Never
  anyone else's mail or calendar; an address an email bounced from, or a
  contact's mailbox known not to exist, is not offered. The message has a
  toolbar: bold, italic, underline, strike, bullets, numbered list, left /
  centre / right, link, clear format, font, size, colour, **Insert field** and
  **Insert banner**. Fields are filled from the candidate and the job when it
  is sent: [First name], [Last name], [Full name], [Current salary], [Expected
  salary], [Notice period], [Expat status], [Nationality], [Lives in],
  [Current title], [Current company], [Candidate email] (1.160.2; also an
  **Email** detail when inserting candidates), [Job title], [Client company], [Client
  contact], [Your name], [Agency] (older `{{candidate.firstName}}`
  placeholders work too). **Preview** shows it filled in; a field with no
  value for this candidate refuses the email, naming it. **Salary**: only
  people whose role may see salaries can fill the salary fields, and a sent
  email that shows salary is hidden from roles that may not see salaries
  (the database enforces it), unless Settings → Salary in emails says
  everyone who may read emails sees it. **Attachments**: the candidate's CVs
  from the ATS (a Word CV, formatted or the candidate's own, uploaded or made here, as PDF too once its copy is made: 1.227.1) and files from your computer,
  up to 10 files and 20 MB in all (the files show as chips under the message;
  past either limit a red line says so and Send waits, 1.133.0). The form is
  compact, and Outlook's draft window is laid out the same: the template with
  two icons beside it (+ save as template, ✎ edit templates), About only when
  the candidate is on several jobs (on one, it is that one), ✦ AI at the end
  of the message's toolbar, Bullets and Link as icons, the mic inside the
  message, Cancel outlined in red. Every email written in HyPlug (to a
  candidate, a contact or a client, from their page, a job or Outlook)
  starts with your own signature below an empty line, as Outlook adds it; a
  template or the AI's version keeps it below, and **Insert signature** under
  More formatting puts it back if deleted (1.140.3). The signature (Settings ›
  Your account) is pasted from Outlook or Word as it looks there, with its
  pictures and the links on them, or written with **Add a picture**; each
  picture is shrunk to fit an email and kept as the person's own, and a click
  on it sets its link and width (1.254.6). Fonts, sizes, colours, lines and the
  spacing of its tables stay as they were, also when Word keeps them in the
  copy's style block (1.254.7); what cannot be kept is said. **Line spacing**
  on the message's toolbar sets 1.0, 1.15, 1.5, 2.0, 2.5 or 3.0 for the
  paragraph the cursor is in or all that is selected (list items and table
  cells too), ticks the present one, and adds or removes the space before and
  after a paragraph. **Insert table** takes a size from a small grid (mouse or
  arrow keys) or typed, up to 12 columns and 50 rows, with a heading row if
  ticked, and puts the table where the cursor is, as wide as the message. In
  any table, a pasted one with merged cells and the candidates table too, its
  tools show: row above, row below, column left, column right, delete row,
  column or table, and a few cell shadings and line colours; each is one step
  to undo (1.260.0; notes of a calendar event take line spacing but no
  tables). In Outlook, the first
  candidate under Candidate details & CVs fills the fields (no separate
  candidate picker).
  **Banners** are images uploaded once (PNG,
  JPEG or GIF, up to 1 MB) and shown inside the email, not linked. Only the
  toolbar's formatting is kept (no scripts, no images loading from elsewhere),
  and every email also carries a plain-text version.
- **Selected candidates in one email** ✅: headings show candidate names only and block layout puts each selected category on its own line; title/company can be explicitly selected as separate details. **Settings → General → Salary calculation → Salary in emails** chooses the numeric monthly figure or the stored breakdown (falling back to the figure when no breakdown exists). Go formats breakdowns into full currency amounts and readable components (for example `12k + 3200 allowance + 13.5 months total` becomes `RM 12,000 + RM 3,200 fixed allowance + 13.5th month fixed/contractual bonus per month`). Percentages, extra bonus months, conditional pay and explicit currencies keep their meaning; saved notes and reviewed amounts do not change. Unspecified EPF units remain marked for review. Invalid controls and missing candidate cells have red outlines in the editor; optional missing values do not block sending.

   candidate, contact and job/client composers share a candidate search (up to 10). Each selected candidate has their own CV choice (including formatted Word/PDF versions), optional salary details/wording/notes, industries and other profile fields. Recipients are independent of the selected profiles: greeting fields use the contact or candidate receiving the email. Preview before sending. Updating the inserted section preserves the rest of the message; removing/reordering candidates preserves edits on retained candidates. Profile/salary versions are checked again when sending inserted details, so changed source records require refresh and review. Emails appear on every referenced candidate and the contact/job where applicable.
- **Email the client about several candidates** ✅: tick candidates on the
  job's board (up to 10) and **Email client about N candidates**. Applied and Screening columns support Select all / Unselect all independently; other stage selections are preserved. Each
  candidate has a row: the profile to attach (their newest formatted CV, as
  PDF once made, by default; any of their CVs, or no attachment), up and down
  for their order, and Remove; more can be added from the job. **Insert
  candidates into the message** writes them as **a block each** ("1. Name,
  title" and a line of details) or **one table** (a row each), with the
  details ticked (current and expected salary, notice period and location to
  start with; also current company, nationality, expat status; the choice is
  remembered). **Remark** (1.130.0) adds an empty last column (or a
  "Remark:" line under each block) to write your own remarks in; it is
  never counted as not on record. A table's column is made wider or
  narrower by dragging its right edge, as in Outlook (1.141.0); letting go
  keeps every column at the width shown, and the email keeps the widths
  (1.142.0). The widths dragged in a table of candidates are remembered in
  this browser, each by what its column shows: the next one inserted has them
  (1.302.0). A table wider than the message (in a docked editor) keeps its
  columns and the message scrolls sideways, instead of every column being
  squeezed. A table's lines drawn one side at a time (as Outlook keeps a
  sent table, in a reply or forward) are kept too (1.228.1). Inserting the
  candidates again puts a new table (or blocks) below the last one, never
  in its place; choosing fewer or reordering them changes every one
  (1.228.1). **Ctrl+Z** (⌘Z) undoes every change to the message, and
  **Ctrl+Y** or Ctrl+Shift+Z redoes it: typing (a burst of words a step),
  a field, banner or table put in, a column resized, a paste (1.228.1). The CVs going with the email are listed under **Attachments** by
  name ("Siti Aisyah: Siti_CV.pdf", a Word profile going as PDF named as the
  PDF) and counted there; a click opens one to check before sending, or
  downloads it when it has no preview (1.142.0). Each candidate's own values go in, editable; what is not on
  record shows as "—" and is listed. Fields left in the message are the
  job's, its client's and the sender's, never one candidate's. The email is
  kept on each candidate's emails, and the job's activity says "emailed the
  client about N candidates".
- **Dashboard** ✅: (until 1.197.1, the week's numbers with their change:
  open jobs added, candidates added, moved this week against last week); **Needs you
  today** (an offer about to lapse in red, today's interviews, jobs where
  someone waits over 7 days in amber, one line per job), the 5 most urgent
  with "Show all"; importing on one line; the open jobs as a heat map
  (stronger purple for more people, an amber ring where someone waits over
  7 days) with each job's last activity. Everything below search can be
  dragged by its handle (or moved with the arrow keys) into each person's
  own order, kept with their settings (`dashboardBlocks`); the "Reset order"
  icon (↶) restores the default.
- **Work authorization suggested from the CV** ✅: once a CV is read, its
  nationality (the agency's own country: Local; another: Needs pass) and the
  passes it mentions (RP-T, a spouse or dependant pass, permanent residency)
  suggest a work authorization while none is set. The card shows it in
  diagonal stripes of its colour, with why; a click confirms it. It is never
  set on its own.
- **Screening call** (changes): the call is today's, by whoever records it
  (no date or caller to change); industries are not asked (they come from
  the CV and the Details section); work authorization is one row of choices
  (Local, PR, RP-T, Spouse visa, Other pass, Needs pass, Not known), also on
  the profile form.
- **Job details** show the latest uploaded job description as it looks (a PDF
  or picture in a preview; a Word, RTF or ODT file as its PDF copy, made by
  the AI worker with LibreOffice, also for files uploaded earlier, on first
  view), else the description pasted. On **Job ads**, *Original ad*
  shows that file too (*Client's JD file*), with the ad's own text a click
  away (*Ad text*, which comes first when candidates read the original).
  A PDF opens showing a page's whole width but never above its actual size
  (1.105.1: told to fit the width, the browser's viewer blew a page up to
  168% in a wide pane); the same holds in the file viewer (kept JDs,
  invoices, documents, claims, Outlook attachments) and a client's shortlist.
  The page's width is read from the PDF (1.105.2), so a landscape page, an
  A3 sheet or a slide is not cut off: from the file the page already holds
  (the page's security rules let it fetch nothing but the app's own
  server), page sizes packed in compressed object streams included; a PDF
  whose size cannot be read is taken for a Letter page. When the pane
  changes width (both ads shown, a window resized) it opens again at the zoom
  the new width needs.
- **Candidate filters** keep the boolean tips; booleans are typed in the
  search box above the list.
- **Who changes a status, role or category**: changing a candidate's status,
  a contact's role or a company's category needs its own permission
  (candidates.status:update, contacts.role:update, companies.category:update;
  owners, admins and recruiters to start with), set in Settings › Roles and
  access; the card hides the control without it.
- **A company added from the contact form** ✅ (1.212.0): on Add contact,
  or editing a contact, a company not in HyPlug yet is added from the
  Company box (**+ Add company**), in the same short Add company dialog as
  the job form's; once saved it is the contact's company and what was typed
  stays. For those who may add companies; not where the company is fixed
  (a hiring contact added from the job form).
- **A new contact from LinkedIn** ✅: on the Add contact form, their
  LinkedIn profile (read by itself once its link is in the box, 1.212.1; the
  companion, 1.3) fills in their name and job title from the profile and
  says where LinkedIn shows them now and since when; the companies in HyPlug
  that may be theirs are offered, the one with the same LinkedIn page first
  (then similar names). Editing a contact with a LinkedIn profile offers
  **Update from LinkedIn** (1.212.1): their job title there now replaces the
  one in the form (a name already there stays, and a job title typed since the
  click) until Save.
  An email that belongs to a contact already is flagged as you type it. Once
  saved, a contact with no email gets one guessed from colleagues' (then
  verified like every new address), and their time at the company is checked
  on LinkedIn (since when, shown in the contact lists, or marked as left).
  LinkedIn's newer profile layout shows the name as plain text, not a
  heading: from companion 1.10.2 the name is also read from the page's
  title ("Ana Lim | LinkedIn"), and a profile still drawing is waited for
  before saying "LinkedIn showed no name on this profile".
  **Search LinkedIn for the contact** (1.211.0; a search bar at the top of
  the form since 1.212.1) takes the name, the First and Last name until
  something is typed in it; Enter searches, never saving the form. With the
  company chosen, the people LinkedIn finds there are listed in the form
  (1.295.0; companion 1.24.0 or later), the nearest name first, each with
  their headline and place: picking one puts their link and name in, their
  title follows from their profile, and picking another replaces what the
  first one filled in, never what was typed (a name typed that was the first
  one's and is not the other's goes too; 1.295.2). What people write after
  their name (", ACCA", "MBA", "(She/Her)", "| HR Manager", "(Open to work)")
  is left out of the name boxes, here and in Find HR; "Dato'" and "Dr" stay.
  They are found by LinkedIn's number for the company, as Find HR finds its
  people; a company without a LinkedIn page in HyPlug is looked up by its
  name, and asked for when LinkedIn has several. **Not this company?** beside
  what was found lists those again, to pick the right one, until the form is
  closed (1.295.2). The companion gives those whose headline has one of
  the words nearly every headline has (a level, a field, "at", "of"), so
  someone with an unusual one may be missing: LinkedIn's own people search is
  offered under the list. When nobody is found, LinkedIn is slow or fails, or
  no company is chosen, or there is no companion, that search, for the name
  and the company (its legal suffix and country left out, and not added
  twice), opens in a new tab, to copy the right profile's link back. Editing
  a contact with no profile offers it too, and a contact's card shows a
  Search LinkedIn link in place of a missing LinkedIn link. HyPlug keeps
  nothing of the people listed; only LinkedIn's number for a company whose
  page it has, as for Find HR.
- **Find HR** ✅ (a company's tab): its people in HR on LinkedIn, read by
  the LinkedIn companion in the recruiter's own browser. You choose the
  country (your starred ones first, then every other; 1.254.12), the job titles
  and how many pages. The country is searched by LinkedIn's number for it
  (`HRCountries` in the contacts module), so the 14 small territories without a
  sure one are not offered, and a country HyPlug has no number for is refused,
  never searched everywhere instead. The titles are run as a few
  short searches (LinkedIn returns nothing for long ORs) and each page is its
  own address, so a page that fails is tried again on its own (after 5, 15
  and 30 seconds) and the scan then stops at that page, keeping what it
  found, to resume there. A sign-in or check page is never retried. It
  searches by LinkedIn's number for the company, read once from the company's
  LinkedIn page and then kept for the whole agency (1.254.9), so Find HR, Job
  leads and the contacts' LinkedIn checks no longer open that page to start
  and go on working when LinkedIn redraws it. The number counts only while
  the page it was read from is the company's page in HyPlug, and is read
  again after 180 days (the kept one is used if that fails); so is one noted
  without LinkedIn's name for the company (by a contact's check or a client's
  pull before 1.254.9) when Find HR or a contact's check, which use that name
  too, start from it. When a search with a kept number finds nobody, or stops
  before it found anyone (but for a sign-in, a busy companion or the
  country), **Check the company's LinkedIn page again** reads it afresh and
  searches once more. People
  are ranked A (recruitment and HR leads), B (HR managers and partners), C;
  former staff and interns are hidden. Each is checked against every contact
  in the agency, and the likeliest one is shown with their company, job title,
  email (click to copy) and whether they left: **In HyPlug** (the same
  LinkedIn profile, however its address is written), **Same name** (the same
  words in any order, accents, punctuation, titles such as Dato' or Dr,
  bin/binti, credentials and "(She/Her)" aside, with Mohd, Md and Abd read as
  Muhammad and Abdul) or **Similar name** (one name inside the other, two
  words or more: "Aisyah Ahmad", "Nur Aisyah binti Ahmad"). Other contacts
  who may also be them are counted. Above the list: how many are in
  HyPlug, may be, or are new, each a filter (**Show**: Everyone, In HyPlug,
  May be, New) to go through who HyPlug has before looking anyone up
  (1.135.0). Each recruiter connects their own Apollo
  account in **Settings › Integrations** (or from Find HR), which also says how
  the server is set up for it when it is not (docs/apollo-hr.md; 1.39.0).
  Apollo's **Work email** is not offered for
  someone whose work address HyPlug has at this company already; for someone
  who is or may be in HyPlug otherwise (not their own contact here with no
  email saved yet), its button is amber, and the lookup
  shows that contact (company, email to copy, others who may be them) before
  any credit is used ("Unlock anyway"). A lookup shows itself going: a
  spinner and the seconds in the window and on the person's row (which keeps
  checking once the window is closed), then **Email unlocked** in green on
  both, and **Saved to their contact** once saved (1.135.0). Before any
  of that, each person shows their **Likely** work email, free: how their
  colleagues' addresses at the company are spelled (first.last@, flast@...,
  from two colleagues at least; credentials, "(She/Her)", titles such as
  Dr or Dato' left out, and with bin/binti the father's name as the last).
  The Apollo window offers it first: **Add as contact with this email**
  saves it (on their contact here if they have one without an email), and
  their mail server is asked whether it exists, at no credit. Adding chosen
  people as contacts gives each this guess too (1.136.0). From
  Leads, a lead's company has the same Find HR. Clicking a row
  chooses it (All / None too); clicking a name opens their LinkedIn profile.
  Chosen people get their joining dates read from their profile (only those
  not read yet, so clicking again after a failure carries on from there), or
  are added as contacts, tagged HR, with an email guessed from colleagues',
  which is then verified like every new address.
- **Delete, with a Bin** ✅ (owners and admins, `bin:manage`): a candidate,
  contact or company can be deleted from its page. It goes to Settings › Bin
  for 30 days, hidden everywhere at once by the database (lists, searches,
  counts, the pipeline), where it can be restored; then it is deleted for good
  with its CVs, notes, pipeline entries and what the AI assistant said about
  it (and its applications), and a candidate from the JobAdder archive too,
  however they came into HyPlug (1.262.0). Deleting a company asks about its
  contacts and jobs: move them to another company you choose, or delete them
  with it. A record with a placement is never deleted (placements and invoices
  are money records). Deleting, restoring and the final deletion are recorded
  in the audit log, which never names the person (a company is named).
  When a candidate is deleted for good, nothing personal about them is left
  behind (1.140.0): the reminders Bola put on recruiters' calendars leave them,
  in Outlook too (1.253.13); the details of every audit entry about them or their
  applications, or naming their email or phone, are erased (who did what,
  and when, is kept; not by name, 1.140.2: someone with the same name keeps
  their history), and the webhook deliveries that named
  them are deleted; so are the duplicates merged into them in the 30 days a
  merge can be undone (1.192.0). While a record is in the Bin its email or name is free; if
  another record takes it, restoring says so.
- **Copy** ✅: one click copies a candidate's email or phone number, and
  on a contact's card their email, mobile or office phone (1.108.0); it
  says "Copied" for a moment.
- **Jobs list** ✅: each job with a bar of where its candidates are (and the
  counts), how many days it has been open and its owner's initials
  (`GET /v1/pipeline/jobs`). An open job needs attention (amber edge, and
  why) when it has had no candidates for 2 weeks, someone has waited over 7
  days in one stage, or nothing has moved for 7 days. **Mine** and **All open**
  pick whose jobs show: the list opens on Mine every time (1.307.0, the owner:
  "default is always on Mine"), whichever was looked at last, and a job is its
  owner's, whoever added it until that is changed. **Needs attention** is a
  switch over whichever of the two is on, with the number of theirs. With no
  open job of one's own, the empty list leads to everyone's. A search handed
  over from the search box at the top looks at all jobs.
- **A job's board** ✅: each card shows initials (in the colours of the
  candidate's status, Looking out, Passive, Placed or Not looking, as on their
  page; grey when not set), the candidate's current
  title, days in the stage (amber after 7, red after 14), their next
  interview, else the day their offer is to be answered by (from today on; not on a job
  filled or closed). **Choose: All | None**
  picks the whole board; a column's count picks that column.
- **One email to many, each their own copy** ✅: tick candidates (the
  candidates list), or contacts (the contacts list, or a
  company's contacts), and **Email each separately**. A job's board offers
  only the client's buttons for those chosen, Email client about N and Client
  link (1.182.3, the owner's call). Above each list,
  **Choose: All N | None** picks every row shown, or none. Up to 50 people get
  the same email, each their own: to them alone (nobody sees the others; no
  cc or bcc), with fields such as [First name] filled from them, and kept on
  their emails. Pick a template, write with the toolbar, attach files (each
  copy carries them), **Preview as** any of them, and **Check who gets it**:
  those with no email address, an address that is not valid, who withdrew
  consent to be contacted, or with no value for a field the message uses are
  listed with the reason and left out; the rest are sent.
- **Email** ✅: write email from a candidate's page (or "Email candidate" on
  an interview). Pick a template, optionally for one of their jobs: it is
  filled from the candidate, the job and its company, the interview (time in
  the sender's time zone, length, how, where, instructions) and the sender.
  A placeholder without a value stays visible as `[job.title]` and sending
  waits until it is filled in. Templates with "client" or "submit" in their
  name go to the job's hiring contact; others to the candidate. Every company
  starts with four templates (interview invitation, submit candidate to
  client, application received, unsuccessful application), changed or added
  to on the templates page (`#/email-templates`), which formats them as CV
  Studio's email client does (bold, italic, underline, strike, lists,
  indent and outdent, alignment, links, font, size, colour, banners) with an
  "Insert field" list for the message and one for the subject (the
  candidate's name, expected salary...; salary fields fill only for senders
  who may see salaries). "Preview with a candidate" under the editor shows
  the subject and message with one candidate's values as you write (a field
  just put in shows its value at once), while the template keeps the fields;
  writing an email to a client puts the values straight in. Sending is queued with the email's record and delivered in the
  background by the worker through your mail server (`HP_SMTP_*`): from your
  sending address, shown as "Sender (Company)", with replies going to the
  person who sent it. The candidate's page lists every email with its state
  (sending / sent / not sent, and why: a refused address, no mail server set
  up); a server that is down for a moment is tried again. Locally, Mailpit
  catches all mail at http://localhost:8025. Replies coming back into the app
  arrive with inbox sync (4.3).
- **Pipeline** ✅: a candidate on a job is an *application* moving through
  stages: applied → screening → submitted (to the client or hiring manager) →
  interview → offer → placed, or rejected / withdrawn, with a reason if you like (optional since 1.265.0; not
  qualified, salary, client said no, took another offer, ...) and a note. Each
  job's pipeline has two views (a switch, remembered in the browser):
  **Steps**, the stages as a funnel (each flags how many have waited 7+ days;
  it opens where most wait) with that stage's people below, longest waiting
  first, each with **Rejected** (1.268.0, asked by the owner: "create a rejected
  button to the left of interview button": one press, no reason asked, with
  **Undo** above the list), the button for the usual next step (Screen, Submit to
  client, Interview, Offer, Placed) and a "Move to" menu (whose "Take off this job…" removes a person added by
  mistake, unless they already have an interview, offer, placement or client
  link on it); and the **Board**, a
  column per stage with one line per person (longest waiting first, red edge
  after 14 days, 8 shown then "+N more", "›" for the next step; drag a line
  to another column; dragging one of those chosen takes them all, 1.140.3).
  Clicking a person chooses them for emailing or moving several at once,
  between any two of the job's stages, also two of one kind such as
  Screening and Shortlisted (1.140.3). Closed
  applications are listed below with their reasons and can be reopened. A
  candidate's page lists their jobs and adds them to another. The rules are in
  one place (`pipeline/domain.go`) and tested for every from → to move: a
  reason exactly when closing, reopen before placing, and a placed candidate
  only goes back to offer or is withdrawn. Two people moving the same card:
  the second is told and reloads. Next: dashboard counts and conversion.
- **Interviews:** Outlook calendar sync ✅ (4.3); Google calendar dropped.
- **CV vs job match** ✅: a fit score per application with reasons quoting the
  job and the CV; see [3.6](#36-cv-vs-job-match--off-until-an-ai-provider-is-set-up).

## Booking links (a small Calendly of our own) ✅

- **Your hours** (Account > Booking hours): the days and hours you take calls,
  your time zone, the gap kept around meetings, how soon and how far ahead a
  candidate may book. Everyone with `scheduling:use` (all but viewers).
- **Your calendar**, without connecting an account: paste the private address
  your calendar gives (Google Calendar: Settings › your calendar › Integrate
  calendar › *Secret address in iCal format*; Outlook: Settings › Calendar ›
  Shared calendars › Publish a calendar › *ICS link*, "Can view when I'm
  busy"). The Go worker reads it (`scheduling.refresh_calendar`, through the
  guarded HTTP client) when saved and again when a booking page is opened and
  it is older than 15 minutes; only **when** you are busy is kept, never what
  the meetings are. Repeating meetings, skipped and moved occurrences, free
  and cancelled events, all-day events and Outlook's Windows time-zone names
  are understood (`platform/ical`). The address is never shown back (only its
  host) nor written to the audit log.
- **In an email to a candidate**: "+ Booking link" (title, length, how and
  where: Teams, a phone call or in person fill the place to start from; a
  meeting link, a phone number or an address) puts "Please pick a time
  that suits you: …/book/<link>" in the message. The link can ask them for
  their phone number (a phone call asks it at once) or their email; what they
  give shows on the candidate's bookings and in the Outlook meeting's place. One link, one meeting;
  links last 30 days; only a hash of the link's secret is stored.
- **The booking page** (`/book/<link>`, no sign-in) shows your free times in
  the candidate's own time zone: your hours, less your calendar's busy times,
  the interviews you are on and your other bookings (with the gap around
  each). Booking locks your schedule, so two people cannot take one time.
- **Both calendars are blocked**: the candidate and you each get an email
  with a calendar invitation (`METHOD:REQUEST`, as Gmail, Outlook and Apple
  Mail recognise, plus `invite.ics`), which they add to the calendar. The
  candidate can move the time with the same link (the invitation is updated:
  same UID, next SEQUENCE) until the minimum notice; you can cancel from the
  candidate's page (a `METHOD:CANCEL` takes it off both calendars). The
  invitations go from your connected mailbox, in your name (Settings > Email
  connection), else from the server's address (`HP_SMTP_FROM`). In the Docker
  set-up for development, the server's email is caught by Mailpit
  (http://localhost:8025), not delivered.
- **Booking calendars** (Settings, owners: `scheduling.team:read`): everyone
  who takes bookings, their hours, whether their calendar is connected and
  read (its host only: the address stays private to them) and their booking
  links waiting and booked.
- **Later**: connecting Google or Microsoft accounts directly (OAuth), to
  write the event straight into the calendar and read busy times live.

## Client shortlist links ✅ (1.35.0)

Client feedback used to come back by email and be typed in. Now the client
answers on a page of their own (module `shortlists`, permission
`shortlists:share`: owners, admins and recruiters).

- **Making a link** (a job's page): tick cards on the pipeline and press
  **Client link for N** (it opens the job's **Client links** tab with the
  link started), or **New link for those at Submitted** on that tab. For each candidate choose any one of their CVs
  (see below) and, if you like, a note for the client (**+ Add a
  detail…** puts in their notice period, expected salary, current title and
  the like, a line each; never their name, nor their current employer with a
  blind CV or their name hidden, so a blind CV stays blind; a salary is asked for only when chosen
  and logged as shown, as in an email, and the note then says it holds one:
  sending it counts as shown (`client_link`), and on the job's links only
  those who may see salaries read it, others see *Note hidden: it includes
  the salary*); add a message
  for the top of the page, and how long the link works (7 to 90 days, 14
  unless chosen). The link is shown once, to copy (only a hash of its secret
  is kept). With `emails:send`, **Also email it to <hiring contact>** sends it
  from your connected mailbox (else the server's) through the emails module.
- **Any of their CVs ✅ (1.253.19; before, only one HyPlug made, with no
  contact details in it)**: blind ones made by HyPlug first, then those with
  the name, those edited in HyPlug, and the uploaded ones (the main CV first,
  then the newest), each with its file name, kind and date (two of one name
  made the same day: the time too, and what each shows, as "with salary";
  the job's links say when the CV sent was made). The best formatted
  one is chosen for you; with none, their main or newest uploaded CV, so only
  someone with no CV at all stops the link. Never a reference file, one in the
  Bin or another candidate's. **Look at it** opens the one chosen (a picture
  browsers cannot draw, HEIC or TIFF, downloads instead).
- **What the CV shows is said beside it, before the link is made**: "Shows
  their email and phone: the client could contact them directly" (their
  LinkedIn profile too) and "Shows their salary". It is a warning, not a
  refusal. The server works it out, never reading a page again: a Word CV from
  the file as it is (its page headers and footers, links, notes, and words
  deleted with changes tracked), any other from the text already read plus what
  lies behind its pages (the address of "Email me", a form's fields; package
  `fileprops`). It looks for the name, email, phone and LinkedIn profile on
  their profile, and for those read from every CV they sent, however a phone is
  written; what only a formatted CV has may be your agency's own, so it is not
  said. One not read yet, a scan no text could be read from, a locked PDF or an
  old Word .doc says that it, or part of it, could not be checked. A CV HyPlug
  made with the salary is
  offered only to those who may see salaries (`candidates.compensation:read`),
  and sending it counts as shown (`client_link`). The list and the making of
  the link use one rule (cvformats, `ForClient`; `GET
  /v1/candidates/{candidateId}/client-cvs`), so nothing offered is refused.
- **Hide their name**: a blind CV made by HyPlug always goes as "Candidate
  C-4F2K9Q". With any other a tickbox decides: ticked at first when the CV
  itself does not show their name (a blind CV made elsewhere) or could not be
  checked, else not. Ticked for a CV that shows it, "The CV itself shows their
  name" says so. With the name hidden, the client's copy also goes without the
  file's own title and author, where a CV made elsewhere often keeps it and a
  PDF viewer shows it; your copy in HyPlug is never changed.
- **Only what you chose reaches the client**: the label (the name, or the
  reference), your note and the CV, as a PDF when it has one or HyPlug can make
  one, else the Word file to download (named after the label, never the stored
  file name). The page itself never holds their email or phone; the CV shows
  what it shows.
- **A CV deleted or replaced later** (1.253.19) does not break the link: for
  that candidate the client reads that the CV is no longer available and whom
  to ask, and can still answer; the others work. The job's links say it too,
  so you can make a new one.
- **Consent**: a candidate who withdrew consent (Data protection) cannot be put
  on a link, and one who withdraws later drops off every link at once.
- **The client's page** (`/shortlist/<link>`, no sign-in, fits a phone): the
  CV opens on the page (on a phone, which shows no PDF inside a page, in a tab
  of its own; a Word CV downloads), then **Approve for interview** or
  **Reject**, with an optional comment, once per candidate. Approving moves the
  application to Interview (the job's first interview stage with custom
  stages; one that is already further along stays); rejecting closes it as
  Rejected, reason *Client said no*, the comment as the note (a placed or
  closed one stays). Answers and CV downloads are limited per address (120 an
  hour). The top of the page names **Your contact**: the recruiter who made
  the link, with their email and phone to tap (1.184.0; the phone is set
  under Your account › Your phone; a recruiter no longer active shows by name
  only).
- **Fewer wrong taps** (1.184.0): **Ask a question first** sends the
  recruiter the client's question (typed in the comment box) instead of an
  answer; the stage does not move, and the client can approve or reject
  later, or ask another. For 30 minutes after any answer, **Change my
  answer** takes it back: an approval or rejection moves the candidate back
  to the stage and step they were at before, waiting there as long as
  before (unless the recruiter has moved them since, even within the stage,
  which stays) and clears a rejection's reason, and the client can answer
  again. After 30 minutes an approval or rejection stands
  (`SHORTLIST_ANSWER_FINAL`: the page says to contact the recruiter).
- **What the recruiter sees** (the **Client links** tab on the job, last,
  with the number of links on it; 1.202.0): each link's status
  (open, expired, revoked), whether and when the client opened it, and each
  candidate's answer and comment (how many have a question, and "changed
  their answer: was …" after Change my answer). **Revoke** stops a link at
  once. Whoever sent the link gets each answer in the bell (it opens the job
  on its Client links tab), with the client's comment or question, for seven days, and in the morning email (1.50.0); a
  changed answer says so ("Client took back their approval of …", "Client
  changed their answer: rejected …").
- **Tell the candidate** (1.184.0): an approval or rejection in the bell has
  **Tell <name>: Email · WhatsApp**, which opens the usual email composer (with
  `emails:send`) or WhatsApp message (also `notes:create`) for that candidate
  with a short message filled in to change before sending: good news that the
  client would like to meet them, or a kind not-progressing note. Never the
  client's comment. Not offered for a question, nor for a candidate who
  withdrew consent; an email still goes through the do-not-contact check.
  For the 30 minutes the client may still change the answer, the bell says
  so ("The client can change it until 3:04 PM"), so the candidate is not
  told too soon.
- **Activity**: making a link (job, and each candidate), the client's first
  visit, every answer (job and candidate, "The client approved …") and
  revoking are in the audit log and on the timelines; salary never is. A
  question reads "The client asked about …"; Change my answer is logged as
  `client_shortlist.answer_changed` ("took back their approval of …").

## Offers ✅

An offer is the agency's own record of the figure, for reference: HyPlug sends
it to nobody. On a candidate's job (from submitted on), **Make offer** keeps
the salary, start date, the day to answer by, and other terms (benefits,
probation, notice), and moves the application to the offer stage. The pencil
changes it; **Remove offer** in the same form (it asks once) takes away one
entered on the wrong person, and **Make offer** is there again (one open offer
per application). Nothing follows it: accepted is **Record placement**, turned
down is moving them to Withdrawn or Rejected.

Mark as sent, Withdraw and Ask for approval went from the card in 1.261.7 (the
owner's call): nobody has to approve a figure kept for reference. An offer
marked as sent before keeps its Sent badge, **Accepted** and **Declined** until
it is answered. One already waiting for approval keeps its badge until an
owner, admin or hiring manager approves it or sends it back with a note (never
their own request; they see the salary to do so). Both can be changed too, and
are then a plain figure again. Accepted, declined and removed ones cannot be
changed. The API keeps every step (request approval, send, accept, decline,
withdraw) and the webhook events that go with them, for outside programs.

The card of a job on the Jobs tab is one row when there is nothing more to
tell (1.261.16): the job and client, the fit with **Why 82%?**, the stage,
**Move to…**, then its buttons, always in one order (email client, WhatsApp,
score fit, make offer, schedule interview), on a phone too (its icons a little
narrower there). The offer is one line under it: the figure,
its status, the pencil, its other buttons and **Record placement**, then its
terms and who approved it. Without an offer, Record placement ends the first
row. Forms, reasons and errors open under the row they belong to.

The salary is protected like other
salaries (`offers.salary:read` / `:update`, enforced by the database too, never
in the audit log). Approvers see an offer still waiting for them in their
dashboard's Today list (1.191.0; no salary there).

## Placements and fees ✅

Recording a placement (on a candidate's job at the offer stage, "Record
placement") moves the application to placed. **The candidate follows ✅
(1.93.0):** in the same step their status becomes Placed (whatever it was:
Looking out, Passive, Not looking), and their current salary becomes the one
they were placed at: the agreed salary on the placement report, or without one
the salary offered (an accepted offer's first), and their expected salary is
cleared (they are no longer looking; a later screening call sets current and
expected again). Salary notes stay. Each part needs its permission (`candidates.status:update`,
`candidates.compensation:update`), and the audit log records that they changed,
never the amount. A placement has the start date,
the guarantee period (90 days unless changed), the recruiter credited (whoever
records it unless changed), what happened (placed; fell through, with the day
they left, which must be within the guarantee; or did not start), and the
invoice (not invoiced; invoiced, with its number and date; paid, with the date,
not before the invoice; dates default to today). The agreed salary and the fee
are separate, like candidate salaries: only owners, admins and recruiters see
or change them (`placements.fees:read` / `:update`), the database hides them
from everyone else, and the audit log records only that they changed. The fee
is a percentage of the yearly salary (a monthly salary counts 12 times; worked
out to the cent on the server, with a preview in the form) or a fixed amount.
**The placement sheet.** The job title, company and job type (permanent or
contract: contract and temporary jobs are contracts) are filled in from the job
and can be changed on the placement; clearing the title or company goes back to
the job's. The client's **PO number** and the **end date** (a contract's end,
or whenever the placement ends) are optional; the end cannot be before the
start. The invoice uses the sheet's title and company, and its template can
show the PO number (`{{placement.poNumber}}`). On the candidate's job, the
placement shows the job and company with its type and PO number, four figures
(fee and how it was worked out, dates, guarantee, where the invoice stands), a
**billing timeline** (start, invoice, payment due, overdue once past, or paid,
guarantee end, contract end) and, folded under **Details**, the salary, fee %,
recruiter and the rest. The invoice's preview, PDF and Word are in one Invoice
menu beside Send now. A numbered invoice shows as queued until the mail provider
accepts it. If delivery fails, correct the billing contact and choose **Retry
email** to reuse the invoice number. The client and recipient are checked again
at delivery. PDF and Word downloads preserve the issued documents. For older
invoices, the original emailed PDF is available if its attachment was retained. The **Placements** page is a table (candidate, job, type,
dates, fee, invoice) with each row's actions in a ⋯ menu.

**Retainer (a retained search).** On the job page, those who may see fees
see the job's **Retainer**: the stages the client pays while the search runs
(Engagement, Shortlist, ...), each with an amount, when it is due (on a date,
or a number of days after the retainer was signed or the placement starts) and
its invoice (not invoiced, invoiced with its number, paid). What the stages
add up to is taken off the fee of the **first placement on the job** (not a
cancelled one): that placement shows the retainer and the balance, its
timeline shows the retainer stages, and its invoice is for the balance
("less the retainer of ..."); when the retainer covers the whole fee there is
nothing left to invoice. A fee in another currency is left as it is. In the
fee totals (the Placements page, a client's billing) each stage counts under
its own invoice state, and only the balance under the placement's. Like
salary and fees, retainers are hidden by the database from those without
`placements.fees:read`, and the audit log never records their amounts.

The **Placements** page is a dashboard of the placements that started in
the dates chosen (this year by default, last year, all time or your own
dates). Cards count and filter them: starting soon, in guarantee, guarantee
ending within 30 days, not invoiced, overdue (invoiced and past the due date)
and replacement owed; a second click shows all again. The fees strip shows
what was billed, paid, invoiced but unpaid and not invoiced, per currency
(fall-throughs and no-starts not counted; added up by the database over every
matching placement). The table shows each guarantee's state with the days
left and its end date, the fee, the invoice and the placement's own recruiter,
with search, filters (recruiter, company, guarantee, invoice) and sorting,
100 at a time; the choices are remembered in the browser. "Today" is the
agency's (Malaysia time), from the server. The list stops at 500 placements:
when there are more, the page says how many and asks to narrow the dates,
rather than counting only part of them as if they were all. A fall-through means the client is owed a
**replacement**: the placement shows "Replacement owed" (listed at the top of
the Placements page) until it is marked provided or refunded.

**Terms of business and invoicing ✅.** Each client has **terms of business**
on its page: one rate, or **tiers by annual salary** (e.g. RM 120,000 and
above: 25%, 3 months' guarantee, 30 days to pay; below: 18%, 2 months, 14
days), edited as a table where rows are added and removed, or filled in from the
signed document by Bola (1.270.0). Each rate has the
fee as a % of the annual salary, the guarantee (in months or days), the
payment terms in days, and a **payment method / remarks** column for other
arrangements (e.g. 50% on signing). Also when signed, notes, and the currency
of the salary bands. A new placement starts from the rate for its salary,
picked as the salary is typed in (monthly salaries count 12 times; the fee
%, guarantee and payment terms, and the job's hiring contact as the invoice
recipient), and any of it can be changed for that placement. The
placement sheet says **who receives the invoice** (a dropdown of the client's
contacts, "Name — email"), the **payment terms** and the **due date** (the
invoice date plus the terms, worked out as the start date changes, unless
set by hand; a date set by hand that the invoice goes out after gives way to the terms), and whether to **email the invoice on the start date**. On that
day (at the hour set in the template, in the agency's time zone; moved with
the start date) the invoice is numbered, made as a PDF from the agency's
**invoice template** (Settings > Invoicing: who it is from, bank details,
numbering, tax such as SST, the fee line, footer, and the email's subject and
message, all with {{fields}} such as {{invoice.total}} and {{invoice.dueDate}},
clicked in where the cursor is, with a preview) and emailed to the recipient;
the placement becomes invoiced with that number. "Send invoice now" does the
same at once; the invoice downloads as a PDF or Word file (a preview before it
is sent). An invoice is never sent twice; one that cannot be sent on its own
(no fee recorded, no recipient) says why on the placement. The invoice email
is shown only to roles that may see salaries, and the audit log records the
number and recipient, never the amounts.

## Automations ✅

Settings › **Automations** has rules that read as **When · If · Then**: WHEN
something happens (a candidate applies or is added to a job, moves to a stage,
an interview is booked, a placement starts, its guarantee ends, its invoice
falls due unpaid), IF the job is at a given client (optional), THEN after some
days (or before, for the dates) email the candidate, the client's hiring
contact or the recruiter, and/or give the recruiter a task; up to three things
each. Emails use fields like `{{candidate.firstName}}` and `{{job.title}}`;
automated emails never show salaries.

Seven ready-made ones are added, switched off, the first time the page is
opened: application received, interview reminder the day before, not
progressing (2 days after rejected), placement check-ins at 30 and 90 days
(email and a task), guarantee ending a week before (task) and invoice overdue
(task). Each can be changed or removed, and new ones added.

Each automation either **sends on its own** or **asks first**: its emails then
wait under **To approve** until a recruiter sends or skips them (sent from the
approver's mailbox). New automations start from the company's default, set on
the same page. Emails go out from the recruiter's mailbox (the job's owner, or
the placement's recruiter); tasks go to them too and show in their
**Dashboard**'s Today list, ticked off there (**Done**).

An automation runs at most once per application, interview or placement. When
it is due it checks again that it still applies: a candidate no longer at that
stage, a cancelled interview, a placement that fell through, a paid invoice or
a switched-off automation skip it. A moved interview or start date moves it.
The **Log** shows what each did, or why not.

## Folders ✅

The **Candidates**, **Contacts** and **Companies** lists each have their own
folders, as tabs above the list: **All**, the person's folders, those shared
with them (with a people icon) and **+ New folder**; a long row of tabs
scrolls sideways. The open folder's name, who sees it and its Share, Rename
and Delete sit on one quiet line under the tabs. Opening a folder shows only what is in it, and the search,
Advanced search, Owner and the other filters still work inside it. The
folder last opened on each list opens again next time (on that device).

- **Put records in a folder**: choose rows (click them), then **Add to
  folder ▾**: a ticked folder holds all the chosen (untick to take them out),
  a half-ticked one some of them; typing a name not used yet makes a new folder
  with them in it. Or drag a row by its name onto a folder (the chosen rows go
  together when it is one of them). Inside a folder, **Remove from this folder**
  takes the chosen out. At most 500 at a time.
- An **In folders** column shows the folders each row is in.
- **Share** (the folder's owner): add anyone of the agency, or remove them.
  Those it is shared with see it under *Shared with me* and may add and remove
  records; only the owner renames, deletes or shares it. Someone may **leave**
  a folder shared with them.
- **Rename** and **Delete folder** (the owner). Deleting a folder, or taking a
  record out of one, never touches the records themselves.
- A folder shows, and counts, only records the person may see (e.g. a role
  that sees only its own candidates sees only those in a shared folder), and
  only records that exist and they may see can be put in one. Merging
  duplicate candidates keeps the one kept in the duplicate's folders.
- Everyone may use folders by default (`folders:use`); the **Roles and
  access** page can take it away from a role. Every change is in the audit log.

## 5. Notes and activity

✅ Notes (general, screening, interview, call) on candidates, jobs, companies
and contacts, shown with the record's **activity** (who changed what and when,
from the audit log; salary changes never show amounts) in one timeline. A
screening note starts with screening questions to fill in. Hiring managers can
write interview notes. A note can be marked **sensitive** (e.g. salary talks):
only roles that may see salaries can read or write it, the database enforces
it, and others see "2 sensitive notes are hidden". You delete your own notes;
owners and admins any. Next: templates per company and notes on an
application.

✅ **Edit a saved note or call** (1.156.0; the owner: "also for all these
activities, update calls, normal calls, etc allow me to edit the activities
too", "but after editing it shouldn't increase the kpi count"): the reader of
*Notes and activity* has **Edit** (the pencil) on every note its writer may
change (Edit notes); owners and admins (Edit anyone's notes) on anyone's. A
call opens in place in the form it was written with, pre-filled: a screening
call, reference check, update call (a candidate's or a contact's), business
development call, internal interview or client meeting in its sections from
Settings (read back from the note: each "Label: answer" line in the list's
order, the rest under *Other notes*; one hidden or renamed since stays as
written), a client meeting or internal interview with its **Colleagues who
joined**; a general note, a note of a call or an interview note as its text,
with @ to tag as when writing it (so is a screening or reference note written
in *Add a note* with @ tags, or typed from the screening questions rather than
in the sections, so its tags can change and nothing lands under empty boxes).
The edit is based on the note as it was when **Edit** was pressed: if someone
else saves it meanwhile, Save says so instead of overwriting their change,
even after the list was read again. A screening call's *Edit the call's
notes* (on top of a candidate's Notes and activity) opens the same. **Save**
and **Cancel**. What can change is what was written and who joined (and who
is tagged); **the date, the kind, the writer and the Sensitive mark stay as
logged**, so the note still counts once, on its day, for whoever it counted
for: editing never adds a call or a meeting to the dashboard, the targets or
the Performance report, and only changing who joined moves a meeting's credit,
as before. A "Call on 8 Nov 2026 by Hafiz" line (a call logged later or made
by someone else) is shown and kept as it was. A **whole recorded call**
(transcript) and **WhatsApp messages** brought in cannot be edited
(`NOTE_NOT_EDITABLE`). A sensitive note is edited only by who may read it (to
anyone else it is not there), and everyone tagged in it must read it. The
edited note says **"Edited 9 Dec by Aisyah"** beside its date (the full time
on pointing at it; "edited" on its row in the list). Each note has a
`version`: if someone else saved it while you were editing, Save says
"Someone else changed this note while you were editing it" with **Reload**,
instead of overwriting their change (`CONFLICT_STALE_VERSION`). Someone newly
tagged is told in their bell once (the bell counts a tag from when it was
made); someone tagged before is not told again; someone taken out is no longer
tagged. The record's Activity says "edited an update call (what was written,
who joined)"; the audit entry (`note.updated`) keeps the note's id, kind,
which parts changed and who was tagged, added or taken off by id, never the
words. Editing never reads or writes a call page's draft of a new call.
**Edit notes and Delete notes are apart** (the owner: "segregate to edit and
delete separately, so i can choose to allow them to edit but not delete"),
each its own tick in *Settings › Roles & access*, for your own notes and for
anyone's: *Write notes* (`notes:create`) no longer edits or deletes; **Edit
notes** (`notes:update`: your own, and who joined your meeting or interview)
and **Delete notes** (`notes:delete`: your own) do, and with them **Edit
anyone's notes** (`notes.any:update`) and **Delete anyone's notes**
(`notes.any:delete`), which *Edit or delete anyone's notes* (`notes:manage`)
became. Every role and named role kept what it could do: one that wrote notes
got the first two, one with the old permission all four. The note's writer is
offered both Edit and Delete (the reader offered Delete only to those who may
delete anyone's); a role without Edit notes (or Delete notes) sees them
greyed on its own notes, saying which permission to ask an admin for, and so
does the editor were it opened anyway; if the role changes while it is open,
the form says so and keeps what was typed.
A call opens to edit even for a role without **See dropdowns and fields**
(`settings:read`): in the sections it was written in, read off the note
(HyPlug's own by name, a company's up to the 100 characters Settings takes),
with HyPlug's own it has not in their usual places, saying so (it said
*Loading…* for ever before); it keeps the sections it opened with while the
form is open. Every section's answer opens in its own box wherever its line
stands in the note, so a note written before the company moved its sections,
or by someone who does not see its order, reads right; saved again, it is in
the company's order. Nothing else a role may do
waits on that read either: importing a CV from WhatsApp, a LinkedIn message
or profile, Outlook or a file dropped on Bola takes HyPlug's own source
(*Direct*, or *LinkedIn*), and reviewing a CV, a client's benefits, Leads ›
Clients and *Who are you looking for?* go on with HyPlug's own lists
(`useFieldSettings`: `failed`, `readFieldHelpers`).
A refusal names its permission as Roles & access does ("Your role can't
import CVs. An admin can allow it in Settings › Roles & access (Import
CVs)."; `web/src/components/refused.ts`), and every group of permissions
there has a plain heading (`MODULE` in `labels.ts`).
**/date** works in the editor as when writing a note (1.184.1; see *Remind
yourself with /date*): a day picked reminds whoever edits it, and the days set
before stay as set; the note's reminders not done yet take its first line as
edited (1.158.1: words taken out are not left on the task; audited as
`task.updated`, without the words). `PATCH /v1/notes/{id}` (`version`,
`body`, `mentions`, `attendees`, `reminders`); `edited_at`, `edited_by` and
`version` on `note`.

✅ **Notes as a list beside a reader** (1.116.0, the owner's pick of four
designs): *Notes and activity* lists everything newest first, each note one
row (its kind's coloured icon and name, a short time, the first two lines of
its words), and shows the chosen note in full beside the list (under it on a
phone): kind, who, the whole date and every word. A call's notes, and a
reference check's, read as a full call's summary does (1.307.1; the owner: "if u
look at the summary section, its so organized"): each heading on its own line,
all said under it as bullets below, whoever is tagged highlighted. Its tabs are **Calls**, **Reference checks**, **Notes**, **Changes**
and, last, **All** (those with something in them; 1.307.0, the owner: "move the
All tab to last so default is always Calls tab"): it opens on Calls, with the
latest call read, or on the next tab with something where there is no call.
Changes to the record are one grey line each in the list. Times are short and plain: *2:05
pm* today, *Yesterday, 2:05 pm*, *Mon, 2:05 pm* this week, *24 Nov* this
year, *24 Nov 2025* before; pointing at one shows the whole date. The search
looks through everything until a tab is pressed, a note opened from the bell
shows on its own tab, and so does one just written. A note being edited stays
open whatever tab is looked at; choosing another one asks first whether to drop
what was changed (1.307.0).

✅ **Tag a teammate with @** (1.114.0): typing **@** in *Add a note* (on a
candidate, contact, company or job) lists the teammates who can read the
note, best match first; the arrows and Enter (or a click) put "@Name" in,
Escape closes the list. Only active teammates who see the record are offered
(a recruiter whose candidate access is "own" is not offered someone else's
candidate), and with *Sensitive* ticked only those who may read sensitive
notes; the note cannot be added while it tags someone who could not read it.
The server checks each one again, as that person (`GET
/v1/notes/mentionable`, `mentions` on `POST /v1/notes`, at most 20; you may
tag yourself too, 1.129.0: the note then reminds you in your own bell, "You
tagged yourself in a note on ..."). Saved notes show their tags highlighted. Whoever is tagged gets
a bell item for seven days, "Ben Tan mentioned you in a note on Contoh
Berhad", naming whoever tagged them (an owner or admin who tags someone in
an edit of a teammate's note is named, not the note's writer, 1.158.1), with
the note's first words (a sensitive note says only that it is
one), which opens the record's *Notes & activity* with that note unfolded,
in view and marked; the morning email names it under *Notes and meetings
that tag you* but leaves the note's words in HyPlug. It can be turned off in
Settings › Your account › Notifications (`mention`). Deleting the note
takes the item away, and the tag rows are hidden by the database from anyone
who cannot see the note. The audit entry says who was tagged.

✅ **Reply to a note** (1.305.0; the owner: "also note on
cdd/company/contact/jobs and all function, give a reply too", "and replies
ought to trigger notification too"): every note, call or meeting open under
*Notes & activity*, and in the panel beside a list, has a line under it to
write a reply; the arrow at the note's top goes to it. Replies stand under the
note they answer, oldest first, with who wrote each and when; the note's row
says how many there are, by whom the latest is and when, and the search finds
their words. Under a call kept with its full call, the replies to both are
shown together. A reply begun is kept with its note while others are read (its
row says *Reply not sent yet*), and leaving the page keeps it; in the panel
beside a list you are asked before another person or note takes it away. Beside
a CV being edited the replies under the call notes are there to read.
- **Who may**: anyone who may write notes, under any note they can read,
  whoever wrote it and whatever its kind (a whole recorded call and WhatsApp
  messages too). A reply is as visible as its note: under a sensitive one the
  database hides it with it. Your own can be edited and deleted as your own
  notes can, anyone's by a role that may change anyone's notes; "Edited 9 Dec
  by Aisyah" is said as on a note, and an edit someone else made meanwhile is
  never written over. At most 200 under a note, 10,000 characters each; the
  note deleted, they go with it (you are told how many first).
- **Who is told**: everyone in the note's conversation, from then on: who
  wrote it, who is tagged in it or listed as having joined, who replied to it
  before, and who an earlier reply tags. One bell item a note however many
  replies there are, "Ben Tan and Hana Aziz replied to your note on Mei Tan"
  ("a note" when it is not yours), with the newest one's first words (never
  a sensitive note's), which opens the note with that reply in view and marked.
  It goes once you reply, after seven days, or when the reply is deleted. A
  note copied from JobAdder counts as nobody's own. The morning email says how
  many notes have replies and on whom, never the words. It has its own switch
  (`note_reply`).
- **Tags in a reply** (**@**, as in a note) are told as tags: "Ben Tan
  mentioned you in a reply on Mei Tan", under the tags' switch and on the
  Dashboard's Today list, where a note that tags you, in itself or in a reply,
  is one row and leaves once you have replied. Other replies are not on Today:
  they ask nothing by themselves.
- **What it counts for**: nothing in the numbers. A reply is no call, meeting
  or note of its own in the dashboard, reports or targets, and does not change
  when someone was last contacted. It does count as work on a contact or a
  company, so they are not shown as untouched. The record's Activity says when
  one was edited or deleted, never its words.
- Bola reads them with the notes ("what did we say about …", *Catch me up*:
  those under notes that are not sensitive), and a person's data copy holds
  them after the note they answer. `POST /v1/notes/{id}/replies`,
  `PATCH` and `DELETE /v1/notes/{id}/replies/{replyId}`; `replies` on each note
  of `GET /v1/notes`; kept in `note_reply` and `note_reply_mention`.

✅ **Remind yourself with /date** (1.131.0): typing **/date** in *Add a note*
opens a small calendar under it (Today, Tomorrow, In a week, or any day from
today: the agency's days, as the bell counts them, wherever the computer is);
the day chosen is written in its place ("📅 12 Dec 2026"), Escape or
Cancel leaves "/date" as typed. Under the note: "🔔 Reminds you on 12 Dec
2026, in your bell that day". When the note is added, each day still written
in it (at most 5; a day already past is only words) becomes a task of yours
due that day (`reminders` on `POST /v1/notes`): in the bell on the day ("Due
today · Siti Aminah", opening the note on the record's *Notes & activity*, as
a mention does), in the Dashboard's Today list with the same link,
ticked off there. A reminder is a task: only roles that see tasks
(`automations.tasks:read`) are offered /date (the server refuses reminders
from others), and turning off *Your tasks and note reminders* in Settings ›
Your account › Notifications silences both. Its title is the
note's first line ("Reminder: Call back about the bank offer"; a sensitive
note's only "Reminder: a sensitive note"); the morning email says "Reminder
of your note on Siti Aminah", never the note's words. Deleting the note
deletes its reminders (and the placeholder of one Bola set, 1.253.13), as does
deleting the record for good (the Bin, or erasure); merging duplicates moves them to the record kept.
**Editing a note** (1.184.1, the owner: "also /date doesnt work when editing
note"): /date works in the editor too (a note's text, or a call's *Other
notes*), with the same calendar, the same "🔔 Reminds you on …" line and the
same limit. Save sends the days written in it from today on (`reminders` on
`PATCH /v1/notes/{id}`); the server adds a reminder for whoever edits it
(they must see tasks) only for a day the note does not remind of yet, anyone's,
done or not, so a day is never reminded twice, and a note reminds of at most
5 days in all (those set before included). Taking a "📅" day out of the
words does **not** delete its reminder (tick it off under Your tasks);
deleting the note still deletes them all. The record's Activity (`note.updated`)
lists the days added, never the note's words. A call logged later is titled
by what it says, not its "Call on … by …" line. Saves at the same moment take
turns on the note, so a day is still set once and the limit holds; a note
deleted meanwhile is not found, leaving no reminder behind. Cancel always
leaves the editor, even while too many days keep Save off.

✅ **A contact's calls** (1.98.0): a contact's page opens a **Business
development call** (briefcase icon) and an **Update call** (phone icon), each
written up in its sections, set in Settings › Dropdowns & categories
(`contact_bd_call`: hiring needs, how they hire now, challenges, fees and
terms, decision makers, timing, next steps; `contact_update_call`: roles
update, feedback on candidates, new needs, company news, next steps). The
call is spoken or recorded (both sides) and the AI sorts it into the
sections, numbers hidden from it, as on a reference check; a recorded call
may be kept whole as a sensitive note (roles that see sensitive notes and
salaries). Each is a note of its own kind (`bd_call`, `update_call`) on the
contact, pinned as their latest call and counted with the calls in the
activity report. What is typed on a call page is kept through a reload of the
page in that browser tab, until it is saved, the tab is closed, or you sign out
(1.145.0).

✅ **Work status for new candidates** (1.72.0, Settings › General › *New
candidates*; owners and admins, `settings:manage`): the work status every
candidate uploaded or imported from then on starts with (Unknown until
chosen, Looking out, Passive, Not looking or Placed), when the upload gives
none: CV imports (from the moment the file is added), a new candidate,
careers page applications. One given (an Excel column) is kept. Candidates
already in HyPlug keep theirs, including when a new CV for one of them is
imported (a CV says nothing about work status). Changing it is in the audit
log.

✅ **Screening call** (candidate page: *Screening call*): the candidate's CV
on one side (the newest one they sent; PDFs as they are, Word files as text;
any version can be picked) and the call on the other, so the CV stays in view
while you take notes. For questions to ask, open **Bola**: it knows whose call
it is (1.268.0; an AI assistant panel stood under the CV before). One *Save the call* updates the
profile with what was asked: **salary and currency** (current and expected;
needs `candidates.compensation:update`), **notice period** (the company's
list, as buttons, wrapping onto two rows; *Not known* clears it),
**nationality** (type to find any country; your ★ starred countries stay on
top), **work authorization**, and **work status** (1.72.0: Unknown, Looking
out, Passive, Not looking, Placed, as buttons in the card's colours; needs
`candidates.status:update`, as on the card). The source is not asked on the
call (Import and the profile set it). A **Save** at the top, beside the call's
title (1.222.0), does just what *Save the call* at the end does, so a call is
saved without scrolling down; every call and meeting written up in sections
(an update call, a business development call, a client meeting, a reference
check, an internal interview) has one at its top too. **Pressed while the call is recorded, Save ends it** (1.261.12):
the recording stops as with *End*, its last words are read, the call is saved
and the profile opens, from the one press (the buttons say so: *Ends the
recording and saves the call*). Whoever keeps the full call has it saved
unsorted; without it (a role that cannot keep it, or *Keep the full call*
unticked) the words are sorted into the boxes first, by themselves. Nothing
heard, sorted only roughly or not at all: the page stays, says why, in view,
and Save works again. A call neither kept nor sorted is left out by the next
save: that is said, there and beside the button, and with nothing in the boxes
Save stays off until it is sorted again or something is filled in. Nothing
heard in a recording after another: the ones before it are saved by the next
press. While Record call is still starting (the microphone not allowed yet),
Save waits. Enter in a box never ends a call: it does nothing while
one is recorded. **A call is saved once, then
left** (1.253.18), whichever call it is: from the press of Save until the page
is left both Save buttons are off and say what goes on
(*Ending the call…*, *Sorting the call…*, *Saving…*), so a second click or
Enter does nothing. Saved, the main profile of the candidate (or the contact's
page) opens at once, at its top, and says so in a line there (*Update call
saved. It is under Activity.*), with how many parts of the recording could not
be written down, if any; the call page is given up (its record's tab,
the browser's Back, and docking the mail or calendar lead to the profile, never
to an emptied call). Someone who
went to another page meanwhile stays there, and finds the line when they next
open the profile. Failed saves keep the form and its entries open, Save on
again. Every try at saving a call carries the same name, so the server keeps it
once: when the connection drops while saving, the form says it may be saved
already and Save again is safe, and a page reloaded while saving (the browser
asks first) brings the call back as that same call. One changed since it was
kept is refused, saying so: its note is edited under Activity instead. Save waits while words said into the mic on the page are still being
written in. The profile explains when a later call's salary was kept. The
notes become a screening note (sensitive if ticked). It is all or nothing: if
one part is refused (e.g. someone saved the profile meanwhile), nothing is
saved, and the notes typed are kept. The
audit log records that a call was saved, never the salary. A candidate
changed during the call (a CV uploaded then fills in where they work now) no
longer stops the save (1.145.0): the call is saved again over the newer
version, all that was typed kept. Fields that go together are taken
together (1.146.1): a salary with its currency, period and wording, a notice
period's number with its unit, a work authorization's status, basis and
note, so a figure said on the call is never saved in a currency or unit
someone else changed. Only when the same field (or one that goes with it)
asked on the call was changed there too is the save refused; *Reload their version* then takes
theirs and keeps everything typed on the call, to be looked at and saved.
What is typed on a call page is kept through a reload of the page in that
browser tab (the browser's reload, or *Reload* for a new version of HyPlug),
until it is saved, the tab is closed, or you sign out (1.145.0); brought back
over a newer version of the candidate, it is saved as above. A recorded call's
words brought back in the call notes are sorted into the boxes before the call
is saved, even when edited since and the call recorded on (1.146.1).

Salary notes are separate from calculation input and remain when figures are applied or an older API client updates pay. New screening calls keep an immutable, salary-protected snapshot of the reviewed figures, original descriptions and notes, shown with each call on top of the candidate's Activity. Backdated calls keep their supplied figures without replacing a later profile salary. An update call's (1.257.0) holds only the parts given on it, under its own name. Older calls whose original amounts were never stored cannot be reconstructed.

Salary descriptions on a screening call accept shorthand such as `16k`, `10% lateral`,
AWS and contractual/13th-month bonuses. A basic salary given as a range
("RM 9500-10,000", "9.5-10k") uses its higher figure, with a note saying so
(1.70.2), so "25-30%" works out from it; a bonus or allowance range still needs
one figure. The figures are worked out as the wording is typed (1.144.0) and
shown beside it like a receipt: the fixed monthly figure with its basic salary,
allowances and bonus, then the expected salary, in the same type. They go into
the form by themselves; any figure, its currency or its period can be changed on
the receipt, and a change by hand stays until the wording changes again (figures
saved earlier are not replaced when a call opens). Currency and period are read
from the wording ("INR 30k", "12 lakhs every year", "15,000 swiss francs"): about
65 currencies are known by code, sign or name (1.253.21; one list,
`backend/internal/platform/currencies`, which the menus, job descriptions,
receipts, spoken searches and the amounts kept from the AI follow; the web app's
and the AI worker's own lists are checked against it by a test). A word
several countries use ("dollars", "kroner") is a point to check: the receipt asks
which one, unless a code, a country's name ("¥30,000 RMB", "20,000 riyals (QAR)"),
the currency already chosen or the current salary's says it. Choosing it beside
the figure answers the question, for both salaries when both used the word. A
currency the menu does not list is typed under **Other…**. Wording put in for the
recruiter is worked out the same way. Removing all the salary
wording clears the salary. A figure in another currency shows about how much it
is in ringgit beside it, small and grey, for the same period ("≈ RM 15,928";
for a range, "≈ RM 12,000 – 14,500"), worked out again as the figure, currency
or period changes; on a narrow receipt it sits right under the figure. Hovering
gives the rate and its day ("BNM rate 9 Dec 2026: 1 INR = RM 0.0503"). The
rates are Bank Negara Malaysia's, fetched once a day by the worker (see
*Exchange rates* below); the browser converts, so no salary is sent anywhere
for it. Nothing is shown for ringgit, or for a currency Bank Negara does not
quote. The candidate's banner, the **Salary** tab and **Salary & notice**
beside the CV editor show the same line under or beside a salary in another
currency. **Save the call** saves both
the reviewed amounts and original wording in the protected compensation record. The
candidate card shows the fixed figure, excluding performance pay, employer EPF and
conditional allowances. Bonuses without guaranteed terms stay visibly excluded
and do not block applying the fixed figures. Missing or conflicting explicitly
guaranteed bonus terms need review.
Daily/hourly/weekly rates need working-time information and cannot be assumed monthly.
Salary is calculated in Go and is never sent to AI. Annual fixed allowances are
spread over 12 months, half-yearly ones over 6, quarterly ones over 3. Mixed currencies, negative amounts and ambiguous current
ranges require review; percentage expectations cannot silently change currency.
Yearly figures (`/yr`, `per annum`, `p.a`, `per yr`, `yearly`, and `a year`,
`in a year`, `every year`, `each year` said right after the figure: "120k a
year", not "raise a year ago") are converted to monthly; hourly, daily,
weekly and fortnightly rates require review. A half-year's and a quarter's pay
are converted too. All of this only where the year or the quarter is said of the
pay (1.308.2): "RM 8,000 (reviewed annually)", "RM 8,000 with annual medical" and
"RM 8,000 with quarterly targets" are a month's pay, and where the words may mean
either ("RM 120,000 annual OTE", "RM 96,000 annual contract") it is a point to
check, answered by writing "per month" or "per year" right after the figure.
Salaries saved before keep their figure. Negated bonuses such as `no AWS`
are excluded. Multiple expected figures or clauses must be clarified rather
than silently dropping amounts; decreases use a negative percentage.
Named allowances cannot become basic pay, even when entered first or when the
basic pay is missing or invalid. A fixed bonus expressed as a percentage needs
its basis clarified before applying the figures.
An expected salary can be recorded without a current salary.
Space-grouped amounts, em-dash ranges, `pct`/`per cent` and `plus` separators
are accepted, and so are `&`, `and` and `dan` between two kinds of pay ("RM 8,000
& RM 500 allowance", 1.308.1). A total typed beside its parts ("total RM 8,500",
"= RM 8,500", the year's figure beside the month's) is only compared with them,
and a point to check when it differs. A second salary in the same box ("RM 8,000
nett, RM 9,000 gross", "expected RM 9,000") is not added to the first: which one
counts is a point to check. One-off and sign-on payments and a notice period are
left out; a raise ("RM 500 increment") is a point to check. Points to check are highlighted on the receipt, and **nothing
about the salary stops a call from being saved** (1.307.1; the owner: "can you
just default to keep these figures and allow user to save the call"). The
figures are saved as they stand, points to check or not. Wording with no figure
in it ("Confidential", "2,000 per week"), and anything typed in a figure's box
that is no figure, goes to Salary notes as typed ("CS: …", "ES: …"), and the
profile keeps the figure it has, with the wording that one came from; the
receipt says so while typing, the profile once saved. A figure may be typed as
people write one ("8.5k", "RM 8,500"), and a range the wrong way round is turned
round. Save pressed before the wording was read waits up to 5 seconds for it;
when it cannot be read, the words go to Salary notes. *Edit salary* on the
profile still refuses invalid/missing amounts, currencies and reversed ranges,
as does the API. The server always calculates with the company's
saved rules (the browser cannot choose a formula), so salary updaters need no
access to Settings; money is counted exactly, never with floating point.

**Settings → General → Salary calculation** chooses fixed allowances, guaranteed
bonus, the bonus basis and rounding for the company. Defaults spread guaranteed
extra months over 12 months using basic pay, then add fixed allowances. Changing
settings affects future calculations; saved salaries remain as reviewed.

**Exchange rates** (the `rates` module): Bank Negara Malaysia's daily rates to
the ringgit, from its open API (`HP_FX_RATES_URL`, no key), fetched by the Go
worker once a day (the `exchange_rates.fetch` job, one for the whole server,
queued again a day after each fetch and by the worker's hourly upkeep when none
is waiting, as when no rates are stored yet). They are the same for every
company (one table, which companies only read) and are kept with their unit
(per 1, or per 100 for such as JPY and IDR), the day Bank Negara quoted them and
when they were fetched. A failed fetch keeps the rates already stored and is
tried again; nothing about salaries is in it. The fetch runs in the first
company's queue, so only that company's **Settings › System** shows it, as
"Fetching exchange rates to the ringgit (for the whole server)": while Bank
Negara cannot be reached its admins see failed fetches (one more after each
round of retries, as the upkeep queues another), which need nothing from them.
The RM line says which day's rate it used to screen readers, and shows "(rate
of 2 Dec)" when that rate is more than a week old (Bank Negara stopped quoting
the currency, or the fetch has been failing). `GET /v1/exchange-rates` gives
them to roles that see salaries; the RM line beside a salary is only an
approximation shown in the browser, rounded to the ringgit, and is never saved.

The notes are asked item by item, as the company sets them in **Settings >
Screening call** (starting with RFL and LF, reason for leaving and what
they look for; notice period and salaries have their own fields; add,
rename, reorder or hide them): a box per item, then "Other notes"; the note reads "RFL: better
prospects", one line per item answered (a blank line typed inside an answer is
left out, so all of it stays under its label: 1.307.1).

✅ **Dictation** (1.65.0, `dictations:create`: owners, admins, recruiters,
sourcers, hiring managers): speak instead of typing.
- **Call notes** (top of the *Screening call* and *Reference check*): speak
  (🎤) or type the call as it went, in any order; **✦ Sort into the boxes**,
  pressed when ready (1.105.0: nothing is sorted by itself), has the company's AI move every part, in the speaker's
  words, to the box it answers: the call's items (RFL, the push factor; LF,
  the pull factor; the reference questions), and on a screening call
  anything about salary (always into **Salary notes**, as "CS: ..." and
  "ES: ..." lines, never into the current salary breakdown or the expected
  salary, which the recruiter fills in: 1.212.2) and the notice period
  (an "NP: ..." line in Other notes); the rest goes to Other notes. **No number
  reaches the AI**: every number is sent as a code in no order (⟨r93⟩, ⟨z45⟩), so
  that the AI cannot count them itself, and put back on the server (1.261.11);
  a number a call says again has the code it had before (1.291.1). When the
  numbers do not stand beside the words they were said with, or the AI made one
  up, it is asked once more; an answer that still mixed them up is not used
  (sorted roughly instead, below, or the notes stay as spoken). A number it
  still made up shows as **(?)** in a recorded call's notes, to look up in the
  call's words, and the rest of the notes stay (1.291.1); a person's own notes
  and a spoken note are not used with even one.
  Whatever the AI wrote that fits no box goes to
  Other notes, never dropped (1.261.10). **Without the AI** (off, the month's or the
  feature's limit used, or no answer of use) call notes are still sorted,
  roughly and free (1.195.0): the meaning model in the AI worker puts each
  sentence, word for word as said, in the box nearest in meaning (a short
  answer goes with its question; the rest to Other notes; numbers read only as
  "a number"), and the box says it is a rough sort to check ("Roughly sorted
  without the AI … Check each box"). Not counted in AI usage (an answer of no
  use before it is); the words are
  never logged. Where the meaning model is not installed, the box says why
  they were not sorted, as before. An AI that brings nothing back at all never
  costs the words (1.308.1): a person's own notes are then sorted roughly, or
  stay in the box with why; a recorded call it found nothing in stays with its
  words, to **Sort the call again** (one part of a long call with nothing for
  the boxes is taken for small talk). Notes not sorted (not asked, or no sort
  at all) are saved with Other notes, and the box says so ("Not sorted
  yet: Save keeps it as it is, with the other notes"); a recorded call's
  words are not. Long notes or a long call are sorted a part at a time,
  cut between sentences, a question kept with its answer, each part well
  under what the server sorts at once (1.105.2: *Sorting into the boxes…
  part 2 of 3*); a part that fails stays to sort again, the parts before
  it already in their boxes. Text sorted into a box being typed in is
  added under it without moving the cursor (1.105.2). **The notes show while the
  AI writes them** (1.291.0): each line it has finished stands in its box at once,
  in purple, under what the person has there, the first ones after about two
  seconds. They are only shown until the whole answer is there and its numbers
  were checked: the boxes stay the person's to type in, a page reloaded or a
  sort that failed leaves none of them behind, and Save waits as before. Every
  box of a call is as high as its text. Counted in Settings › AI usage as *Call notes
  sorted* (`call_notes`), within the company's limits.
- **Speak an email** (1.67.0, 1.67.1): a 🎤 beside *Message* in every email
  window (a candidate's or contact's, the client email about candidates, one
  email to many, and Outlook's New mail, Reply and Forward). The words go in at
  the cursor, a space apart from the words either side (with no place chosen,
  above the signature and any email quoted below), then the company's AI
  writes them as meant (*Tidying what you said…*, the message waits): said
  into an empty message, a whole email (a greeting to the person, short
  paragraphs, a sign-off with the sender's name, none when the message has a
  signature) and a subject when there is none, never over a banner (below one
  it was said after); said into an email being written, just that passage,
  where it was said. Filler words go, self-corrections keep what was meant,
  spoken instructions ("new paragraph") are followed; the speaker's words,
  tone and language stay. **Undo (as spoken)** puts back the words as said
  (until the email is changed, its words or its look); **Keep as said** stops
  waiting (as long as the AI email help waits). Names (the person it is to,
  the candidates in it, the sender's, however the speech reader writes them),
  email addresses, phone numbers, links, fields, **every number** and
  **amounts said in words** ("six hundred", "lapan ribu", "八千五", a rough
  "十几万") reach the AI only as placeholders and are put back; nothing goes before the sender's
  name is known. Without the AI (off, the role may not use it, its limit
  reached or it failing) the words stay as said. Counted in Settings › AI
  usage with the AI email help (`assistant:use`).
- **Speak a note, or record a call into one, on any record** (1.68.0): *Add a
  note* on a candidate, contact, company or job has the 🎤 in its box. The
  words go in where the cursor was, then the company's AI writes them as short
  notes, one point a line ("- "), keeping every fact, name, date and
  commitment and leaving out filler and small talk (*Tidying what you said…*;
  **Undo (as spoken)** puts back the words as said; **Keep as said** stops
  waiting; more said meanwhile stays as said, and the first words still become
  notes; the Kind stays as it is until the AI answers; a long call is waited
  for up to 6 minutes). Kind *Call* also offers **● Record call** (both sides, as on the
  screening call, the (i) says how to share the call's sound): the call is
  written in a few seconds behind you, then, on **End**, written as notes the
  same way (a call that heard nothing, or fills the note, says so). The
  recruiter's own open questions and things to do are kept as notes; on a
  call, every specific the other person gave is kept and a short answer is
  noted with what it answers (1.215.1), never the question alone. Every number and amount said in words is hidden from the AI (the
  call notes' sort, kind *note*); without the AI the words stay as said. A
  call note may hold up to 100,000 characters (a whole call the AI could not
  shorten); other notes 30,000. Counted in Settings › AI usage as *Call notes
  sorted* (`dictations:create`).
- **Record the call, both sides** (1.66.0, in the same call box): for a call on
  this computer (WhatsApp, Teams, Zoom, Google Meet). **● Record call** asks
  what to share, every time (the ⓘ beside it says so): a call in a browser tab, that tab
  with *Also share tab audio* (Chrome's window opens on the tabs, never
  HyPlug's own; *Share this tab instead* switches tabs while sharing); a desktop app on Windows, the *Entire screen*
  with *Share system audio*. Only the sound is recorded (the picture is kept
  at one frame a second until End: Chrome silences a tab's sound once its
  picture is stopped). Shared without its sound, it says so at once, by what was shared
  (*The tab was shared without its sound: choose Record call again, then tick
  "Also share tab audio".*; a window, which cannot share its sound; a screen
  without *Share system audio*), and records nothing rather than only your side.
  The call's sound and the microphone are mixed (never played back)
  and sent in short pieces (see *Words while you speak*); each is written
  into the box in the call's order (a piece read early waits for the one
  before). The call's words go **into this box only** (1.105.0; from 1.71.0 to
  1.104.0 they were sorted into the other boxes as the call went on, which
  moved text under the cursor of someone typing there), so the other boxes
  are free to type in while the call goes on. **End** in the red *Recording*
  bar (or the browser's *Stop sharing*) writes in the last piece and says
  "N-min call is in the call notes". **● Record call is offered again after
  End** (and the companion's shortcut records there again): more of the same
  call, or the call again after it dropped; its words go after what is already
  in the call notes (recorded, spoken or typed: nothing is overwritten), and the
  full call kept holds every recording, in order, its minutes added up (up to
  95,000 characters in all; then it says to save and record the rest in a new
  call). Recordings not sorted yet are sorted together; **Save**
  pressed during a recording, the first or a later one, ends it and saves the
  call, all its recordings in the one note, with nothing else to press
  (1.261.12). Its words changed in the call notes while it was recorded, or
  the full call not kept: they are sorted into the boxes first, then the call
  saves by itself (not when the AI could not sort them all: then you check the
  boxes and press Save). **Sort into the boxes**, pressed when
  ready, then takes the call out of the box and sorts it into **full notes per section**
  (1.215.1: every specific said, one point a line, a short answer kept with
  what it answers, all the notes within about 8,000 characters so the call
  saves; no greetings or small talk); amounts said in
  words ("eight thousand two hundred", "eight to nine k", "lapan ribu",
  "八千五", "十几万") are hidden from the AI like figures. The call is kept, folded
  above Save, as **Full call · N min**: saved with the call as its own
  **sensitive note** (kind *transcript*, up to 100,000 characters) unless
  *Keep the full call* is unticked; only roles that see both
  sensitive notes and salaries can keep or open one (the database enforces
  it); it is sent to the AI again only to be summarised, without its salary
  (below). After *End*, Save waits until the call has
  been sorted (or the call notes emptied: a kept full call keeps it, otherwise the call is left out); the red bar says what it waits on and for how long
  (*Reading the call… 0:12*, then *Sorting into the boxes… 0:05*). It also says how much is left (1.261.0):
  while recording once a minute or more waits (*About 2 minutes of the call
  still to be read*), and after End (*About 3 minutes of the call left to
  read*), with, after ten seconds, that other pages of HyPlug may be opened
  meanwhile and that Save, pressed now, saves once the call is read. Going to
  another page of HyPlug (another mini tab) while a call is recorded, read
  or sorted, or before a recorded call is saved, keeps its page behind
  (1.70.0): the call goes on, the record's tab is marked red, and turns
  green once it is done (*Finished: open it to check and save*); the tab
  goes back to the page as you left it. Closing that tab asks first, and so
  does closing the browser tab during a call. The same holds for words being
  read or tidied (the 🎤 anywhere on a record's page). If the last minutes are slow to come in
  (the speech reader busy or down), **Stop waiting** appears after 30
  seconds and sorts what is in. Through an update of HyPlug (1.253.0) a call
  goes on: each part's recording stays in the browser until its words are in,
  is sent again for about three minutes while the server restarts, and once
  more at End if it still was not read (a part the server kept, not read in
  time, is read again from its copy); *could not be written* counts a part
  only after that, or when the server says it can never be read. What comes
  after goes on too: a sort, or a note or email said aloud, waits for HyPlug
  (up to a minute to start) and finishes by itself. The AI
  worker is restarted by an update only when its own code changed: then it is
  stopped on its own first, while HyPlug goes on serving, finishes the parts
  it is reading (a CV being formatted is left and taken up again), and
  remembers its speech check, so it reads again at once. English parts are
  read on through an update (1.290.0): their reader's new version starts
  beside the old one, which stops once the new one reads. Only a call's parts
  are kept on the server to read again, and for an hour at most: the
  worker's hourly upkeep deletes them, also where nobody dictates since. Merging a duplicate candidate moves its
  kept calls too, whoever merges. No sound shared (a Mac desktop app's cannot be; Firefox never
  shares it): it says to open the call in the browser, in Chrome or Edge. At
  most an hour (or 95,000 characters). Phones cannot share another app's
  sound: the panel is not shown there.
- **A summary under every full call** (1.203.0): a full call kept (the whole
  call as recorded, folded as *The whole call, as recorded*) gets a
  **Summary** under it, shown without opening the call: points, one
  line each with the specifics kept (1.215.1), under fixed headings (Situation, What they want, Notice /
  availability, Concerns, Next steps; a heading the call says nothing about
  is left out), never paragraphs. The company's AI writes it in the
  background as the call is saved (*The AI is writing the summary…*), from
  the call with its salary, money, amounts, emails, links and phone numbers
  taken out sentence by sentence (and the answers said just before or after
  pay talk); it is told to summarise only what was said
  and never to write about pay. Its points are shown as plain text. A call
  saved before summaries has **Summarize**, one that failed says why with
  **Try again**; with no AI provider set up it says so (*Set one up*, for
  those who may), and the call is saved all the same. It is as sensitive as
  the call: only roles that read sensitive notes and salaries see it (the
  database enforces it), and the audit log says it was asked for and
  written, never its words. It counts as call notes in the AI usage.
- **Import CV and Create job in LinkedIn messages** (1.177.0, companion
  1.19.0), as on WhatsApp Web: under each CV or job description sent in a
  LinkedIn conversation (the messaging page, and the chat boxes at the foot of
  any LinkedIn page), **Import CV** and **Create job**. The companion fetches
  the file from LinkedIn with the recruiter's own LinkedIn sign-in (only from
  LinkedIn's own sites), and the HyPlug tab used last imports it (source
  LinkedIn; the CV reader finds the person, and joins a candidate already in
  HyPlug) or opens Add job filled in from it; the button turns green with the
  candidate and a link to them, or red with why (click again to retry).
  Nothing is read before a click, nor sent anywhere but the connected HyPlug;
  no new permission is asked for.
- **Import CV and Create job from WhatsApp Web** (1.117.0, companion 1.11.0;
  turned on once in the companion's popup, *Use in WhatsApp Web*, where Chrome
  asks for web.whatsapp.com): under each file and picture in a chat, **Import
  CV** and **Create job**, one click each, as on an Outlook attachment. The
  file goes to the HyPlug tab used last: a CV is imported as Outlook's Import
  CV does (the CV reader finds the name, number and email, and a candidate
  already in HyPlug gets the CV instead of a second profile; source WhatsApp
  when the company's list has it; the chat's name and number go with it, and
  the number fills an empty phone when the name agrees with the CV's, 1.192.0), shown on the bell, and the button turns
  amber with a spinner, saying each step (*Getting the file from WhatsApp…*,
  *Uploading to HyPlug…*; a second click meanwhile does nothing), then green
  with the candidate (*Uploaded · Siti Aminah ↗*, a link) or red with why; a
  JD opens Add job filled in from it. An alert in WhatsApp's corner gives the
  link. The buttons sit under the file's bubble, on its side of the chat
  (companion 1.13.0). A document is taken through WhatsApp's own download,
  stopped before it reaches the Downloads folder; when WhatsApp opens a PDF in
  its viewer instead (it does from 2026), the companion presses the viewer's
  download and closes it, so one click is still enough. A picture is read from
  the page. Nothing is read before a click, only the
  clicked file and the chat's name (and number, when WhatsApp shows one), and
  no message is sent. The popup's *Copy a page report* gives the open chat's
  shape (no names, numbers or messages) for fixing the buttons when WhatsApp
  changes its page. The WhatsApp app takes no add-ons: there, drag the file
  onto HyPlug: a CV anywhere on Candidates, a JD anywhere on Jobs (1.120.0,
  which opens Add job filled in from it; with Add job open, it fills in that
  form as a JD dropped on its own box does, and what was typed stays).
  **A CV sent as several photos** (1.119.0, companion 1.12.0) is one CV:
  Import CV on an album (one message of several photos) takes them all, and
  separate photos are picked with **＋ Add to one CV**, then imported
  together from the bar that shows (*Import 3 pictures as one CV*, or Clear),
  in the chat's order. The photos become one PDF, a page each, read like a
  scanned CV. WhatsApp draws four photos of an album at most ("+2" on the
  last): a larger album is not imported with pages missing (companion
  1.13.3); its button says so before any click (*Can't import: only 4 of 6
  pictures shown*), and a click says to ask for the CV as a document. A
  picked photo stays picked when WhatsApp draws its message again; one no
  longer in the open chat stops the import, and the alert says how many.
- **A WhatsApp call recorded with a shortcut** (1.81.0, LinkedIn companion 1.9.0):
  with a candidate's notes or call open in HyPlug, **Ctrl+Shift+8** pressed on
  the call's tab (WhatsApp Web, or any call in a tab) starts recording at once,
  with no share window: the companion hands HyPlug that tab's sound (Chrome
  lets it hear only the tab the shortcut was pressed on), which is played back
  to the recruiter (a tab heard this way goes quiet otherwise) and mixed with
  the microphone, as **● Record call** does. **Ctrl+Shift+9**, pressed anywhere,
  even with the WhatsApp app in front, brings HyPlug's tab forward with Chrome's
  share window for the screen and its sound (Chrome always asks: pick the
  screen, tick *Share system audio*, Share). **The same key again ends the
  call** (as **End** does); the companion's icon says **REC** while it records,
  and **!** with the reason when it cannot (no call open in HyPlug, HyPlug's tab
  never clicked so Chrome keeps its sound off, the microphone not yet allowed).
  The call goes to the call screen in front that offers Record call, the one
  opened last (a note is set to kind *Call*), never one in a section tab or
  page left behind (1.82.1); the ⓘ beside **● Record call**
  shows the keys as set in this browser (`chrome://extensions/shortcuts`).
  Pressed again while the call is still starting (the microphone being asked
  for), it ends as soon as it starts, recording nothing (1.82.1).
- **Call sound: a desktop app's call in one click** (1.166.0): for a call in
  the WhatsApp, Teams or Zoom app, **Call sound** beside **● Record call** picks,
  once on this computer, the recording device that carries the computer's own
  sound (Windows' *Stereo Mix*, or *CABLE Output* of the free VB-Audio Cable;
  *BlackHole 2ch* on a Mac, with a Multi-Output Device so the call is still
  heard); its panel shows how to turn one on, for Windows and for a Mac. It is
  then offered beside Record call, **or with Stereo Mix** (the device's name):
  chosen there, that device and the microphone are recorded at once, with no
  share window (the browser asks only once, as for the microphone). **● Record
  call itself always opens the share window**: from 1.166.0 it used the device
  instead without a word, and a device that carried nothing (Stereo Mix with
  earphones in, VB-Cable not set as the call app's speaker) recorded only the
  recruiter. The device
  is found by its name if the browser gave it a new id; when it is not there
  (unplugged, turned off), the share window opens instead and HyPlug says why.
  Kept on this computer only (`hyplug.call.sound`).
  The **🎤 in the call box** writes down only you (from 1.170.1 it recorded the
  call with the device when one was chosen, unasked); the box says to use
  Record call for you and the other person. With **earphones**, Stereo Mix hears nothing (it carries only
  the computer's own speakers): the steps lead with VB-Audio Cable, the call
  app's Speakers set to CABLE Input and CABLE Output's *Listen to this device*
  set to **Default Playback Device**, one setup for earphones and speakers
  alike; on a Mac, a Multi-Output Device with the earphones and BlackHole.
  **Only your side?** (1.173.2): when the other side stays silent for 12
  seconds while you talk (a device that carries nothing, or a tab or screen
  whose call is silent), the call box says so at once, naming the device
  and what to change (or to End and choose Record call to share the call's
  tab), and clears once the other side is heard.
- **Words while you speak** (1.71.0): the 🎤 and **● Record call** send what
  is said to the company's own server in short pieces, ended at a pause once
  8 seconds long (at 15 seconds whatever is said; a recorded call's from 12 to
  20 seconds, 1.261.0: fewer cuts in the middle of a sentence), so the words come into the
  box about 10 to 20 seconds behind the speaker, not all at the end (in an
  email window, when you stop: the email is written from all of it); stopping
  leaves only the last piece to read. What the 🎤 heard is tidied once,
  whole, after it stops; in the call notes it is written in and waits for
  **Sort into the boxes**, like a recorded call (1.105.0). Each sort counts in
  Settings › AI usage. Whisper reads any piece in about the
  same time, so while pieces wait to be read (a busy server) they grow, up to
  28 seconds, and the reading keeps up; the red bar says how much of the call
  is still to be read once it is a minute (1.261.0). The
  next piece starts on the same sound before the last one ends: no word falls
  between them. A piece that is not back 90 seconds after a later one was
  read (1.75.1; 20 seconds until 1.261.0, which a second reading may take) is passed over: the words after it come in, and its own words
  are added when they come, so one stuck piece no longer holds back the rest
  of a call. A piece with nothing said in it (a pause) is simply empty, not
  *could not be written*; the 🎤 says *Nothing was heard* only when nothing at
  all was said. A moment's trouble (the server restarting, a dropped
  connection) is tried again, twice, before a piece counts as not written.
  Each piece says how long its words are waited for (the 🎤 three minutes, a
  recorded call a quarter of an hour; 1.76.1): one the speech model reaches
  later is passed over at once, not fetched or read, so a backlog nobody
  waits for any more (a slow server, an abandoned call) never holds up new
  words, and its pieces no longer pile up in Settings › System as *link
  expired*.
- **How it is read**: by speech models on the company's own server, never
  behind CV formatting: English by NVIDIA's Parakeet (TDT 0.6b v2, licensed
  CC BY 4.0), Malay and Chinese by two small models beside it, and what those
  three make hardly anything of by OpenAI's Whisper (MIT licensed). The
  recording never goes to an AI provider and is deleted as soon as it is read
  (a recorded call's part not read in time is kept to read again, an hour at
  most); the text is kept only for its speaker to fetch, an hour.
  **EN / BM / 中** beside the microphone (remembered in the browser) says what
  is mostly spoken; the other two languages said in between are kept as said,
  whichever it is.
  **English calls are read as they are spoken (1.261.0**; the owner: "reading
  audio calls, can take a while, i spoke to someone for about 20-30min, its
  been 14 min now, still processing"): Whisper needs most of the server's CPUs
  for about as long as someone speaks, so with two or more calls at once, or a
  busy server, it fell minutes behind. Parakeet reads English with a twelfth
  to a twentieth of that work, and with fewer mistakes on English as spoken in
  Asia (18 words in 100 wrong where Whisper had 23, on public recordings of
  Singaporean, Indian, Chinese, Indonesian, Vietnamese and Filipino speakers
  sent through a phone call's sound).
  **Malay and Chinese words said in an English call stay as said** (the owner:
  "calls are meant to be in english, but sometimes theres accent, and they
  throw in words like malay words from time to time"; "just keep the ori"):
  Parakeet knows only English and turns them into English words
  nobody said. So a small model trained on Malaysian speech (Scicom's Tiny
  Malaysian STT, Apache 2.0, 50 MB) reads each piece too, in half of
  Parakeet's time, and where it hears Malay that stretch is taken from it
  ("I tak pergi kerja then went back"); a stretch mostly Malay is taken from
  it whole. Where Chinese was heard, or language neither of them knew, a third
  model reads that piece as well (1.294.0: the small half of FunAudioLLM's
  Fun-ASR-Nano, Apache 2.0, 250 MB, which knows Mandarin with its accents and
  Cantonese), and Mandarin and Cantonese are taken from it. The small Malaysian
  model is weak with numbers, English and names: a number Parakeet heard is
  never lost or cut for its, nor a name, nor the English said while it wrote
  nothing. Towns of Malaysia and Singapore are taken from it too, unless
  Parakeet was clearly surer of what it heard, and a number Parakeet made of a
  part of the name goes with it. A rude word only one of the two heard is not
  written: the other's words stand there, or "…". A piece they made hardly
  anything of (music, a far voice) and, where a small model is missing or
  fails, one they are unsure of goes to Whisper on a line of its own and is
  read again; one Whisper has not begun within a minute keeps the words there
  are. Numbers in words become figures ("twenty six thousand" as 26,000,
  "three thousand five" as 3,500, as it is said here, 一万两千五百块 as
  12,500块; what may be two numbers stays in words), a "$" nobody said goes,
  and a ringgit misheard ("ringgi", "RN 8,500") is put right. All three are
  checked with a known clip as the reader starts; a check a busy server did
  not finish is made again later. Where Parakeet reads it wrong, breaks three
  times in a row, or is turned off (`HP_AI_DICTATION_PARAKEET=off`), Whisper
  reads everything as before.
  **Calls mostly in Malay or Chinese come back within seconds too (1.294.0**;
  the owner: "You can start step 4"): until then Whisper alone read a call set
  to **BM** or **中**, with most of the server for about half as long as
  someone spoke, so with three such calls at once the last words came minutes
  after End. Now the three models above read every call, whatever it is set to,
  by one rule for whose words stand (in one set to 中 the Chinese reader reads
  every piece). On public recordings of Malaysians and Singaporeans, words
  wrong in 100: calls set to BM 20 (Whisper 29), to 中 10 (Whisper 9); against
  the version before, in a call set to English, Malay as spoken every day 4
  (12 before), Mandarin read aloud 4 (15), in talk 12 (16), Cantonese 12 to 13
  (about 90: it was noise to both), a sentence that changes between English and
  Mandarin 39 (44) or Cantonese 44 (73); English itself as before. Amounts said
  in Mandarin: 35 of 40 right (28), in Cantonese 19 of 30 (none), in Malay 45
  of 47 (43).
  **Names come out as HyPlug spells them (1.292.0**; the owner: "start step 5,
  but sometimes i do throw in malay words as well"): a speech reader writes a
  name it never saw as words that sound like it, "new rule ain" for Nurul Ain.
  The page a call is recorded on knows who may be spoken of, and sends their
  names with each piece (60 at most): the person the call is with, their
  employers and schools, the clients of the jobs they are on, or a client's
  people and the candidates on its latest jobs, and who calls. Where what was
  heard sounds like one of them, and the sound allows it, the name is written,
  among Malay words too; no Malay, Chinese or everyday word, amount or "not" is
  lost for one. On made-up lines with Malay or Mandarin said in between 29 of
  30 names came out right (21 before), in English alone 53 of 55 (41 before),
  in real sentences of Singaporean speakers 150 of 197 (67 before); of names
  not said that sound like those that were, 2 in 146 were written. A name the
  page does not know is written as it was heard. The names go with the piece
  for that one reading and are kept nowhere. The mic of a note on a record
  sends them too; Bola's and the search's do not.
  **Many calls at the same moment (1.290.0)**: on a server calls are read by a
  program of its own, in a container of its own (`speech`), three recordings
  at the same time for every four processors (six on 8), before everything
  else the server does. Until then one was read at a time beside the CVs, and
  about 15 calls at once fell minutes behind. A recording that crashes or
  hangs its reader holds up no other: it is read again (at once after a crash,
  within some ten seconds after a hang), and one that does so twice is left to
  Whisper. Should the whole program be away, Whisper reads what has waited 45
  seconds.
  While few read at once, the processors left free help the one that reads
  (1.294.0): a piece of an English call comes back about a quarter sooner. With
  twenty calls at once the words of an English one usually came 1.2 seconds
  after they were sent (1.6 before, on half of the owner's processors).
  **Calls never get slower again (1.294.0**; the owner: "do ensure with every
  change you make. The call read becomes faster and does not regress to become
  slow again"): on every change the real readers read the same recording turn
  about with the version before it, one call and nine at once, set to each
  language; one that is slower, or leaves to Whisper what the fast readers
  read, does not go out (AGENTS.md, rule 15). An update whose reader reads
  wrong or comes without the fast models on that server is stopped before
  anything restarts.
  **How fast speech is read** is in Settings › System (*Speech reading*, the
  agency that runs the server): how many pieces the last hour had, how long
  after their words came, by which reader. *Falling behind* (a piece waiting
  over 90 seconds; in the last hour words usually later than 15 seconds, of
  five pieces and more, a minute until 1.294.0; or the slowest of ten and more
  later than a minute) is also in the server's alert email. Counts and times
  only, never who spoke or what was said.
  The reader is loaded as the AI worker starts (1.76.1; with Parakeet in use,
  Whisper only when first needed); on a server it stays loaded for a day unused (`HP_AI_DICTATION_IDLE_MINUTES`
  1440 in docker-compose.prod.yml), on a laptop 10 minutes.
  **Checked on the server's processor first (1.76.1)**: on an 8-CPU AMD server
  the speech code's own choice of arithmetic gave wrong numbers, so the model
  wrote "!!!!" for every word, in 8-bit and full precision, and kept writing to
  its length limit: minutes a piece, nothing written. Before the model is first
  loaded, a known 11-second clip (`dictation/check.webm`) is read twice in a
  fresh process with each setting in turn, 8-bit then full precision; the
  first that reads it right both times, at no more than twice the clip's
  length, is kept. On an Intel processor Intel MKL is tried first; on any
  other, oneDNN (which does the 8-bit maths without MKL, and on the AMD
  server used AVX-512 with VNNI: "!!!!") capped at AVX2 first, then at
  AVX-512 without VNNI, then MKL (which read right there in full precision
  only, at a quarter of the speed of speech), and the rest (1.76.2). A
  setting is dropped at its first wrong reading. If none does, the 🎤 says at once that dictation
  cannot read on this server's processor. A check that could not run decides
  nothing (the model reads as before). The AI worker's log says what was
  chosen (*speech model checked*, *speech model settings chosen*).
  **whisper.cpp, at full speed on AMD processors (1.79.0)**: the same
  Whisper model (turbo, its weights in 5 bits) is also read by whisper.cpp,
  which does its maths with its own processor code and OpenBLAS instead of
  Intel MKL and oneDNN. MKL runs its slow code on other makers' processors
  (on the owner's 8-CPU AMD server it read at a quarter of the speed of
  speech in full precision, and every faster setting wrote "!!!!"). It is
  built into the AI worker's image (`deploy/whisper-cpp.sh`, a pinned
  release for any x86-64 processor) and is two more settings for the check:
  its processor code of every kind (the best this processor has), and none
  wider than AVX2. On an Intel processor they come after Intel MKL; on any
  other, first; when one reads the clip right and fast enough, the other is
  read too and the faster kept. Each recording is read by whisper-cli in a
  process of its own (nothing held in memory between readings): two at once
  from 7 CPUs on, sharing them (3 CPUs each on 8; 1.261.0, until then one at a
  time with every CPU: two people's pieces are done sooner side by side, as
  whisper.cpp gains little past 3), one at a time with fewer; its speech
  finder takes one CPU, not 4 (`deploy/whisper-cpp.sh`). The recording reaches it in
  memory, never on disk, and it is given none of the worker's settings (keys,
  passwords). Silences are skipped by Silero's speech finder (nothing made up
  in them) with faster-whisper's margins (speech split only at a 2-second
  pause, 0.4 seconds kept either side, so no word's edge is cut), and noises
  are not written, as faster-whisper does. Its lease is renewed every 15
  seconds while it reads (1.79.1). Should its answers go wrong, or it stop, while the
  known clip no longer reads right either, the check is made again without
  it. Measured on 4 Intel CPUs: an 11-second clip in about 10 seconds (Intel
  MKL in 8-bit: 4 seconds, kept there). `docker compose exec ai-worker
  /app/.venv/bin/python -m hiringplug_ai.dictation.cpp` reads the clip with
  each of its codes and says how fast.
  **Faster on a shared server (1.84.3)**: whisper.cpp hears a piece at its own
  length (from 10 seconds, 2 to spare, in whisper.cpp's blocks of 256 steps,
  5.12 seconds each, so its attention reads no empty steps: the same words as
  the full window) instead of padding it to Whisper's 30-second window (from
  about 24 seconds: the whole window), its maths library
  (OpenBLAS) lets go of the CPUs as soon as each sum is done, and it leaves one
  CPU it may use to the rest of the server (its threads wait for each other at every
  step, so one held up by another program held up all of them). Measured on 4
  CPUs: the 11-second clip in 6.6 s instead of 12.5 s (1.8 times slower with
  every CPU while another program was busy, unchanged with one left free); on
  the owner's 8 AMD CPUs it read at 1.46 seconds per second of speech before.
  **Several recordings are read at once (1.76.2)**: `HP_AI_DICTATION_READERS`
  (2 unless set, 1 to 8) dictation slots, each reading with all the CPUs (not
  with whisper.cpp, above), so
  one person alone is read as fast as with one reader and people speaking at
  once do not wait on each other (measured on 4 CPUs: 3.7 s a piece alone,
  4.2 s with two readers; busy, 4.3 s a piece with one and 3.7 s with two).
  They share one copy of the model. In full arithmetic (float32) recordings
  are read one at a time: two at once each took several times as long as one
  alone. A piece being read keeps its claim for as long as it is read (renewed
  every half minute), so it is never read twice; the dictation slots take
  pieces only once the speech check is done and the model loaded, and a piece
  whose turn comes after its sender stopped waiting is passed over. A
  setting whose check did not finish is tried again for longer, and dictation
  is turned off only when every setting read the clip wrong. whisper.cpp,
  once it reads the clip right, is kept however slow a busy server made it
  look (1.253.0), and the check's choice is remembered across restarts for
  the same model, whisper.cpp build and processor (HP_AI_STATE_DIR). The AI
  worker's other work (CVs, LibreOffice, CV Studio's renderer) runs at a lower
  priority than the speech reader. One unreadable
  answer switches to full arithmetic only when the known clip reads wrong too
  (music or noise can come back as marks).
  An unreadable answer all the same (a line of "!!!!") is read again in full
  precision (float32, about twice the memory), kept so until the worker
  restarts; if that is unreadable too, it says so instead of writing marks
  into the box (1.71.0). A long run of the same mark
  in an answer is cut to one. A reading the worker stops on (it restarted,
  or ran out of memory) is taken up again within two minutes, not ten
  (1.75.1). Each reading's time is in the AI worker's log (*recording read*,
  `speed`: over 1, the server reads slower than people speak).
  At most 10 minutes (10 MB) a recording. Chrome, Edge, Firefox and Safari
  record; a page served over plain http (other than localhost) cannot use the
  microphone.
- **When the microphone cannot be used** (1.66.1) the message says why, from
  the browser's answer: *no microphone was found* (a laptop's own may be
  switched off in Windows' Sound settings or by its mic key); *Windows* or
  *your Mac is blocking* it (the privacy setting to change); *another app* is
  using it; the browser's question was *closed unanswered* (press the mic
  again: it asks again); or it is *blocked for this site* (the icon left of the address,
  Microphone: Allow). A site may not ask again once blocked, so HyPlug watches
  for it being allowed and clears the message: the next 🎤 or Record call
  works without reloading. HyPlug asks for the computer's default microphone,
  so with nothing plugged in it uses the laptop's own. If the server's
  security settings turn the mic off for the site (a Permissions-Policy
  header, from HyPlug before 1.67.2 or a proxy in front), it says so instead:
  the browser's setting cannot change that.

✅ **Reference check** (candidate page: *Reference check*): the questions set
in **Settings > Reference check** (referee, how they worked together, role,
strengths, areas to improve, reason for leaving, would you rehire them; all
changeable), a box each; saved as a *Reference check* note on the candidate's
timeline, each answer after its question. One referee per note. Saved, it goes back to
the candidate's main profile, the call pinned on top of its Activity (1.103.1; to the
profile itself since 1.253.18, as after a screening call, above); a
reference check, a candidate's update call and a contact's calls all do. What is typed on a call page is kept through a reload of
the page in that browser tab, until it is saved, the tab is closed, or you
sign out (1.145.0); a recorded call's words not yet sorted are sorted first,
as before the reload.

✅ **A reference check from a file** (1.158.0): the reference check page
starts with a choice, **Write it up** (as above) or **Upload a file instead**:
the reference form, letter or email the referee sent (a PDF, Word file, text
file, or a photo or scan; the same types and size limit as a CV upload), with
the referee's name and role and a short note, all optional. Saving does both
as one action: the file is kept on the candidate's **CV & files** under
**References**, and a *Reference check* note is written by you, now, showing
the file (**Open in CV and files**, **Download**, for those who may read
documents; anyone else sees its name alone, 1.158.1). It counts once as a call on
the dashboard, the Performance report and the lists behind them, as a typed
reference check does. If anything fails, nothing is kept (no note, no file).
The two ways stay open beside each other: one saved goes to the profile, and
what the other still holds is kept on the page, not saved yet (1.253.18).
The note and its file are always sensitive: only roles that read sensitive
notes (owner, admin, recruiter by default) see the choice, the note or the
file; for anyone else the database itself hides the file, on CV & files too.
A reference file is never a CV: its text is read only to show it, never for
the candidate's details; it takes no CV's slot (four of their own, three
formatted), and is never offered where a CV is chosen or read (the CV shown
first, CV beside, call pages, CV Studio and formatting, Lead finder, emails
and client shortlists, matching, search by meaning, and the boolean search of
CVs' words). Deleting the reference check deletes its file too (asked first,
saying so); deleting the file on CV & files (⋯ › **Delete this reference
file**) or moving it to the Bin keeps the reference check, which then says
"File removed from CV and files". Deleting the reference check while its file
is in the Bin takes the file out of the Bin too: it never comes back without
its check. The Bin names it only "Reference file" (not its file's name, often
the referee's), since roles that manage the Bin may not read sensitive notes.
The record's Activity and the audit log hold ids only, never the note's words
or the file's name. Merging two candidates moves the duplicate's reference
files too. A copy of the candidate's data (privacy) includes a reference
file's text for whoever may see it; for anyone else it lists how many it
leaves out, as for sensitive notes. A note too long with the referee's name
and role (10,000 characters in all) is refused before the file is kept, and
the file is checked and read before anything is saved, not inside it.
Known limit: the call it counts is a sensitive note, so a custom role that
sees team reports but not sensitive notes sees one call fewer for it on team
dashboards (as for any sensitive call note); the default roles are not
affected (team reports are owner and admin, who read sensitive notes).

✅ **A candidate's update call** (1.102.0; candidate page: *Update call*,
the phone icon beside *Reference check*): for keeping in touch with a
candidate, written up in the sections set in **Settings › Dropdowns &
categories › Candidate update call** (interest and motivation, interviews
and offers elsewhere, feedback, next steps; all changeable,
`candidate_update_call`). The **notice period** and the **salary** have their
own fields, the screening call's own (1.257.0), filled in with what the
profile has. Only what is changed on the call goes on the profile: the notice
period, the current salary, the expected salary and the salary notes each on
their own. A part left as it was, or emptied, counts as nothing said, so the
profile keeps what it has (on a screening call emptying a part clears it).
Who may see and change them is as on a screening call (`candidates:update`;
the salary also `candidates.compensation:update` and `:read`); someone who may
write notes but not change candidates still writes an update call as a note
alone. The salary follows the latest call by its date, whichever of the two it
was: one dated before a call that set the salary is kept with its own figures,
and the profile's stay. Beside a part emptied, a line says what the profile
keeps ("Left empty: the profile keeps 2 months."). Typing the expected salary
works out that figure alone: the current one is left as it was (an expectation
that goes by the current salary, "10% more", follows a change of it, and goes
by the figure shown, not by its wording). Saved,
the profile says what was updated ("The profile's notice period and salary are
updated."), and Activity says it without the values. For roles that see
salaries, the salary given on a screening or update call is read in its note's
*Salary details* tab in Activity (a call with nothing written is a row of its
own there; the *Screening calls and salary updates* box on top of Activity was
taken away at the owner's ask, 24 Dec 2026), and the call notes beside a CV
show it under the call; the *Last screening call* beside the
form says when a later update call has changed the salary. A candidate changed
meanwhile, and a draft brought back after a reload, are taken as on the
screening call; the form also follows their newer notice period and salary
until Save is pressed, and an expectation typed as a percentage of a current
salary they changed is worked out again from theirs as it is saved (1.307.1).
With nothing written, the note names what was updated
("Updated on the call: notice period, salary."), never a figure; nor is one in
the audit log or sent to the AI. The section *Availability and notice* went
with it: a company that saved its own list keeps it hidden there, unless it
gave it another name. Notes written with it read and open for editing as
before, and words typed in it before the update (a draft in the browser) are
in *Other notes*. The API is the screening call's (`POST
/v1/candidates/{id}/screening-calls` with `kind` `update_call`; `GET` lists
these calls too with `includeUpdateCalls`). Spoken or recorded (both sides)
and sorted into the sections by the AI, numbers hidden from it, as on a
reference check; a recorded call may be kept whole as a sensitive note.
Saved as an *Update call* note (`update_call`, as a contact's) on the
candidate's timeline, among the calls, pinned as their latest call and
counted once with the calls in the activity report, as an update call. The contact's list is now
named *Contact update call* in Settings, to tell the two apart. What is typed
is kept through a reload of the page in that browser tab, until it is saved,
the tab is closed, or you sign out (1.145.0).

✅ **A job's description beside a call** (1.255.0; candidate page: *Screening
call*, *Update call*, *Internal interview*): the CV on the left is the first of
two tabs, and *Job description* the second, for roles that see jobs
(`jobs:read`), to read what the client asks for while talking. The jobs the
candidate is on are offered first, the latest open one chosen by itself, then
those on hold and earlier ones (`pipeline:read`); any other job is searched for
by title, place or company, open ones first, closed ones after; the results lie
over the description, scroll by themselves, and say so when more jobs match
than they show. The job chosen is kept for that candidate in that browser tab,
after a reload too, as what is typed on a call is. It shows what the job's own page shows: its description file (the
newest, or another picked), else the text on the job, else its ad's text (the
published one first), else a line saying there is none; never its budget or
fee. *Open job* opens the job in a new browser tab, so the call is never left.
Both tabs stay loaded once opened: switching keeps the page and place in the CV
and in the description, the notes and a recording; so does a read in the
background that fails, or a newer file that comes meanwhile (it is then in the
choice of files). A picture is shown at full width, to scroll in. The tabs stay
in view, on the line of the CV's own buttons, while the notes scroll, and the CV
or description fills the window below them. In a narrow window (900 px or
less) the notes are under the CV again, not squeezed beside it.

✅ **An internal interview and a client meeting** (1.145.0): the candidate's
page has *Internal interview* (beside *Update call*) for the agency's own
interview of a candidate, beside their CV, written up in the sections set in
**Settings › Dropdowns & categories › Candidate internal interview**
(background, motivation, skills, fit, concerns, next steps; never salary,
`candidate_internal_interview`). A contact's page has *Client meeting* (beside
*Update call*), in the sections of **Contact client meeting** (who attended,
agenda, roles discussed, feedback on candidates, fees and terms, next steps;
`contact_client_meeting`). Each is spoken, recorded or typed as a call is,
saved as its own note kind (`internal_interview`, `client_meeting`) on the
timeline among the calls, and counted apart in the activity report and the
Performance report, each with its own weekly and monthly target in Settings ›
Targets & forecast. What is typed on either is kept through a reload of the
page in that browser tab, as on every call page.

✅ **A job brief from a call with the client** (1.308.0; the owner: "allow me to
add a job brief tag since some client meeting might be a job brief also, same
goes for business development call and update call", "add a mini job brief tab",
"the possible candidates and AI scoring ought to take the job brief into
consideration"):

- **The tag.** A *Business development call*, *Update call* or *Client meeting*
  with a contact has a **Job brief** button on its page, and on the saved call in
  *Activity* (for those who may change that note). The tag is part of the note
  (`jobBrief`, no other kind has it): adding or removing it is in the contact's
  Activity, but does not mark the call's words as edited. Taking it off asks
  first, as it also takes the call off the jobs that use it; so does deleting
  the call. Tagged again, it is there to be chosen, nothing more.
- **The job's Job brief tab** lists every call tagged so with the contacts of the
  job's company, newest first (those in the Bin left out). A press anywhere on a
  call has the job use it, another takes it off: at most ten, shown in full, and
  at the top when the tab opens. A used call stays when its contact moves to
  another company, and through merges. Someone who may not change the job sees
  the used ones alone; a call marked sensitive shows only to those who may read
  it, and the tab only to roles that may read notes and contacts.
  `GET /v1/jobs/{id}/briefs`, `PUT` and `DELETE …/briefs/{noteId}`
  (`JOB_BRIEF_NOT_USABLE` when the call lost its tag, is of another company, or
  is the eleventh).
- **Matching reads it beside the description and the ad** (`matching/brief.go`):
  the AI for the fit scores, the AI check and the automatic checks, under a
  heading of its own; the meaning search, each thing the client asks for as a
  line of its own, before the description's; and the keyword search. A brief alone is
  enough to match with. A call's notes hold more than that, so plain rules
  sort them by their headings (`brief_lines.go`): who attended, the agenda,
  fees, terms, budget, interviews, decision makers and next steps are read by
  nobody; timing, challenges, the team and feedback by the AI alone; and what was
  said of another role beside this one (on its line, or on those below its name)
  is not looked for. What is a role's name is told by the words the candidate
  search knows titles by (`title_forms.go`).
- **What matching never reads**: a sensitive call; contact details, links, pay,
  fees, amounts and percentages; and the names of the contact, of colleagues and
  of anyone HyPlug knows by the whole name written there. (A contact saved as
  "HR Manager" or "Finance Dept", for want of a name, keeps those words: they
  may be the role itself.)
- **When it changes** the job's scores say outdated, and whoever the AI read for
  the job before is marked (*Read before the job brief changed*): they keep their
  place in the list until read again. A pressed AI check reads those who fitted,
  fully or partly, first, the best first, also when nothing of the job finds them
  any more; then the closest not read with this brief. The automatic check reads
  the job's top people again. A job without a brief reads as before.
- **Bola** tells what the client asked for when asked about a job (its `job`
  look-up, by the rules of every other: what the asker may read, people as
  labels), and which of a contact's calls are tagged.

✅ **Who joined a client meeting or internal interview** (1.155.0; the owner:
"for client meeting and internal interview, can i have a drop down to choose
other recruiter/user who joined, so the kpi will reflect on their dashboard
instead of dual keying in", "cause sometimes it could be 3 or even up to 5"):
both pages have **Colleagues who joined** (your team, not the client's people,
who go under *Who attended*), a searchable list of the company's active
users who may read the note (those who see the candidate; with *Sensitive*
ticked, only those who may read sensitive notes). Each picked one is a chip;
usually one to five, at most ten (the server checks it too). You are not
offered: as its writer you are credited already. Who was picked is kept
through a reload of the page with the rest of it. Saved, the note says
"With Ben Lee, Chong Wei Ming" under its date, and its writer (or an owner or
admin) can **Change colleagues who joined** there; the record's Activity says
how many were added or taken off, or that only the order changed (the audit
log keeps their ids, never the note's words). Someone listed who has since
left, or lost access to the record, stays listed and credited when the others
are changed; only those added are checked. Everyone who joined is **credited exactly as the writer is**: the
meeting counts on their dashboard against their targets, in the Performance
report and in the lists behind the numbers (each with "with" the others).
Added up, it counts **once**: the whole team, several people together, and
the Performance report's totals count a meeting several joined one time, and
someone who wrote it and was listed too counts once. Only client meetings and
internal interviews have people who joined (`attendees` on the note,
`PUT /v1/notes/{id}/attendees` to change them; kept in `note_attendee`).

✅ **Each is told, too** (1.296.0; the owner: "if i tag anyone on client
meeting, the person should receive a notification too", "or even internal
interview"): whoever is listed gets a bell item for seven days, "Aida tagged
you on a client meeting with Wei Ling" (or "on an internal interview with
Siti"), with the note's first words, which opens that meeting in *Notes &
activity*; the morning email names it without its words. It names whoever
listed them: the writer, or an owner or admin adding them later. They are told
once, when they are listed, not again when the note or who joined changes;
taken off, the item goes. Tagged with @ in the same note too (then or later),
they get the tag's item alone. Nobody is told of listing themselves, nor of a meeting saved
before 1.296.0. It is not on the Dashboard's Today list: it asks nothing more
of them. Notes that tag them and these are turned off together (`mention`).

## Audit log and who was shown a salary 🟡 (1.45.0)

Built in 1.45.0: the API and the page, **Settings › Audit log** (owners and
admins), with two tabs, Changes and Salary views: filters across the top
(who, what, from, to; kept in the address), newest first, a row opens to
show what changed, and Download Excel of what the filters find. "To" left at
today asks with no end date (the API's days are the agency's). On a phone
each row is a small card (when and who, then what and the record), never
scrolled sideways.

- **The audit log** (`GET /v1/audit-log`, `auditlog:read`: owners and admins
  by default, any role can be given it in Roles and access): every change in
  the company, newest first, with who made it (a person; "Automatic" for what
  the app did on its own; an API key by its name, or "API key"), the action
  (`candidate.updated`), the record and its name (candidates, jobs, companies,
  contacts, people and job leads are named, and a candidate on a job as
  "Siti Aisyah · Accountant", opening the candidate; others by kind and id)
  and what changed
  (salaries only as "changed", never amounts). Filters: who, actions or
  kinds of action (`candidate`; several separated by commas, as "What"
  sends them: Settings is `settings`, `invoice_settings`, `tenant.renamed`...,
  Documents and CVs includes formatted CVs, `cv`), the kind of record, one
  record, and a range of days in the agency's time zone; cursor pages (the
  cursor holds where the page ended, so Load more follows on even after a
  merge took a line away). Entries about
  candidates (and their jobs) the user may not see are left out, as
  everywhere. A new company, contact or job records no fields (`{}`: webhooks
  copy an entry's changes, so a new record's details stay out of them).
  `POST /v1/audit-log/export` downloads what the
  filters find as Excel or CSV (at most 10,000 entries); the download is
  itself audited (`auditlog.exported`).
- **Who was shown a salary** (`GET /v1/salary-views`,
  `auditlog.salary_views:read`, sensitive: owners and admins by default). A
  salary counts as shown when it really reaches a person: a candidate's page
  with it, or the candidate a change sends back with it (a profile change,
  their history, a merge, a screening call that did not set the salary, an
  update call: `candidate`), their calls' salaries (`screening`), a
  candidate list or search that asked for salaries (`candidate_list`), an
  export of candidates or placements with them (`export`), a candidate list
  or search sorted by salary or filtered by the expected salary, salaries or
  not (`candidate_list`, with every candidate on the page: the order, or
  being found, tells about each one's salary), an email being written that
  came back with it: the composer's salary field values, asked for only once
  a salary field is in the message or subject (inserted, typed or from a
  template), a shortlist's salary details when they are put in, or a preview
  or draft that fills a salary field (`email_fields`), an email sent with it
  (`email_sent`), a sent email with it read again on a candidate's or
  contact's emails or in a copy of their data (`email_read`: once for the
  list, for the candidates whose salary it may show; for an email to a
  candidate, only theirs, even when they are on its list), the salary section of a copy of a candidate's
  data (`candidate`), a formatted CV with it made, opened, downloaded or
  attached to an email (`cv`), a list of offers that asked for their salaries
  (an application's offers, the offers waiting for approval: `offer`), a list
  of placements that asked for theirs (an application's placement, one being
  changed on the dashboard), or an invoice that prints the annual salary
  (its fee is a share of the salary) opened by a person, or sent by one when
  it or its email prints it (`placement`), a client link sent with a salary
  in a candidate's note or in the CV HyPlug made (`client_link`). One line per
  person, kind, candidate and day (the agency's day), with how often and the
  first and last time; a list, search or export is one line a day with the
  number of different candidates it showed. A salary is a current or
  expected salary: notes alone, or a formatted CV "with the salary" of a
  candidate who has none, are not counted. Never an amount. Filters: who,
  candidate (lists and exports that showed them too), kind, days; Excel or
  CSV download (audited). Lines about candidates the user may not see are
  left out; a list or export line shows (and is found by) only the
  candidates they see, and is left out when they see none of them. Merging
  a duplicate candidate moves its lines to the kept candidate (a line for
  the same person, kind and day is added to theirs). Nothing in either log is deleted automatically.
- **Counted too**: a salary Bola looked up for someone (1.301.0): as if they had
  opened the page it stands on (`candidate`, `candidate_list`, `offer`,
  `placement`, `email_read`).
- **Not counted**: what the app reads for its own work (automatic emails and
  invoices; the system), what a person just
  typed in (saving a salary, creating an offer or a placement, or a change
  that set its salary), what never carries the salary: lists that do not ask
  for it (offers to be answered soon, on the dashboard and pipeline, checking
  whether an offer is open, the placements dashboard), an offer or placement sent back
  after a change that did not set its salary (moving it on, approving it,
  choosing who is invoiced, sending the invoice), opening the email composer
  or choosing a shortlist's candidates, an invoice's status read while
  it is queued, and emails' status read while one is being sent
  (`GET /v1/emails?statusOnly=true`: no subjects or messages). The screens
  keep the salary they read first and never read anything that showed one
  again just because the window got focus (a candidate's page, their
  screening calls and emails, offers, a placement, a candidate list with
  salaries or sorted or found by salary); a search by meaning asked again
  while its words are read finds no one yet, so counts nothing. Known gaps: the
  placements dashboard's fee and fee percentage (the salary can be worked
  out from them) and the market map.
- **Lists ask for salaries.** `GET /v1/candidates` and
  `POST /v1/candidates/search` return salaries only with `includeSalary`
  (for roles that may see them); the candidate list asks only while it shows
  them (a salary column, or the CVs beside the list, which show each
  candidate's pay), once the person's columns are known, and does not fetch
  such a list again just because the window got focus. Sorting by salary or
  the expected salary filter work without them (and are counted), and a name
  search or a pick-a-candidate box gets none. Exports always have them.
  `GET /v1/offers` and `GET /v1/placements` do the same (`includeSalary`;
  without it an offer's salary and a placement's agreed salary are null, the
  fee stays); a change to an offer or placement sends it back without the
  salary unless the change set it. `POST /v1/email-previews` returns the
  salary fields' values only with `includeSalary`, naming the others in
  `withheldFields` (the subject and message are filled either way). In
  Outlook, a salary field (in the message or the subject) goes in once its
  value comes, and sending waits for it.
- **Formatted CVs made with the salary** open, download, turn into a PDF,
  show their text or go with an email only for roles that may see salaries;
  others see them listed but get "includes the candidate's salary". A copy
  of a candidate's data (an access request) leaves such a CV's text out for
  them and says so. A CV made "with the salary" for a candidate who has no
  current or expected salary has none in it, so it is kept as a CV without
  the salary (open to anyone who may see the CV, and not counted).

## Import

✅ **CVs and LinkedIn PDFs** (menu: Import; permission `intake:create`): pick
one file or many (PDF, .docx, .doc; on LinkedIn: *More → Save to PDF*) and
their **Source** (1.73.0: a compact row of logos, LinkedIn to start, each
named in a tooltip on hover; a company's own sources show their initials).
**Very many at once (1.254.15):** when reading 20 files or more with the AI
would take more than a quarter of what is left of the month's AI, the page
says about how much before anything starts and offers **Read by the free
rules** (that import then uses no paid AI, as JobAdder's does not) beside
**Read with the AI**; fewer files, or a small share, see no question.
**From a LinkedIn link (1.80.0):** paste a profile's link
(`linkedin.com/in/…`, however it is written) under the drop box and **Get
PDF**: the LinkedIn companion (1.8.0) opens the profile in a background tab in
the recruiter's own browser, with their LinkedIn sign-in, clicks LinkedIn's own
*More → Save to PDF* once, takes the PDF LinkedIn hands the browser (only from
LinkedIn, only a PDF, at most 10 MB; the download is stopped and taken off the
browser's Downloads list) and closes the tab. The PDF, named *LinkedIn - Their
Name.pdf*, joins the files to import and is imported as LinkedIn; CVs dropped
beside it keep the source chosen for them (each source its own import, 1.82.1).
Only that profile's PDF is taken, not one another LinkedIn tab saves meanwhile.
A download is kept out of Downloads only once it proves to be a PDF: a file of
the recruiter's own that it took meanwhile (from another LinkedIn tab, whose
address LinkedIn's file server hides) is given back to Downloads, and the wait
for the profile's PDF goes on (companion 1.13.3). A PDF downloaded that way
from another LinkedIn tab meanwhile cannot be told apart from the profile's,
so download nothing else from LinkedIn while Get PDF works.
It is read like any LinkedIn PDF. HyPlug's server never reads LinkedIn. Before that,
HyPlug looks for a candidate already holding that LinkedIn profile, however
its address is written, with anything after the person's part too ("/en",
"/details/…"; `GET /v1/candidates?linkedin=`, within what the
recruiter may see), and shows them instead, with **Import anyway** (a LinkedIn
PDF rarely has an email to join them by). At a sign-in or check page, on
another profile, or when LinkedIn shows no Save to PDF, it stops and says so,
and how to save the PDF by hand.
**By hand, when LinkedIn cannot give the PDF (1.254.4):** the message then
(also when LinkedIn is slow, or there is no companion and a link is pasted)
offers **Add them by hand** to those who may add candidates
(`candidates:create`; others are told who can allow it): a short form with the
link in it, the first and last name when the link's own words are plainly a
name (`dana-lim-4b7a2191` is Dana Lim), email, phone, current title and
company, location, the source (LinkedIn) and whatever Settings makes mandatory
(for a role that may not read Settings, what a save says is missing). As on
Edit profile, what is missing is said under its own box.
It saves as any candidate does (`POST /v1/candidates`): someone already in
HyPlug by email, LinkedIn profile, or phone and name is named with a link, the
form kept; then their page opens, where a CV can be dropped later (with files
waiting to import, a link to their page instead, so the files stay). The form
also opens from an address, `#/candidates?add=hand&linkedin=<link>`: only a
`linkedin.com/in/…` link is taken, shown as text and never opened. There is no
button for it elsewhere: candidates come from CVs.
Each file becomes a candidate named after
the file, owned by whoever imported it, and is read like any CV; when the
reading is done the candidate is filled in from it: name, email, phone,
location, nationality, country of residence, LinkedIn link, current title and
company (the latest job), industry, notice period, skills, work history and
education. **The latest employer and its industry:** with an AI provider (and
allowance left), the AI helps read the work history, telling the employer
from the job title, a client the candidate was placed at, a department, a
team or a career break, and names the latest employer's industry from the
company's own industry list; every employer and title must be text from the
CV. The industry is tagged from the employer's name by the rules first, and
from the AI's pick when they cannot tell. Without the AI the rules read the
work history, and no longer take a client ("Client: ..."), a team size
("Team: [4]"), a career break or an aside in brackets for the employer, or
"Promoted to" as part of the title; a name in capitals with no role word
("CONTOH GDC MALAYSIA | 2018 - 2021") is the employer. The same reading
fills the CV review on a candidate's page. A value the rules refuse (e.g. a phone in no known format) is left
out and the rest kept. **One candidate per person:** when the CV's email,
LinkedIn profile, or phone with a name that agrees belongs to a candidate
already, the file is added to that candidate and the new one merged into
them (their empty fields filled, nothing they have replaced); the same phone
with another name makes a new candidate put on the list of possible
duplicates (the one duplicate check, under Candidates). Only the CV says who
someone is (1.220.1): a CV imported from a WhatsApp chat or an Outlook email
never takes anything from who sent it (a job board sends every application
from one address, "Dana Lim <applications@jobadder.com>", and a recruiter
forwards CVs to themselves); and the same email or LinkedIn profile under a
clearly different name makes a new candidate instead of merging two people. On a candidate's page, when a CV's details (or an edit) give an
email another candidate has, the message names them and, for those who may
merge, offers **Merge into** them: this candidate's CVs, jobs and notes move
there, their empty fields are filled, this one is deleted and their page
opens. The page shows each import with its files' progress (reading, new
candidate, added to existing, could not be read: fill it in, failed: not a CV
file), refreshing while files are read, with a link to each candidate. Your
imports are yours: others do not see them, and a candidate you may not see is
not named.

✅ **Import** (top bar: More, Import): CVs and LinkedIn PDFs (as on the
dashboard), and candidates, companies or contacts from a CSV file
(in Excel: Save As, CSV). Columns are matched to fields by their names
(`Full Name`, `E-mail`, `Mobile Number`, `Designation`, ...) and can be
changed; the first rows are shown. Each row goes through the same API as the
forms, so every check applies: a candidate already in HyPlug (the same
email, LinkedIn profile (a `LinkedIn` column, 1.192.0), or phone and name) is joined, their empty fields
filled and nothing changed, and reported as "already there" with what was
added and a link; companies and contacts already there are reported with
a link, invalid values as "to fix" with the reason, and the rows to fix can be
downloaded as a CSV to correct and import again. Country names and
nationalities become codes, for every country and its usual other names
(`Malaysian` → `MY`, `Saudi` or `KSA` → `SA`, `UK` → `GB`); sources like `Job Street`
become `jobstreet`. Contacts find their company by name (ignoring case and
accents), or add it. Excel files (.xlsx) directly: later.

## Dashboard

✅ The home page: open jobs with candidates per stage, totals, and who has
waited more than 14 days in one stage. Since 1.191.0 its **Today** list
(below) stands in for Needs you today, Your tasks, Offers to approve, Lead
follow-ups and My upcoming interviews; Your activity, Import profiles, Get
HyPlug ready and the Open jobs table stay as they were. The number tiles
(open jobs, in progress, moved this week, placed in 30 days) went in 1.197.1,
at the owner's call.

✅ **Today list** (1.191.0; `today` module, `GET /v1/today`): one list of
what needs you today, best first, at most 30 rows with how many there are in
all and in each filter (**Candidates**, **Clients**, **Approvals**,
**Tasks**). Nothing is copied: each row is worked out from what the other
modules keep, through their public functions, and shows only what you may
see. Of that, it holds only your own agenda and work (1.196.4), the same for
an owner or admin as for a recruiter: what a teammate made, owns or follows
up is on their list, not yours, even when you may see it (row-level security
says what you may see, not whose work it is). The approvals asked of you are
yours. In order:

- an offer whose Answer by day is within 2 days, on a job you own, or that you
  made, asked approval for or sent as its approver (**Call**). It need not be
  marked as sent (1.261.7), and is off the list once the candidate is placed,
  rejected or withdrawn, or the job filled or closed;
- a client's answer on a shortlist link (approved or rejected, with their
  comment) until the candidate is moved or an interview is arranged
  (**Tell**);
- new applicants of the last 3 days from the careers page or a job board
  (**Screen**, or **Not a fit**, which closes the application);
- your interviews today (and the next 14 days, ranked last);
- offers waiting for your approval (no salary shown; every approver is
  asked, as no approver is named, except whoever asked for it);
- **nothing happened** rows, each with a plain chaser draft to change and
  send from the composer (nothing is sent by itself): a shortlist link the
  client opened 3 or more days ago and has not answered; a job whose
  candidates have been at Submitted 7 or more days (one row per job, naming
  no candidate); an interview that ended 2 or more days ago with no feedback
  while the candidate is still at Interview;
- feedback you owe, mentions of you in a note (who and where, never the
  note's words), your tasks and reminders (a task that starts with "call",
  "ring" or "phone", or a note's reminder that does, says **Call back**), emails waiting for your OK (one row
  per automation and job: those about a job you own, or a placement you are
  credited with, else of an automation you made, when you are the first of
  them who may approve emails; only when neither may, every approver's),
  follow-ups due of the leads you follow up (you marked the lead contacted
  or following up, or sent its last follow-up; with their own Done, Later and Stop, as on
  Leads › Today, which still lists everyone's).

Who has waited over 7 days on a job has no row (it had until 1.254.1): the
Open jobs table on the same page marks it with an amber ring at its stage.

Your notes, applicants, interviews, links and tasks were already yours: a
note tags you (written by someone else, or you tagging yourself as a
reminder), an applicant applied to your job, you interview on or arranged
the interview, you sent the link, the task or reminder is yours.

Each row says why it is there, has one main action, and **Done** in the same
place on every row (1.259.0; seven kinds had none before). Some also offer
**Later** (later today, tomorrow at 8am, the default, or next Monday at 8am;
the row comes back then), **Stop** (a chaser only) and **Not a fit** (a new
applicant: it closes the application). Marks are each person's own
(`today_mark`, row-level security on the user) and in the audit log by the
row's key only. The list also counts done today, how many today in all and
put off until tomorrow. No salary, fee or note text is ever in a row.

**Done** (1.259.0) takes the row off your own list and puts it in your
Archive. It never approves an offer or emails, closes an application,
records feedback or moves anyone: the line after pressing says so ("Off your
list. The offer to Dana Lim still waits for your approval.") with **Undo**,
and nothing is asked first. Two rows are finished by it: a task is ticked
off, and a lead's follow-up counts as sent (the lead's own Sent: the next one
is set). The same facts never bring a done row back; something new does:

| Row | It is back when |
|---|---|
| No feedback (a job's candidates at Submitted) | someone else reaches 7 days there |
| Interview, Your feedback, No feedback (an interview) | the interview is at another time |
| To approve (an offer) | its approval is asked for again (a changed offer is a draft first) |
| To approve (emails) | more emails of that automation and job come up for your OK |
| Client quiet | the client opens the link again and has been quiet for 3 days since |
| Client answered | the client answers again (another question, another answer) |
| You were mentioned | you are tagged in the note again |
| A task | it is opened again (Undo, its own page) |
| Follow up (a lead) | its next follow-up is due |
| Possible match | Bola finds someone else for the job |
| Worth a call | someone else is worth a call again for the job |
| Worth a pitch | never: you are told of an ad once |
| Offer ends | its Answer by day is changed |
| New applicant | never: one applies once |

What counts is what the list showed you: something that came up since you
opened the page still brings the row back. Rows marked done before 1.259.0
come back for what is newer than when they were marked (an offer about to
lapse stays off, an interview is back when it is moved).

A row leaves at once and the next one comes up in its place, so for a moment
after a press (a little over half a second) no row's buttons work: a double
click, or Enter held down, marks the one row. So too in Bola's Needs you now
and for Put back.

**Archive** (1.259.0; `#/today/archive`, beside the filters, `GET
/v1/today/archive`): what you finished in the last 30 days, by day (Today,
Yesterday, Fri 18 Dec) with how many, each with its tag, what it was, when, a
link to its record and **Put back** where that returns the row (what it was
about still stands). Only your own, whatever your role. In it are the rows
you marked done, applicants you marked Not a fit, the lead follow-ups you
sent (from here or on the lead) and your tasks ticked off anywhere, each
once; Later and Stop are not done things. **Done today** beside the list
shows today's the same way, and its count is what is listed. HyPlug keeps no
name or word of theirs, only ids and how many (`today_done`): the lines are
made from the records when shown, as you may see them then, so a renamed
record has its new name, a merged candidate opens the one kept, and one
deleted (or no longer yours to see) says "A candidate no longer in HyPlug".
A task's own words can name who it is about (an automation's "30-day
check-in: call Dana Lim", a reminder with its note's words), so once they are
gone or hidden it says "A task about a record no longer in HyPlug" instead.

After 30 days an item is deleted from the Archive (the worker's hourly
upkeep, for every company) and never shown when older. Only there: the row
does not come back to Today, and a task keeps its own record on the candidate
or job. Rows marked done in the 30 days before 1.259.0 are in it too.

On the dashboard it comes first (the number tiles above it went in
1.197.1), five rows high with the rest scrolling inside it: **Today** with its count, the
filters with theirs, each row's coloured tag, what and why, a dashed hint
when a draft is ready, its main button and the small ones, and beside it
**Done today** (done of all today, with a bar) and how many are put off
until tomorrow. **Call** shows the person's numbers and copies the first
(nothing dials); **Tell** and **Send chaser** open the usual email
composer (or WhatsApp, for Tell) with the draft in it, where consent and
do-not-contact apply: nothing is sent until you send it there, then the row
is done (Tell) or put off until tomorrow (a chaser). Done, Later and Stop
leave the row at once, with **Undo**. On a phone it is one column.

✅ **Search** for candidates, jobs, companies and contacts, with results
as you type: one box in the top bar for all four (1.123.0; the dashboard's
four boxes went in 1.129.0, `searchSources.ts`). Candidates follow Kano's /find rules: several searches at once,
split on commas (at most six, each in its own block); each is an **email**
(matched exactly), a **phone number** (the whole number in any format, with
or without +, 00 or the leading 0: without a country code it is read as a
local number of the agency's country, then Malaysia, Singapore, Indonesia,
India, Pakistan, Bangladesh, the UK, the US and the larger European
countries, then any country where it is valid; never only its last digits,
and a note says when numbers in more than one country match) or a **name**
(every word in the name, email, title or company, in any order; then names
alike, scored as Kano does and shown as "83% name match"). "**name -
company**" (a dash with a space before it) keeps those who work or worked
there, word for word ("Nintex" finds Nintex Malaysia Sdn Bhd, not
Nintexify), and says which. An incomplete email or phone number says so
instead of matching something. The candidates list and advanced search
match phone numbers whole too.

✅ **Recent moves**: a timeline of stage moves, newest first and grouped by
day (Today, Yesterday, then the date): the time, the candidate, from which
stage to which (or "added at Applied"), on which job, and **who moved them**
(blank when the app did, e.g. an accepted offer). It refreshes after every
move or addition, and shows only candidates your role may see. A candidate's
page has the same timeline for them (**Stage history**).

## Reports ✅

The **Reports** page (top bar: More, Reports; owners, admins and recruiters),
for a period: **Last 90 days** (the start), **This year**, **Last year** or
**Custom** (two dates), as on the placements page; days in the company's time
zone:

- **Pipeline conversion:** applications made in the period by the furthest
  stage they reached, and what share of those at the stage before got there.
  A candidate rejected after an interview counts as reaching interview.
- **Sources:** applications, interviews and placements per source (the
  channel they applied through, else the candidate's source), with placements
  per application.
- **Placements per recruiter:** placements starting in the period, fall-throughs
  and fees per currency (fees only for those who may see them).
- **Time to fill:** median days from a job opening to its first placement, and
  from a candidate being added to the job to being placed, with the jobs placed
  in the period, slowest first.

Every stage change is recorded (by the database, whatever made it), so these
figures come from what happened, not from where applications are now; the
history before this was rebuilt from the audit log.

### Activity targets and revenue forecast ✅ (1.36.0)

- **Activity against targets:** each recruiter's **candidate calls**
  (screening and update calls, reference checks and notes of a call on a
  candidate; a screening or update call's own note is not a second call), **client
  calls** (business development and update calls and notes of a call with a
  contact, or about a company or job), **client meetings** and **internal
  interviews** (1.145.0; before, all calls counted as one; since 1.155.0 also
  for everyone who joined one, and once in a team's total), **CVs sent** to clients (candidates moved to Submitted, and CVs
  attached to an email to anyone but that candidate; the same candidate on the
  same day counts once), **interviews arranged** (scheduled by them) and
  **placements** (recorded and credited to them; not cancelled or backed out),
  by **Week** (Monday to Sunday) or **Month**, in the company's time zone:
  **‹** and **›** go back and forward a week (or a month) at a time, and
  **This week** (or **This month**) comes back to today's; **Custom** counts
  any days of your own, up to a year (`from` and `to`), without targets
  (1.176.0). A recruiter sees their own, as cards with a bar towards each target,
  on the dashboard (**Your activity**, a block that can be moved) and on the
  Reports page; owners and admins (`reports.team:read`) see everyone who
  recruits (roles that may move candidates) in a table. On the dashboard they
  choose whose in the panel too (**Showing**: themselves, one or more people,
  or the whole team; the same choice as at the top of the dashboard, 1.176.0). Emails sent before
  1.36.0 did not record their CVs, so they count only from then on.
- **What is behind a number (1.75.0):** click a number on the cards (or, on
  the Reports page's table, a person's number: 1.145.0) and the list behind
  it opens right under them (click again to close), newest first:
  candidate and client calls (whoever was called, with their title or
  company, when, the kind and who), client meetings and internal interviews
  (who, when, who held it), CVs sent (candidate, job, when, moved to Submitted or emailed, who),
  interviews (candidate, job, when the interview is, when arranged, who),
  placements (candidate, job, start date, when recorded, who) and moves into a
  stage category. The lists are counted by the same rules as the numbers, so
  they always match; a name opens the record, and a candidate, contact or job
  the user may not see is not named. The newest 200 are listed
  (`/v1/reports/activity/items`); and every number of the Performance
  report (1.146.0; `/v1/reports/performance/items`, over a period's days or
  the whole range). A placement listed there goes by its start date, latest
  first, and shows its fee when the user may see fees (`placements.fees:read`);
  one credited to no one (in the whole team's) shows "No one credited".
- **Targets** are set in **Settings, Targets & forecast** by owners and admins
  (`reports.settings:manage`): per week and per month, one row for everyone
  and a row per person (a person's own target replaces everyone's); an empty
  box means no target for that activity.
- **Targets for stage categories (1.59.0):** beside those seven, a target per
  stage category of the company (1st, 2nd and Final Interview, Offer, or its
  own; the Submitted and Placed kinds are what CVs sent and Placements count):
  the candidates the person moves into a stage of it, each once however often
  moved back in. The activity shows a category someone shown has a target for.
- **Whose numbers (1.59.0):** owners and admins choose on the dashboard
  (**Showing ▾**): themselves, one or more people, or the **Whole team** (the
  whole team until they choose). The Activity and Open jobs panels have the
  same choice beside their headings (1.176.0, 1.197.3).
  Activity shows one person's cards, several people's rows with their total,
  or the team's total against the targets added up; **Open jobs** counts every job
  the chosen people own (the whole team: every job). Remembered on that
  computer.
- **Performance (1.59.0, Reports):** by week, month, quarter or year over this
  year to date, last year, the last 12 months or chosen dates (the agency's
  calendar, in its time zone, whatever the computer's), for chosen people or
  the team (others' numbers need `reports.team:read`; the database reads only
  the chosen people's moves, emails and calls; a range holding more than
  200,000 calls, years of a large team's, asks for a shorter one, 1.146.1): **billings** (fees of placements
  that stand, by start date, per currency; with `placements.fees:read`),
  **placements**, **candidate calls**, **client calls**, **client meetings**,
  **internal interviews** (1.145.0, counted as in the activity), **CVs sent**
  and each stage category, with the total (year
  to date); **conversion** from each category to the next (of the
  applications, a candidate on a job, moved into one in the range, how many
  reached the next or went further by now); and the **average days** from a
  job opening to its first CV (its first move to Submitted or its first CV
  emailed from a candidate on it, whichever came first) and to its first
  placement (the jobs the chosen people own). The summary report shows
  someone without `reports.team:read` only the fees of their own
  placements. Every number in the table (each period and the total) and the
  **Placements** and **CVs sent** cards open the list behind it, right under
  the table or the cards (1.146.0; click again or press Escape to close),
  counted by the same rules over the same days and people, so the list holds
  as many as the number says: **billings** open the placements behind them,
  with their fees for `placements.fees:read`. The averages and conversions
  are not lists.
- **Revenue forecast** (owners and admins: `reports.forecast:read` and
  `placements.fees:read`): the fees expected from candidates now at
  Submitted, Interview, Offer and Placed (a placement until it is invoiced),
  each counted at its stage's weight (10%, 30%, 70% and 100% unless changed in
  Settings, Targets & forecast) in a month: this month plus the stage's months
  ahead (2, 1, 0 unless changed), a placement in the month it starts. The fee
  is the one recorded on the placement, else the client's terms of business
  applied to the job's salary budget (the middle of its range, a monthly
  salary 12 times, the rate whose range holds it). Shown per month and per
  recruiter (the placement's recruiter, else the job's owner), with each
  candidate counted and those without a fee (no budget, no terms, no rate
  that fits) listed apart. Fees are never written to the audit log or logs.
- **Each recruiter's candidates** (1.239.0; everyone with `reports:read`:
  owners and admins see every recruiter, with `reports.forecast:read`, a
  recruiter their own): month by month (this month and each later one with a
  candidate), per recruiter, each candidate behind the forecast and the
  pipeline: the job and client, the stage as its category names it (Final
  Interview, Offer, Placed...), the value (the fee, as above), the stage's
  weight and the forecast, with the recruiter's forecast and pipeline value
  added up. The forecast is worked out (the value at the stage's weight)
  unless someone typed over it (`reports.forecast:update`, with
  `placements.fees:read` and `jobs.salary:read`, since the fee and its
  currency come from the job's salary budget: a recruiter their own
  candidates, owners and admins anyone's): a typed forecast is marked,
  counts in every total of the forecast (and its export), holds until the
  candidate is moved on the pipeline (it is kept with the application's
  version, which every move raises: moved away and back, or a client's
  answer taken back, the forecast is worked out again), and can be set
  back. Typing for a candidate moved since the board was loaded is refused
  (FORECAST_STALE), with Reload to type again over the row as it is now. A candidate with no value can be given a
  typed forecast too. Typed forecasts are kept in their own table, which the
  database shows only to roles that see fees; a role without
  `placements.fees:read` sees the candidates and stages, no money. Typing and
  setting back are audited without the amount.
- **Export:** the Reports export adds an **Activity** sheet (the report's
  period, per person you may see) and, for those who may see the forecast,
  **Forecast by month**, **Forecast by recruiter** and **Forecast detail**.

## Market map ✅

On each job (owners, admins, recruiters and sourcers), from the company's own
database: the candidates whose current title has the job title's words (level
words such as "Senior" and "Manager" left out, so "Senior Finance Manager"
maps everyone in finance), how many are looking out or passive, where they work
and live, their work authorization and median notice, and, for roles that may
see salaries, current and expected pay (25th percentile, median, 75th). Like
Kano's Owl, the AI assistant adds **market insights** (kind `market_map`):
target companies, other titles to search, skills, typical pay, difficulty and
where to find people, from what the AI knows of the market as well as the job
and the counts above (never pay or names), marked as estimates. The map, with
the insights, downloads as Word or PDF.

## Interview insights ✅

A tab on each job (owners, admins, recruiters and sourcers; `interview_prep:read`
to see it, `interview_prep:manage` to change it).

- **Questions asked**: record what candidates and the client say was asked at
  the job's interviews: the question, its kind (technical, situational /
  what-if, behavioural, motivation & fit), the round, the day, who told you and
  a note. Questions no longer asked are **archived** (kept, out of the list and
  out of the AI's prep, brought back any time); one recorded by mistake is
  deleted.
- **Interview prep with AI**: **Write prep with AI** (optionally with a focus,
  e.g. "strong technically, new to banking") prepares material from the job
  description and newest ad (salary lines taken out), the client's industry and
  what it does, and the newest questions recorded (up to 12, not archived);
  pay figures typed in a question, a note or the focus are taken out first. It
  is guidance on
  how to approach each question, never a model answer to memorise, and short:
  a two-line summary and areas to brush up on, then **soft skills**
  (situational, what-if, behavioural) and **technical** questions (14 at
  most), each a card with *why they ask* (one line), *how to approach* (3 or 4
  short steps), *say it like* (1 or 2 example lines with [placeholders] for
  the candidate's own story), *trade-offs* and what to *avoid*. Recorded questions are all
  covered and marked **Asked at interview**. It ends with questions the
  candidate can ask. The Word and PDF icons give it as a file to send to
  a candidate (the same cards, example lines set apart), and the copy icon (**Copy as text**)
  gives it plain, to paste in a message.
  Each prep is kept with the job; the newest finished one stays open (with any
  newer one being written or failed above it), older ones fold under
  **Earlier prep**, and any can be archived. It uses the company's AI allowance like the other AI
  features, and says why when the AI could not write it.

## Data protection (PDPA) ✅

Malaysia's Personal Data Protection Act, for the candidates you hold. **HyPlug
never deletes or anonymises anything by itself, and keeps records until you
decide otherwise**: it shows you what needs deciding and records what you did.

- **Virus checks on uploaded files** (optional, 1.140.0): with ClamAV turned
  on (`HP_CLAMAV_ADDR`; [how](playbooks/deploy-to-a-server.md#virus-checks-on-uploaded-files-optional)),
  every file HyPlug keeps is checked first. A file with a virus is refused
  with its name and not saved; while the checker cannot be reached, files wait
  ("try again in a minute") rather than go in unchecked.

- **Consent** on every candidate's page (**Data protection**): given or
  withdrawn, how (careers page application, email, phone, in person, signed
  document) and when, with a note. Applying on the careers page records it
  automatically (applying again after withdrawing is a new consent).
  Candidates added by hand, imported or sourced show "No consent recorded"
  until someone records it.
- **Withdrawn consent means do not contact**: the page says so, and emails to
  the candidate are refused (`EMAIL_DO_NOT_CONTACT`).
- **Requests** a candidate makes about their data, logged on their page: a
  copy of their data, a correction, stop using their data and contacting them,
  remove their data, or other, with the day received and how they asked.
  Access and correction requests show when they must be answered (21 days,
  PDPA ss. 31 and 35) and turn red when late.
- **The Data protection page** (owners and admins): consent counts (given,
  withdrawn, not recorded), open requests oldest first with their due days,
  who withdrew consent, and the latest decisions. Each request is closed as
  done or declined with what was done (required); closing a "stop using their
  data" request as done marks the candidate do not contact. For a removal
  request, nothing is deleted: you say what you did. Requests can be reopened.
- **A copy of their data** (for access requests): **Download a copy of their
  data** on the candidate's page gives a plain text file (or JSON): profile,
  work history, education, salary, CVs with their text, the jobs they were put
  forward for, the names of the files kept with their placements (1.306.1), notes,
  emails sent, consent and requests. It holds only what the person downloading may
  see, and says what was left out (e.g. salary, sensitive notes). Each download is
  in the audit log.
- Merging duplicates keeps both candidates' requests, and withdrawn consent
  wins.

## Filling in forms ✅

Save buttons stay usable while a form is incomplete. Pressing one with a
required field empty (or a value out of range) saves nothing: every such
field is outlined in red and the first one gets the focus; the outline goes
as soon as it is filled. Fields that hold a number (amounts, percentages,
days) take only digits (and "." or "," for amounts): letters and symbols
typed are ignored, and pasting "RM 12,000" keeps "12,000". Both apply to
every form in the app (`web/src/requiredFields.ts`, `web/src/numericInput.ts`).

## The top bar and page widths ✅

The top bar lists Dashboard, Jobs, Candidates, Companies, Contacts and
Placements and Leads (on the bar since 1.197.3, beside a shorter search box);
**More** holds Reports, Import and Claims (it shows the name of the one open).
Where the bar is full the person's name gives way, never a page (1.308.1): up to
1250 px wide only their initials show, up to 1050 px the pages have a row of their
own, and on a phone they are under **Menu**. The lists (candidates,
jobs, companies, contacts, placements, leads) and the job's pipeline use the
width of the screen; a record's page stays centred.

Common actions on candidate, contact, and company screens use icons with labels
on hover and keyboard focus. The forms and their save actions keep visible labels.

**Open records** ✅ (1.39.0): under the top bar, a tab for each candidate,
contact, company and job you opened (in this browser, up to 30), named after
it (the candidate's or contact's name, the company, the job title and client)
and grouped by kind; the one you are on is marked. Each kind shows its latest
four, newest on the left; **+N** lists the rest (one opened again from there
comes back to the left, 1.197.3), and **All open (N)**
finds any by typing a name (Enter opens it). Shift-click selects a run of
tabs, Ctrl-click (Cmd on a Mac) picks several: **Close selected**, **Select
all**, **Close all**; closing the one you are on opens the one beside it. A
tab lights **green** when work on its record finishes while you are elsewhere
(a CV formatted), until you open it. The tabs stay at the top as the page
scrolls (1.40.3). Ctrl-, Shift- or middle-click on a link to a candidate,
contact, company or job anywhere opens it as a tab here, behind the page you
are on, not as a browser tab, tinted and in bold with a dot in its colour
until you look at it (1.48.0); middle-click on a tab goes to it. Drag a tab
(or a link) to the browser's tab bar to open the record in a new browser tab: a new tab takes the
sign-in of a HyPlug tab already open (with none open, it asks to sign in;
closing every tab still signs out). The tabs are the signed-in user's own,
forgotten on signing out, and the same in every window; closing the page you
typed into asks first.

## Main settings ✅

**Settings** groups the pages on the left by personal preferences, recruiting
setup, email and scheduling, team and agency, finance, and system and
integrations. The current group opens automatically. The menu and search
show pages available to the signed-in user.

**Search settings and features** accepts page names or phrases such as
“connect Outlook”, “who can see salary”, and “upload CVs”. Select a result or
press Enter to open the top match. Results can link straight to a setting
or an available feature such as Outlook Mail, Calendar, or CV import.
Search uses page names and keywords in the browser.

Search also finds every part of a settings page by its heading and by the
fields under it (“rounding”, “bank details”, “2FA”), and each of the company's
own dropdowns by its name or any of its options (“screening” finds the
Screening call dropdown). A result opens the page at that part, unfolding the
section it is in, and the part glows for a moment (1.143.0). A test checks
that every heading on the settings pages can be found.

**Dropdowns & categories** groups editors into collapsible sections.
Folding a section keeps edits until you leave the page. A link to a section
opens its editor.

**System** (owners and admins) shows the company's background work in plain
words (sending emails, reading CVs, making PDF copies, ...): how much is
waiting, running or being retried, what failed for good in the last 30 days
and why, with **Try again**; and the server's last backup, with a warning
when it failed or is more than two days old. After a restore (1.47.0) it says
when the server was restored and from which kind of backup, and lists the
company's jobs the restore **held** because they reach people or other
systems (emails, reminders, calendar updates, webhooks, automations...; they
may have happened already) or ask a paid AI: **Release** or **Cancel** each,
or all at once, after a confirmation (audited). The agency that runs the
server sees every company's held jobs, with a Company column, and settles
them for all; other companies see only that some of theirs are held after a
restore of the server, and how many. A cancelled job's record says it was not
done (an email "Not sent: cancelled after the server was restored"). A
repeating one (an Outlook sync, a calendar's refresh, a job-ads source's
check, a contact's monthly email check) offers **Skip this run** (it carries
on at its next normal time: the Outlook sync a minute on, a calendar's
refresh five minutes on, a job-ads source the next day, a contact's monthly
email check next month; 1.50.1) or **Stop** (no more runs until the person
reconnects or saves the setting: a staging copy of production stops reaching
production's mailboxes and calendars). **Cancel all** stops them after a
restore from another server and skips them after a restore of this server's
own backup. A repeating job that fails for good five times in a row waits
twice as long after each failure and then is not run again until the
person reconnects; the server checks say so. After a
restore from another server the server's alert email waits until none is
held, 72 hours at most. **Paid AI** shows whether paid AI is paused on the
server; an owner of the agency that runs the server pauses it for every
company at once, company keys included, or turns it back on (audited; on the
server, `hp paid-ai on|off`): CVs are then read by the rules alone, and the AI
notice across the app says paid AI is paused.
**Server checks** (1.52.0; the agency that runs the server only) say whether
the background worker, the AI worker and, on a server, the reader of recorded
calls (1.290.0) run, each instance (a replica: its
host and process id) on its own row (each reports every half minute;
"Stopped" after two minutes of silence; "Replaced" when another started
just as it stopped, a restart, which is not a problem and is forgotten after
a week) and on the same version as the rest of HyPlug ("Old version":
restart it after an update), whether the API can save and open files in the
files folder (it writes, reads back and removes a small file, and opens one
stored file in each company's folder), the disk's free space, how fast
recorded speech is read (*Speech reading*, 1.261.0: under *How it is read*),
and what the alert emails report now. The checks that read every job or touch the files
are kept for 30 seconds (the page asks every 10). **Forget this worker**
takes a stopped one removed for good off the list, so it stops alerting
(audited). "Not seen" is a worker that never reported: not running on this
server, or from before 1.52.0.
**CV readings corrected** ✅ (1.183.0; owners and admins, permission
`documents.corrections:read`) counts the corrections of CV readings per
detail (changed on the profile, unticked in Review details, the other reading
used) and per reader version (details corrected, CVs flagged as read wrong,
CVs), and lists the newest (20, then **Show all**, up to 200), each linking to
its CV on the candidate's CV & files tab. On the server, **`hp cv-recheck`**
(`... run --rm backup /app/hp cv-recheck [-company tnt_...] [-wait 10m]`)
reads those CVs again with the current rules (the AI worker's rules, never the
AI: nothing is paid, and nothing on the CVs or candidates changes) and prints,
per field, how many were corrected, how many readings now match what the
recruiter set and how many changed from the reading before, how many CVs
flagged as read wrong read differently now, and the ids of the CVs still not
read as the recruiter set them: a new rules version is checked on real CVs
without them leaving the server. Counts and document ids only, never values.
The AI worker must be running; what it has not read when `-wait` runs out is
counted later with `hp cv-recheck -batch ID`.
**The CV reader learns from these corrections** ✅ (1.194.0; the owner: "yes
all companies"): once a week (the background worker's upkeep, once the
server has 200 corrections in all) and whenever **`hp cv-learn [-min 200]
[-wait 10m]`** is run, the corrected CVs of every company on the server (each
company's newest, one per candidate, 5000 at most in a run), with the values their candidates
hold now, are read by the AI worker's rules and turned into numbers: for each
name, email, phone, location, nationality, country of residence and work pass
(an RP-T, a spouse or dependant's pass, permanent residency) the rules found,
where it sits and how it is written, never the words. Candidates who withdrew
consent and anything in the Bin are left out, and salary lines are taken out
before the text leaves the database. A small scorer is fitted on four CVs in
five and checked on the fifth; its weights (numbers only, a few KB) are kept
once for the whole server. Every CV reading then brings them, and the reader
picks among the values the rules quote from the CV (never another, and never
a nationality the CV does not state), its name saying so
(`rules@17+learned@3`; a new version reads no CV again by itself). They are
used only when trained on at least 200 corrections and better than the fixed
rules on the CVs held out; otherwise readings keep to the rules. A pass named
in a duty ("Processed Dependant's Pass renewals") is learned to be none of
the candidate's, and the work authorization suggested from a CV follows the
reader's pass. Where the scorer is sure of the name, email or phone, the
paid AI does not double-check them (the work history is still read by the
AI), and a line beside **CV readings corrected** says whether CVs are read
with what it learned and how many AI double-checks it saved this company.
**`hp cv-accuracy [-company tnt_...]`** counts, over the CVs a person
reviewed, per field how often the reading says what the candidate holds now,
and of the fields read two ways how often the AI's reading was the one kept,
with the same per reader version: counts and percentages only.

**Problems** (1.185.0; owners and admins, permission `problems:read`; a link
on System opens it) lists the errors people hit in HyPlug, so they reach the
helpers without anyone writing them up: a page that could not be shown, an
error or a background task nothing handled in the web app, a LinkedIn
companion read that failed (its action and version only, never what the page
said) and the server's own errors (500s of signed-in requests, with the
latest request's ID to find in the logs while they last). Each is grouped by
kind, message (without numbers or record IDs), page and version, with how
many times, how many people, and when it was first and last seen. **New
since 1.185.0** (the version the server runs) comes first: a problem first
seen on this version and never on an earlier one, and how many people hit
them; **Seen before** lists the rest. **Copy for the helper** copies all of it
as plain text to paste in a message. Everything is cleaned before it is kept:
no emails, phone numbers, dates, long numbers, amounts of money, salary
figures, query strings, record IDs, tokens or request bodies. A crash loop
cannot flood it: one person's reports count at most 10 a minute and 300 a day,
each person adds at most 25 new problems a day, a company keeps at most 500,
and the web app sends the same problem at most once a minute and 20 per page
load. A problem not seen for 30 days is deleted (audited, as each new one is).
The server's alert email adds a line such as "New since 1.185.0: 3 problems,
11 people" when there are new problems. Answers the server gave on purpose
(a refused save, a missing record, Outlook not connected or another service
away: a 502 or 503), a dropped connection, a page an update
took away and errors on pages used without signing in (careers, shortlist
and booking links) are not listed.

**Backups** (the owner of the agency that runs the server; permission
`settings.backups:manage`) turns the nightly backup on or off, makes one now
(the backup service, which checks in every 30 seconds, makes it within a
minute, and the page says when that service is not running), and lists the
backups on the server with when each was made, how many files it holds and
its size, with the total. **Download** saves one as a single .tar file (the
backup's folder, ready to restore; any size) through a link that works for
10 minutes: a random token the server keeps until then, so a link cannot be
forged from a secret key;
Chrome and Edge ask which folder to save it in and stream it there with
progress, other browsers save it to their downloads folder. **Delete** removes
one after asking. Another agency on the same server sees none of it: a backup
holds every agency's data (`HP_BACKUP_TENANT` names the agency that runs the
server; unset, it is the only one while there is just one).

**General** (owners and admins) has these parts.

- **Dropdowns.** Candidate source, notice period and industry are the
  company's own lists: add options, rename, reorder, hide. Options that come
  with the app (the six sources, Kano's ten industries, the usual notice
  periods) can be hidden but not removed; a notice period is a number of days,
  weeks or months (`2_week`). Work type and work arrangement can only be
  renamed, reordered or hidden, because job boards and Google for Jobs need
  their values. A hidden option is no longer offered, but records that have it
  keep it and still show its name. A candidate's source must be one of the
  company's sources (checked by the API); industries are words, so renaming one
  leaves older records with the old words. The careers page keeps the app's own
  labels (it has no sign-in to read a company's settings).
- **Mandatory fields.** Tick which candidate fields (email, phone,
  nationality, location, current title and company, industry, source, notice
  period, work authorization), job fields (location, work type, arrangement,
  hiring contact, description), contact fields (last name, job title, email,
  mobile, office phone, LinkedIn profile, role; 1.109.0) and company fields
  (website, LinkedIn page, industry, size, phone, address, city, country,
  registration number, about; 1.109.0) must be filled in. They are needed when
  a person adds a record (the quick "Add candidate" row asks for them too) and
  cannot be emptied later; records from before keep working until someone
  edits that field. Fields the app always needs (a candidate's first name, a
  job's title and company, a contact's first name and company, a company's
  name) stay on. CSV imports and other systems using an API key are held to
  them too (an import lists the rows that miss one, to fix); the careers page
  and CV reading are not. So are contacts and companies added from Find HR, a
  lead or a contact who moved: what is missing is named, to add on the form. A
  new company filled in from its website still needs its mandatory fields when
  saved. Forms mark mandatory fields with *.

## 6. API documentation

`/docs` renders the contract (endpoints, fields, permissions, error codes) and
`/openapi.json` serves it for tools. ✅ Other systems use it with **API keys**
(acting as a chosen role) and hear about changes through signed **webhooks**:
both on the Integrations page, described in [integrations](integrations.md).

## 7. User access

Roles have permissions per area: **view** (`:read`), **write** (`:create`),
**modify** (`:update`). **Sensitive** details have their own permissions
(`candidates.compensation:read` / `:update`). Defaults per role are in the
contract. ✅ People sign in with email and password; owners and admins invite
them, change roles and deactivate them on the **Team** page; "Forgot your
password?" emails a reset link; ✅ an invitation goes from the inviter's
connected Outlook (the mail their other emails go by, sent with no copy in
Sent Items), from a Google or SMTP mailbox only while the server's email is
not live (never an owner's or admin's), else from the server's own email
(`HP_SMTP_*`). The Team page says which, or that it was **not emailed**, and
only then shows the link to copy and how to fix it (an emailed link goes to
the person invited only); and Settings ›
System's server checks say when the server's email cannot reach anyone. Under each invited person the Team page says how their latest invitation
email went: waiting, sent (when), or failed with the mail server's answer.
Password resets and Microsoft links only ever go from the server's email; everyone changes their password under their
name. ✅ A sign-in lasts 12 hours and is renewed quietly (the same session)
while someone is using HyPlug, in its last hour and never past 24 hours from
signing in (a fresh sign-in each day); every open tab takes the renewed
sign-in. After they have been away, the last five minutes count down with
**Stay signed in** before they are signed out, and so does a tab nobody has
used for an hour (1.140.0; a tab left idle never signs out the others: only
**Sign out** does; 1.140.2: a tab in the background stays while another tab
of the browser is being used). ✅ **Two-step sign-in**: a code from an authenticator app after the
password (set up under Your account with a QR code, ten recovery codes);
owners can require it for everyone, or only of owners and admins (1.140.0; a
company made with hp tenant starts so), and owners and admins reset it for
someone who lost their phone. ✅ **Remember this browser** (1.137.0): with the
code, choose to have the browser remembered for 30, 60 or 90 days so only the
password is asked there until then; Your account lists the remembered
browsers to forget, and owners set the longest allowed (never, 30, 60 or 90
days; [how it is kept safe](access-control.md)). 🟡 **Sign in with Microsoft** (1.46.0, the
API; the sign-in page next): owners let the team sign in with accounts of the
company's own Microsoft organisation, and can require it (then only owners
still use a password); only people already on the Team page get in, an
invitation (or a reconnect link an owner sends from the Team page) links a
Microsoft account whatever its address (an invitation that went from the
inviter's mailbox: only the invited address's account), connecting one from Your account asks
for the password (and two-step code), and Microsoft sign-ins need no
two-step code. ✅ **Outlook connected at sign-in** (1.61.0): owners can also have a Microsoft sign-in connect the person's Outlook mail (Settings › Email connection) and calendar, in the same Microsoft approval (one instead of three); a mailbox or calendar someone connected to another account is left as it is, one of the same account gets fresh tokens, and nothing about it ever stops the sign-in ([setup](mailbox-connections.md#outlook-connected-at-sign-in)). ✅ **Roles and access** (owners): each company chooses what each role may
do and which candidates it sees (all, its team's or its own, plus those on
the jobs it owns); teams of people on the Team page; an owner on every
candidate, job, contact and company, changeable on their pages; an Owner
filter (one or more people, or no owner) on the candidate, contact and company
lists. A candidate someone may not see is hidden from them everywhere, by the
database. ✅ **Named roles** (1.62.0): owners add roles of their own ("Junior recruiter"), each built on Admin, Recruiter, Sourcer, Hiring manager or Viewer (its rank: who may manage whom), with their own permissions and candidates; given to people on the Team page (the role picker lists them under Named roles), removed only once nobody has them. Later: signing in with Google. Details: [access-control.md](access-control.md).

## Agency and in-house, own team and SaaS

- **Both modes on one core.** Candidates, jobs, pipeline, notes and documents
  are shared. Agency adds clients, client contacts, submissions and placements
  with fees; in-house adds hiring managers, requisition approval and offers. A
  company setting switches the screens.
- **Many companies from day one.** Every table is isolated per company in the
  database, so your own team is simply the first company.

### Industry catalogue and recognition

Companies, and a candidate added by hand, choose in one box with a chip for
each choice and one list under it (favourites, then the industries, each
opening its subindustries; or typing); **+ Add** on a candidate's Details tab
opens the same list. Both take multiple selections and one current sector, by
short names (Banking, not Financial Services / FSI – Banking). Settings > Industries manages the
10/81 starting taxonomy, aliases, moves, retirement and replacement before used
categories are deleted. Go recognises the selected employer's business, keeps
manual tags, and leaves unclear cases open for manual selection. See
[industries.md](industries.md) for rules, compatibility and module ownership.

Job details can be expanded or collapsed below the pipeline and start collapsed.

**Settings → Email connection** supports Microsoft/Google sign-in and SMTP, separately per user and agency. Stored credentials are encrypted and never returned. Composers show the selected account or warn that Mailpit captures mail locally. Test messages say Captured in test inbox; provider acceptance does not prove inbox arrival. Queued messages do not silently change sender after disconnect. See [email connection setup](mailbox-connections.md).

Email composers show Cc and Bcc on demand beside To. Filled copy recipients and invalid fields stay visible.

**Closed unsent, kept as a draft** ✅ (1.174.0): as Outlook keeps a message
closed unsent in Drafts, so does HyPlug. On the Outlook page, closing a message
written in (or changed, for a draft) saves it in Outlook › Drafts first; one
never written in (its signature alone) or a draft left as it was just closes.
On a candidate's, contact's or interview's email, an email to the client from a
job, and Write with HyPlug, **Cancel** (or ✕) keeps what was written: in the
person's Outlook Drafts when their Outlook mailbox is connected (whole
addresses only; one half typed is left out), else on this computer for that
record (`hyplug.email.unsent.*`), back the next time they write from it with
**Discard it**; when Outlook cannot take it, it is kept here, never lost.
Sending clears it.

**The job's JD to a candidate** ✅ (1.103.0): every email window (a candidate's
or a contact's email, the email about several candidates, one email sent
separately to many, and an Outlook draft) has **Attach JD** beside Attach files,
both in the message's toolbar just left of **Insert field** (1.111.1; they sat
under the message before), and the WhatsApp window has **JD link** beside Insert field. Each opens the same
choice: a job (the one the email or message is about first, else a search of
open jobs), then its **original JD**, the file as uploaded, Word or PDF (said to
possibly name the client), or one of its **published ads, as a link to the ad
on the careers page** (1.115.0; the client not named, and the candidate can
apply from it; before, the ad's blind JD went as a PDF). The ad's link is put
in the message at the cursor, its title linked (WhatsApp: "Title: <link>"); a
job with no published ad says so. An email attaches the original JD; WhatsApp,
which carries no files, gets a **private link** to it put in at the cursor ("Job description: <link>"),
which opens for anyone holding it (a PDF opens in the browser; a Word file
downloads) for **at least 90 days, and for 90 more each time it is opened**
(1.295.1; 14 days in all before), so the same link sent again, from a message
saved as a template or copied from an older chat, goes on working; links sent
before that update got the same. Either link keeps a space on each side in the
message, and words typed straight after a private link are left out when it is
opened, so they cannot break it. Only a hash of the link's secret is kept; each
link made and each time it is opened is in the audit log; it stops working when
its JD or ad is deleted or its job is in the bin, and then shows a short page
naming the reasons it may not open (`job_shared_file`,
`POST /v1/jobs/{jobId}/shared-files`, `GET /v1/public/shared-files/{token}`).

**WhatsApp** ✅: a chat button beside a candidate's phone and a contact's
mobile, WhatsApp green when there is a number (grey, saying what it needs, when
there is none; 1.39.0), opens a message: blank, or from one of your
**WhatsApp templates** (Settings › WhatsApp templates; three to start with)
filled with their name, the job
chosen and yours. A WhatsApp template belongs to whoever saved it (1.253.20):
only they see it, use it, change it and delete it, owners and admins included
(row-level security on `whatsapp_template`; someone else's is not found), and
two people may use the same name. Everyone gets the three starters as their
own the first time they open the list (and again if they have none left).
Email templates are the company's or one's own (Email). Salary fields are never filled.
**A first message about a job** (1.306.0, the owner: "auto draft a message to
reach out for the specific job … but it shouldn't reveal the job client"): on a
candidate's Jobs tab the row's **WhatsApp** icon, beside Email client, opens the
same window with a message about that job typed in: who the recruiter is, the
job's title, its place, and whether it is hybrid, remote, permanent, contract
(`reachOut` of `POST /v1/whatsapp-drafts`). HyPlug writes it by its own rules,
without the AI, and never names the client there (`jobs.BlindBrief`): their name,
its short forms and its letters are taken out of the title and the place, an
address becomes the country's name, and the client is what the job's newest ad
says under *In the blind ad, the client is* (left out when none says it, or when
that names them). The person's own templates are filled in the same way
(`{{company.name}}` says those words, or "our client"; `{{client.name}}`, the
hiring contact, stays open), and **JD link** offers only an ad published blind.
What the recruiter types is theirs: nothing warns of a name. The button beside
the phone number names the client only where the template asks for it: the job's
title comes without their name there too, and a field of its own, **Client, not
named** (`{{company.unnamed}}`, WhatsApp only), says the ad's words or "our
client". A template saved from a first message has that field in it, so it names
nobody from either button (1.306.1). "Open in WhatsApp" opens the
recruiter's own WhatsApp (app or web, a wa.me chat link) with the message
typed in (a blank message just opens the chat, 1.41.0), and keeps it on their
timeline as a **WhatsApp** note. In the window (1.42.0): **Insert field** puts
the person's own value (their name, the job and client chosen, your name and
more; never salary) where the cursor is; **Save as template** saves the
message as a template of your own, to send to any candidate or contact: this
person's name, job and company (and any field
a template filled) turned back into fields, to check and name first; and
**Templates** adds, changes or renames, and deletes your templates without
leaving the window. Changing one's own templates in any way needs
`emails.templates:create`; without it a person sees and uses their starters.
In Settings › WhatsApp templates the fields go in where the
cursor is. Numbers saved
without a country code are read as `HP_DEFAULT_PHONE_REGION`'s. A phone
typed with its country code but no "+" (65 9123 4567) is saved with it, and
one of a country next door written without its code, as its people do
(9123 4567 from a Malaysian agency is +65 9123 4567; 12-345 6789 from a
Singapore one is Malaysian), gets that country's code (1.176.3). Nothing is
sent by HyPlug itself, so no WhatsApp Business account is needed.

## On a phone ✅

Below 700px wide the top bar is one row: HyPlug, Outlook, Calendar, the
bell and a **Menu** button, which opens the pages and one's name, whose menu
(Your account, Settings, Help, Sign out) opens in place under it (it closes
on going to a page). The candidate, company and contact
lists become cards (the name, then what is filled in); the jobs grid keeps
its job column in view while the stages scroll; a job's pipeline rows stack
their actions under the name; tables in reports scroll inside their panel.

## Calendar and Outlook

A click on the Calendar icon opens the full calendar, and on the Outlook icon
the full mail. Either can be docked on the right while you stay on a page
(1.53.0): the calendar, or the mail (the inbox, its folders, search, the
message being read above, its replies and forwards), kept open while you move
between jobs, companies, candidates and the rest. One dock at a time (docking
one closes the other); on the Outlook page the page is the mail. Pointing at
the Outlook or Calendar icon shows its **Dock** button under it (1.111.0;
the dock buttons sat beside the icons and confused people), which docks it
beside the page shown (from its own full page, beside the page before); while
it is docked the button is **Close dock**. Moving to the icon with the
keyboard shows it too, and Escape hides it. The full pages keep their own
buttons (1.107.0): the full Outlook page has **Dock mail** among its actions
and the full calendar **Dock calendar** beside New appointment, which dock it
and go back to the page you were on before (the dashboard when the full page
was the first one opened). The mail dock's header has **Open full mail** and
the calendar dock's **Open full calendar**; opening the full page closes the
dock for good, so it does not come back on the next page, and closing a dock
puts the keyboard back on its top-bar icon. An email started from the docked
mail (New mail, a reply, a forward, a draft opened from the list, one written
with HyPlug) opens docked too, in the dock's place and at least as wide
(1.302.0); its left edge is dragged for more room, and the button in its top
row makes that one email large. Closing the dock, docking the calendar or
opening the full mail while it is being written keeps it in Outlook's Drafts;
when HyPlug or Outlook cannot be reached just then, it is kept on this
computer and the next new message starts with it (1.306.1).
The top bar's icons (Outlook,
Calendar, the bell, the menu), and the buttons above the full Outlook mail
(1.111.0), light up with a ring for a
few seconds when clicked, so the eye finds what was just pressed (a steady
ring when the computer asks for less motion). Day, Week, Month, and Agenda
selections are remembered in this browser. As in Outlook, a meeting's block
shows its title first (wrapping to fill the time it takes) and then its time;
a short one shows both on one line, and a month day shows three meetings with
"+2 more" opening the day. **Today** (1.112.0) opens a small month under it
to go to any date: ‹ › for the month before or after, today ringed, the date
shown filled; a date picked is shown in the view chosen (month, week, day or
agenda), and **Go to today** returns to the current date. The arrow keys move
the day and Enter picks it; Escape or a click elsewhere closes it, on the full
calendar and the docked one alike.
Calendar supports local appointments,
Microsoft default-calendar connection, Teams when supported, and Outlook busy-time
checks for interviews and booking links. HyPlug meetings sync as private holds;
candidate invitations retain their existing flow. Attendee invitations on ordinary
appointments are explicit. Every change saved on an invite goes to Outlook, text
and people added later and Teams meetings included; **invites not in Outlook**
above the calendar names every upcoming one Outlook does not have as it is in
HyPlug, with the reason and **Send again** (1.292.2). See
[calendar.md](calendar.md) for setup, privacy, synchronization behavior and the
sync window.

**Search invites** (1.69.0): the box in the calendar's toolbar finds your
invites, past and upcoming, by every word typed (at least 2 letters) in the
title, the people (names and emails), the place or the notes, in HyPlug's
copy of your calendar: everything made in HyPlug, and Outlook invites since
Outlook was connected (Outlook-only invites from before then are not in it).
The matches show as cards in place of the calendar, newest first, coloured by
kind (Interview, Booking, Outlook, Appointment), the words marked; *All*,
*Past* and *Upcoming* narrow them. A card opens the invite (Join, Open in
Outlook, Edit as before); its calendar icon shows that day in the calendar,
the search cleared. The × in the box, Today, the arrows or a view also go back
to the calendar; an invite cancelled in HyPlug (Outlook not yet told) shows
*Cancelled*. The newest 50 are listed; more words narrow them (up to 8). Your
calendar only (`calendars:use`).

## Expense claims ✅

**More > Claims** is where consultants claim expenses. Drop receipts (photos or
PDFs; several at once) and each becomes a draft claim. The receipt is read in
the background (OCR for photos and scans, the text of a PDF) and fills in its
**receipt date**, **total**, **currency**, **merchant** and **receipt type**
(Grab / e-hailing fare, food, drinks, parking & toll, fuel, flights, trains &
hotels, phone & internet, office supplies, or the company's own types). A fare,
parking, fuel or a trip also suggests the **claim type** (travel). Every value
is a suggestion: striped until someone changes it, and always editable. Each
claim also takes its **purpose**, its **claim type** (travel, client
entertainment, candidate meeting, staff welfare...) and, optionally, the
**client or candidate** it was for: an existing company, contact or candidate,
found by name. A value read later never replaces what the person typed. A
receipt not read within 10 minutes (the reader is down) shows as not read, for
the person to fill in. The same receipt cannot be claimed twice by one person.

Claims are **submitted** (several at once, all or none; each needs its date,
amount, both types and purpose, and says what is missing), then **approved**
or **rejected** with a reason (the claimant fixes it and submits again; a
claim not yet decided can be withdrawn), and approved claims are **marked
paid**. The date claimed, who decided and when, and the date paid are kept.

**Approvals** (owners and admins by default: `claims:approve`) lists everyone's
claims but drafts, by status, person and receipt dates, with each receipt, bulk
approve, reject and mark paid, the total of what is selected, and a CSV for
payroll. **Dashboard**: what is waiting, approved but not paid, paid and
rejected, for this month, last month, the last three months or the year, then
the amounts by receipt type, claim type, client or candidate, person (team view)
and month. A person sees their own claims; approvers see everyone's (the
database enforces it). Receipt and claim types are dropdowns in **Settings >
Dropdowns & categories > Expense claims**.

**Claims storage** (Settings > Claims storage, owners and admins:
`claims.storage:manage`): connect the company's **Google Drive**, **OneDrive**
or **Dropbox** account once, and each claim's receipt is uploaded to it when it
is submitted, into a folder for the month, the person and the receipt type:
`Claims/2026-11/Aisyah Rahman/Grab / e-hailing fare/2026-11-03 Grab MYR 23.00 (t5v6w7).pdf`
(the top folder can be changed, e.g. `Finance/Claims`). A claim rejected and
submitted again replaces its file; a withdrawn or deleted claim's file is
removed. Each
claim shows whether its receipt is in the drive (with a link), uploading, or
why it failed; Settings counts the uploads and tries failed ones again. When
the provider stops accepting HyPlug's access, the page asks to connect
again, and connecting uploads what was waiting. See
[claims-storage.md](claims-storage.md) for setup.

## Outlook Mail

The Outlook icon beside Calendar opens Outlook Mail. It indexes a recruiter's
own Outlook folders on request. Every click on the Outlook icon (opening the
mail, or already on it), and opening the mail dock, asks Outlook for new mail
as **Refresh** does (1.70.1): only when sync is on (the icon never turns it
on). New mail reaches HyPlug within about 20 to 30 seconds (1.102.2): the
server checks the **Inbox** at every run of the sync, about every 20 seconds
and ahead of every other folder (the others every two minutes), and the mail
on screen asks for what is new every 10 seconds. Mail an Outlook rule moves
out of the Inbox as it arrives (JobStreet's emails into a folder of one's own
under the Inbox) is as quick (1.110.1): each run also asks Outlook, in one
request, for the mail of the last ten minutes in every folder, and a folder
holding mail HyPlug does not have yet is checked in that same run, right after
the Inbox (before, such a folder waited its turn: two minutes at best, a few
folders a run, so 3 to 5 minutes behind Outlook). A run checks six folders at
most, so it stays well inside its time even when new mail is in many folders
at once; when Outlook asks HyPlug to slow down, the run stops there and waits
as asked, the mailbox saying so plainly (*Outlook asked HyPlug to slow down;
HyPlug will carry on in 2 minutes.*). HyPlug never asks Microsoft about one
mailbox more than four things at once, its limit (mail and calendar together:
two from the server's API, two from its worker), and a wait Microsoft asks
for holds the whole mailbox; a change it was too busy for is asked once more,
then says *Outlook is busy right now and did not make the change. Try again
in a minute.* (see [mailbox-connections.md](mailbox-connections.md)).
**Refresh** (and the Outlook
icon, and opening the dock) always asks Outlook now, even while a folder is
still loading; its icon spins, named *Checking for new mail…*, and the mail
says *Checking Outlook for new mail…* until that check is done, the new mail
then showing at once (the list asks every 2 seconds meanwhile, a minute at
most).
In the **mail dock** (beside any page) the folders are a narrow **rail of
icons** on its left (1.82.0), in place of a dropdown: Outlook's own folders
by their icon, a folder of one's own by its first letters (*Jobstreet* is
**Jo**, *Key Clients* **KC**), each named when the pointer rests on it, its
unread count in a small badge (99+ above 99), the one shown marked. The dock's
**Refresh** is in its own header, beside Open full mail, always in sight (1.100.1);
its other actions (write with HyPlug, scheduled) sit at the rail's foot, so no
row above the mail is needed. Before the first folders are synced there is no
rail: the mail takes the whole dock, its actions in a row above (1.82.1).
It looks and works like Outlook: folders with unread counts, a list showing
each sender, subject and date, and a reading pane showing the message in its
own formatting (tables, colours, signature logos and banners; in Junk Email,
pictures from the web load only on **Show pictures**). Browse, search as Outlook does (words in the text, names and part of an address, 1.208.0) with the best answers first (the words in the subject, a name or an address, then together in the text, then anywhere, what was typed highlighted; HyPlug's own copy answers at once while Outlook searches, 1.307.3), delete,
archive, move, flag, mark read or unread, and reply in the original thread.
Replies, forwards and new messages use HyPlug's email tools: templates
(use, save, save as new, delete), candidate fields including salary, banners,
your own signature (Settings > Your account), and Send later; **Candidate
details & CVs** puts candidates in as a block each (or one table) with the
details chosen, salary included for roles that may see salaries, as the
client email does, and each candidate's row has **📎 Attach CV…** to attach
a stored CV or its formatted Word or PDF version when available; once
attached, the menu shows that CV (1.142.0). Send and
Schedule wait for the selected attachment to finish uploading. The page uses the width of the screen: drag
the bars between the folders, the list and the reading pane, or either side of
the editor, to resize them (kept in this browser). Download attachments of up to
20 MiB from the reading pane; with two files or more, **Download all** gives
them in one .zip (60 MiB in all; files too large, or that Outlook would not
give, listed in "Left out.txt"), sent as it is made, each file as Outlook
sends it; two at once per person, four on the server (`OUTLOOK_DOWNLOADS_BUSY`
beyond). Clicking a PDF's or picture's name opens it to view, with Download
beside Close (1.54.0); **beside the email ✅ (1.87.0)**, as Outlook shows it:
the file large on the left, the message still on the right (the folders and
the list make room meanwhile; in the draft window too, which widens to the
screen); Close or Escape gives the message its width back. Where there is no
room beside it (the mail dock, a docked draft) it opens over the page.
**A Word file ✅ (1.89.0)** (.docx, .doc, .rtf or .odt) attached to an email
or a draft opens the same way, as the PDF the AI worker makes of it with
LibreOffice (as for CVs and job descriptions): "Making the preview…" for a
few seconds, then the file as it looks. The server copies it from Outlook
once; the PDF is the person's own, kept a day (it may be in that night's
backup), then forgotten by a job queued with it, and at once when Outlook
sync is turned off or another mailbox is connected (`email_outlook_preview`,
outlook_previews.go). A file larger than a candidate's upload limit (what the
AI worker takes, and never over 20 MB) is not previewed: download it. If no
PDF can be made, the preview says so, and tries again when opened ten minutes
on (the worker may have been down); one still waited for after 30 minutes is
made again only once no job for it is left (a busy worker is waited for); one
whose file has gone is made again. A CV attached from HyPlug still shows
HyPlug's own PDF copy at once.
**Opening an email ✅ (1.87.0)** takes no wait for the mailbox's sync (which
holds the mailbox while it fetches from Microsoft, up to 45 seconds; reading
used to wait behind it); its pictures load two at a time (the API's two turns
of the four Microsoft lets a mailbox have at once), a busy one asked once more, the
rest not fetched once every picture shown is found; the message below
the open one, and one the pointer rests on, load ahead of the click; and a
message shown is kept five minutes, so going back to it is instant.
**A copy in this browser ✅ (1.88.0)**, as Outlook keeps mail on the computer:
an email opened once (its message and its list of attachments) opens from it
at once from then on, even after the page is reloaded, and the 20 newest of
the list shown are saved to it in the background, one at a time while the
page is seen. Each person's own copy (another person signed in on the same
browser never sees it), kept 14 days, at most 500 emails each, never a draft
or an email over 2 MB with its pictures, nor one Outlook gave without all its
pictures (busy: read again next time); **Sign out**, turning Outlook sync off
and disconnecting the mailbox forget all of it (closing
the tab without signing out keeps it until it expires, so sign out on a shared
computer). In a private window nothing is kept: emails come from the server as
before (web/src/components/outlook/localMail.ts). After Send the mail stays where it was, with a short
line that it is sending (it waits under Scheduled until Outlook confirms it),
then "Sent." or why it was not; after Schedule, that it is scheduled;
scheduled mail is under the clock icon. **Create job** on a job description (PDF, Word or
text) opens Jobs with the Add job form reading it and filling itself in, as if
the file were dropped there; the file is kept with the job (1.39.0). A folder
Outlook will not hand over (a special or shared one) waits ten minutes while the
others sync, so it never stops the Inbox; the mailbox warns only when nothing
could sync, with Microsoft's reason (1.39.0). **Import CV** imports a CV attachment as a candidate
in place (source Direct and CV parsing; the same file is not imported twice and
a CV with a candidate's email, LinkedIn profile, or phone and name joins
them, 1.192.0; only the CV says who they are, never the email's sender,
1.220.1): orange
while importing, a green outline and **Uploaded** when done (click it for the
candidate), red and **Failed** with the reason and **Try again**. The message
in the list gets the same outline; the green lasts five minutes after the CV is
made, then the message is plain again and the attachment keeps only its tick
(1.100.1), and the notifications bell (an icon of
their own until 1.90.0) counts what was imported and what failed until it is
opened, lit orange while one imports, else red when one failed, else green
(the browser tab shows it too: its title counts them as one number, "(3)
Candidates · HyPlug", and its icon is a turning orange ring while one imports,
else a red "!" when one failed, else a green check, HyPlug's own again once
the bell is opened; the ring stands still for reduced motion, and in a
background tab, where the browser runs it about once a second (after some
minutes hidden, about once a minute), it moves a quarter turn a step); open, it lists them first,
with the candidate each became.
Save reply drafts in Outlook or open a message there to see linked attachments. **My Outlook conversations** on candidate and contact Email
tabs links private threads after the recruiter confirms an exact email match.
**Inbox rules** can move incoming messages to a selected Outlook folder based
on the sender address or words in the subject.
A meeting invitation shows the meeting (time, place, organiser) above the
email with **Accept**, **Tentative** and **Decline** and **Add a note**; once
answered it says "You accepted" with **Change response** (1.247.0, through the
Outlook calendar connection).
See [Outlook Mail setup](mailbox-connections.md#outlook-mail).

Since 1.49.0: Outlook Mail opens where it was left (the folder, the message,
an open draft; kept per person in this browser). **To**, **Cc** and **Bcc**
suggest the people in your own mail as you type part of an address or a name,
most written to first. **Save draft**, **Send now** and **Send later** stay in
view at the bottom of the editor however long the reply, and **Dock right**
puts the editor on the right, below the top bar, so mail can be read beside it
(it opens there again). **Forward ✅ (1.92.0)** works as Outlook's: the
draft opens at once (no form asking who it goes to first) with the cursor in
To, and the message forwarded below the signature, every part of it editable:
cut or change what the earlier emails said before sending. A forward of a long
thread stays editable too (only a draft over 500,000 characters of formatting
is edited in Outlook), and a forward's attachments are listed while Outlook is
still copying them. **The window ✅ (1.86.0)** opens 1200 wide (a little
narrower than a smaller screen) and never scrolls sideways: a signature's
wide banner or table shrinks to the message box, keeping its shape (only as it
is shown: the email goes as it was), and the hints of its buttons keep inside
it. A CV attached from **Candidate details & CVs** opens in the viewer from the
draft's attachments, a Word CV too (from HyPlug's PDF copy of it).

Use **New message** or **Drafts** in Outlook Mail to edit a personal draft or
queue it for immediate or scheduled send. **Scheduled** shows send status,
lets the owner cancel pending delivery, and opens the reviewed draft for edits
or rescheduling. Outlook changes after scheduling require a fresh review.


## Notes without Kind, a call's parts as tabs, coloured circles for contacts and companies

At the owner's ask ("kind dropdown not necessary"; "move full call to under
screening call note, create like a mini tab ... summary, and salary details";
"a circle ... for contacts ... hr or hiring manager ... same for companies"):

- **Add a note** has no *Kind*: a note is a note, and one a call was recorded
  into (*Record call*, offered on every note) is kept as a call. The calls with
  their sections (screening, update, business development, client meeting,
  internal interview) are written on their own pages, as before.
- **Notes and activity** has no *Screening calls* box on top; the reader opens
  on the latest call. A candidate's recorded call is read with small tabs:
  *Summary* (its notes), *Salary details* (the salary given on that call, for
  roles that see salaries, with "Salary updated by this call" when it set the
  profile's) and *Full call* (the whole call as recorded, with its summary and
  its own Delete). The full call is no longer a row of its own: the call's row
  says "+ full call", searching for words only the full call has finds the call
  open on that tab, and a link to the full call (the bell) opens it there. A
  call with a salary given and nothing written is a row of its own. The calls
  list names each call's full call (`transcriptNoteId`).
- The **contacts** list shows each contact's initials in a disc of their role's
  colour (HR, Hiring manager...: the Role chip's colour), and the **companies**
  list each company's in its category's (Signed client, Prospective client,
  Unknown...), as candidates' discs show their status (`ColourDisc`). A
  company's initials skip its legal ending ("Microlink Solutions Berhad" is MS).
