# Leads: one module for Job leads and Lead finder

CV Studio (Main) had two separate tools: **Job Leads** (ads saved from
LinkedIn by its browser add-on, followed up by status) and **Lead Finder**
(job ads found for one candidate's CV). In HyPlug they become one **Leads**
module with one shared list of leads. This page says how it is built and what
comes in which step. What the owner sees is in [features.md](features.md)
(1.5 Job ads puller).

## The page

`#/leads`, with tabs:

- **Job leads** (`#/leads`): the one list. Every lead is here, whatever
  brought it in. Filters: words (in the company, the job or the place, any
  case, part of a word; `%` and `_` are plain letters), the site
  (**All · LinkedIn · JobStreet**: `site=linkedin|jobstreet` on
  `GET /v1/job-leads`, by the ad's host; JobStreet covers SEEK's JobsDB and
  SEEK too), status, **★ My favourites** and **Closed too** (still-listed ads
  only until ticked). Leads come from these two sites only (1.164.0): **Find
  on LinkedIn** (the companion) and **Find on JobStreet** (the internet search,
  JobStreet's ads only: `searchPortals`). With nothing listed it says "No
  leads saved yet", or `None match "<words>"` with **Find "<words>" on
  JobStreet**. Whom a lead was found for is in its side panel, not the list.
  **Folders** (1.167.0): folders of kind `lead` (folders module); the list
  takes `folder=<id>` (`ListLeads`' `in_ids`, from `folders.ItemsOf(Leads)`,
  wired in internal/app), and only real leads of the agency go in
  (`leads.Exist`). A page holds 100 leads; **Show more** reads
  the next (cursor paging on `GET /v1/job-leads`, so nothing drops off the end
  as the 500-row cap did). Clicking a lead's job opens its **side panel**:
  where it came from and the site, posted and first seen dates, status,
  follow-up date and notes (saved together), the star, **Open the ad**,
  **Find HR**, and the ad's text when it was saved. **Find HR** on a row opens
  the same panel at Find HR. **+ Save a lead** saves an ad by hand, with its
  text pasted if wanted.
- **Today** (`#/leads/today`, 1.179.0): the morning lead inbox. See
  "Today: the morning inbox" below. **Lead finder** is folded under it
  (**Find leads for one candidate**), only for those with `leads:manage`,
  `candidates:read` and `documents:read`; `#/leads/finder?candidate=<id>` (the
  candidate page's **Find leads**) opens Today with it open and the candidate
  picked. See below.
- **Clients** (`#/leads/clients`, 1.168.0, for those who may see companies):
  the companies in the client categories chosen (`GET /v1/companies?category=`,
  kept on the device), each followed per person (`lead_follow`: `PUT/DELETE
  /v1/lead-follows/{companyId}`, no limit); **Pull job ads** runs in the
  browser (`clientPull.ts`): for each ticked company (at most 15) LinkedIn's
  number (the one the companies module keeps, else the companion's `companyId`
  from its page, then kept: `companyNumber.ts`, 1.254.9; the number in
  `lead_follow` is no longer used), then its jobs search (`f_C`, no keywords)
  walked as Find on LinkedIn walks one, then `POST .../pulled` keeps the time.
- **Sources** (`#/leads/sources`): the job board feeds and careers pages
  checked every day.

The **Posted** column shows the day the ad was posted; an ad that gives no
posted date shows "seen <day>", the day HyPlug first saw it. Days are the
viewer's own (a lead first seen at 17:00 UTC is the next day in Malaysia).
The tab follows the address, so the top bar's **Leads** opens Job leads from
the Sources tab.

On a phone each lead is a card (company, job, where and when, site, status,
Find HR).

## One ad is one lead

`job_lead.url_key` names the ad (`leads.URLKey`, `adlink.go`):

- a LinkedIn job is `linkedin.com/jobs/view/<id>`, whatever the country host
  (`my.linkedin.com`), the slug (`/jobs/view/hr-manager-at-maju-4012345678`)
  or a jobs search page with `?currentJobId=` (CV Studio's `job_url()` rule).
  It is kept as the plain address `https://www.linkedin.com/jobs/view/<id>/`;
- any other address is its host without `www.`, its path without a closing
  `/`, and its parameters other than tracking ones (`utm_*`, `gh_src`, `trk`,
  `ref`, `src`, `source`, ...), sorted. http and https, and the `#` part, are
  the same ad.

A unique index on `(tenant_id, url_key)` holds it. So:

- saving by hand an ad that is a lead already is refused with
  `JOB_LEAD_EXISTS` (409), naming the lead (`details.existingLeadId`); the
  form offers **Open its lead**;
- `POST /v1/job-leads/capture` (the LinkedIn companion's save, step 4) fills
  in a lead saved already (its text, and a location or posted date it lacked:
  200) or adds a new one (201, origin `linkedin` for a LinkedIn job);
  `POST /v1/job-leads/capture-batch` (Find on LinkedIn's Save selected, up
  to 100 in one transaction) does the same for each job picked, except that
  it never replaces an ad's text and skips a job whose company and title are
  a lead already; `POST /v1/job-leads/known` (up to 500) says which jobs are
  leads already, by key or by company and title;
- a source's new opening whose own ad was saved by hand takes that lead over
  (it becomes the source's opening, closed when no longer listed; how it came
  in stays `manual`). The lead's version goes up and the audit log records
  `job_lead.adopted` with the source, and the check's `lead_source.checked`
  entry counts them (`adopted`). An ad that is another source's lead, or two
  openings at one address, are added without the key;
- only an opening with an address of its own has a key (`Posting.OwnURL`:
  every Greenhouse, Lever, Ashby and SmartRecruiters posting, and a careers
  page's JobPosting with its own `url`). An opening shown only on its careers
  page links to the page but names no ad, so it never takes over a lead
  saved by hand at the page's address, and saving the page's address by hand
  is not refused because of it;
- when a source's ad moves to another address (Lever changing a posting's
  `hostedUrl`, say), its lead follows: the next check gives it the new
  address's key (unless another lead has that key), so the new address is
  that lead and the old one is free.

The `leads_unified` migration (00265 on this branch; renumbered above main's
highest when it merges) gave the leads saved before it their key: the
earliest lead of each ad only (copies keep none, so nothing is lost and the
index holds). It does this with the SQL function `job_lead_url_key()`, the
same rule as Go; `TestURLKeyAgreesWithTheDatabase` checks they agree, and
`TestLeadsSavedBeforeGetTheirAdsKey` checks the backfill (it finds the
migration's number from its file name, so renumbering it needs no change).

## Statuses and follow-up

new, **to contact**, contacted, **following up**, became a client, ignored,
and a **follow-up date** (shown under the status, in red once due). CV
Studio's "to contact" and "follow up" were added (a new CHECK in migration
00265) because they are steps of the work; its "won" is "became a client" and
its "closed" is "ignored", which HyPlug had already and which the audit log
and reports know.

## A job made from a lead (1.188.0)

**Create job from this lead** in a lead's panel (for those who add jobs and
change leads: `jobs:create` and `leads:manage`) opens Add job on Jobs filled
in from the lead, for checking: its title, company (the one linked, else the
company on record with its name, else the name is said under Company), place
and the ad's text as the description. Adding the job sends `jobLeadId`: in
the job's transaction the jobs module asks the leads module (through
`internal/app`, the modules never import each other) to link the lead
(`job_lead.job_id`, migration 00296, owned by leads; no foreign key, as for
the lead's company) and mark it as became a client (`job_lead.updated` in the
audit log, ids only). The lead then shows **Job** with a link to it, while the
job exists and the user may see it (titles come from the jobs module). One
lead makes one job: another job from it is refused (`JOB_LEAD_HAS_JOB`, the
job named), and a job refused for its lead is not added.

## Signals and copies (1.170.0)

`job_lead.company_key` and `job_key` (generated by `lead_company_key` and
`lead_job_key`: lower case, punctuation and legal words dropped) say which
leads are one company and one job. `ListLeads` lists one lead per open job
(`one_per_job`, off for a site, folder, source or candidate, and for a status,
favourites or words filter: the copy hidden may be the one that matches) and
`LeadSignals` gives each listed lead its days open, posted again (an earlier
ad of the job closed before this one came), roles open at its company and
its open copies; "your client" is the linked company's category
(`companies.Categories`, a key saying client but not prospect).

## Your candidates on every lead (1.171.0)

Each lead shows how many of your candidates fit its ad ("2 people for this")
and its panel names them, best first, with why. They are found by the
matching module's `ForAd` (the ad's title and text read by meaning, as a
job's possible candidates are, then the ad's words in CVs; never those who
withdrew consent), in the background as the app (`lead_people.find`, 20 leads
a job, asked again every 15 seconds while meaning reads the ad), and the
best 10 are kept in `lead_person`. `POST /v1/job-leads/people` lists them for
the leads on screen and queues those due: never found, found over a week ago,
or whose ad text changed since (`job_lead.people_at`; `people_asked_at` keeps
a lead from being queued twice in ten minutes). Each person sees at most 5,
only those they may see (named through the candidates module, which leaves
out the others), and CV text only with `documents:read`; without
`candidates:read` nothing is asked. Review of 1.171.0: someone who withdrew
consent since is left out when shown (privacy's `WithdrawnAmong`); the
kept rows go with their candidate (a foreign key, so deleting a candidate
for good deletes the part of their CV kept here) and the database shows each
person only the candidates they may see (a restrictive `candidate_scope`
policy, as on `job_lead_match`, 00285); the job ranks each lead in its own
transaction (an outside handler), so no lead is held while others are ranked.

## Pitching candidates to companies that are hiring (1.283.0)

Beside each of a lead's candidates, **Pitch** opens an email to its company,
already written, for a person to read, change and send. HyPlug itself never
writes to a company, and no AI is used.

**Who can be pitched** (`PitchStateOf`, `pitch_rules.go`, pure; what is known
of them comes from the other modules through `leads.PitchDesk`, wired in
`internal/app/lead_pitches.go`): not someone who works there now, is or was on
one of the company's jobs in HyPlug (it has seen them), is placed (marked so,
or still where the agency placed them), is not looking, withdrew consent, or
was pitched to the company: for this ad ever, for another in the last 90 days.
Beside such a candidate the reason stands instead of the button. When the company has
this very job open or on hold with the agency (`SameJob`: the same title,
whatever is in brackets or after a dash), the lead links to that job instead:
its candidates go on it.

**Its company** (`byName`): a lead nobody linked to a company is at the one of
its name in HyPlug, legal words aside, unless their LinkedIn pages say they are
two (`samePage`). So it is wherever a lead is shown, not only for pitches: a
client's lead links to the client, and its follow-up can go to a contact of
theirs. It is worked out each time and not kept on the lead.

**The email** (`GET /v1/job-leads/{id}/pitch-draft?candidateId=`, `PitchDraft`):
the role and place of the ad, then what is known of the candidate: their
current role, the skills the ad asks for, where they live and their notice.
Never their name, employer (nor a title or skill that names it), contact
details or pay. It opens in the email composer to the company's contact (HR
first); with none, **Find HR**, or the message to copy and **I sent it**. No
CV goes with it unless the sender attaches one (a blind one, say).

**Sent**: `POST /v1/job-leads/{id}/pitches` keeps who pitched whom and when
(`lead_pitch`, 00374; `job_lead.pitched` in the audit log, ids only), marks the
lead contacted when nobody had written yet (so its follow-ups start), and puts
it in the sender's Archive for the day. **Create job from this lead** then
offers to put those pitched on the job.

**Who is told**: the worker's hourly upkeep finds the candidates of every
agency's fresh leads (first seen within 7 days, not contacted; at most 60 an
hour, again a day later) without anybody opening Leads. Of each lead with
someone who fits it well and can be pitched, **one** person is told, once: the
company's owner in HyPlug, else the best candidate's recruiter, else who saved
the lead; the first of them who may write to companies and see one of these
candidates. Never of another recruitment agency's ad (`IsAgency`, by its
name). Their Today list shows it for 14 days (**Worth a pitch**), clients
first, one ad of a company and three companies at a time (the next comes
once one is done, put off or has nobody left), checked again each time it is
read, and not while the company was written to in the last four days.

**"Who can I pitch Dana to?"** (Bola, `HiringFor`, `pitches_where.go`): the
open leads first seen in the last 30 days, those with a title like the
candidate's first (at most 120), are each compared with that one candidate by
meaning (`matching.AdsFor`), whoever fits the ad better; those they fit well
and can be pitched for are given, one a company, clients first, at most five,
with the companies they were pitched to lately. Ads or a candidate meaning has
not read yet are said so, never "none".

## Today: the morning inbox (1.179.0)

`GET /v1/job-leads/inbox` (`leads:read`) weighs the open leads still `new`
(one per job, as the list) first seen in the last 7 days (the newest 300, the
partial index `job_lead_inbox_idx`) and returns the best 10, and how many more
there are. The order (`inbox_rules.go`, pure): a client's (40), posted again
(30), the company's other open roles (10 each, at most 30), the caller's
candidates who fit it (12 each, at most 36: `lead_person`, whose policy
counts only those the caller may see), posted today to 3 days ago (20) or
within a week (10), or open over 30 days (15, unless posted again); equal
weights, the newest first. Each reason is said in words, the strongest first
(`why`); the web leaves out the candidates' reason when it names them. Candidates count only for those who may read them (1.180.1), and every fresh lead weighed has its candidates found in the background (they count from the next opening). Open days are counted in the server's time zone. With more than 300 fresh leads the count says at least (`atLeast`). A lead
leaves Today once it has a status (**To contact**, **Not for us** = ignored),
closes, or is over a week old.

**The morning search** (`lead_morning_setting`, `lead_morning`, 00286): when a
person with `leads:manage` turns it on (`PUT /v1/job-leads/inbox/setting`:
on or off, and where, default Malaysia), JobStreet is searched once a day for
the titles of the newest open jobs (at most 4, each once: the jobs module's
`Open`, through `internal/app`), one search per title through the company's
provider and counted against its monthly cap. It is held after a restore, as a Job leads search is (`jobqueue.Outbound`). It says `unavailable` when the month's searches are used up. It has no schedule of its own:
the inbox says `due` when it has not run today (the server's time zone), and
the page starts it (`POST /v1/job-leads/inbox/morning-search`, once a day;
again returns today's) when someone who manages leads opens Today. The job
(`lead_morning.search`, an outside handler) makes a lead (origin `web`) of each
JobStreet ad kept (at most 40) that is not one already, and keeps what was
found and added; a job that died marks the day failed. `unavailable` says why
it cannot run: internet search not set up (the provider only: keys are read by
the job), or no open jobs (`LEAD_MORNING_OFF` when started). Days are kept 30.

## Follow-ups that run themselves (1.180.0)

Marking a lead **contacted** (from any other status) keeps when
(`job_lead.contacted_at`, 00287), starts its follow-ups again (`nudges` = 0)
and sets its follow-up day four days on, unless a day was chosen in the same
change or one was set already (`FirstFollowUp`, `followups_rules.go`).
`GET /v1/job-leads/follow-ups` (`leads:read`) lists the open leads being
followed up (contacted or follow-up) whose day has come, the oldest first (at
most 100; a closed ad drops off), each with a drafted note: the role, the
company and place, and how many of the caller's candidates fit it (never who,
nothing about pay), worded for the first, second and last follow-up. Leads ›
Today shows them first (**Follow-ups due**): the note can be changed, sent
by email to one of the company's contacts (a `mailto:` link) or copied (for
LinkedIn); **Sent** (`POST /v1/job-leads/{id}/nudges`, `leads:manage`) sets
the status to follow-up, counts it, and sets the next four days on (none
after the third); **In 2 days** and **Stop** change the follow-up day. The
dashboard's Today list has a row for each (1.191.0), with the same Sent,
In 2 days and Stop, on the list of whoever follows the lead up (1.196.4):
`job_lead.followed_by` (00308), set to whoever marks it contacted or
following up or sends a follow-up (someone covering for a colleague takes it
on by sending one from Leads › Today), or edits a lead followed up by nobody.
Leads followed up before it got whoever last did one of these (the audit
log), else whoever saved the lead, while they are a user of the company;
otherwise nobody, until someone sends the next or edits the lead.

## Deleting a lead (1.181.0)

`DELETE /v1/job-leads/{id}` (`leads:manage`): whoever saved the lead
(`job_lead.created_by`, shown as `savedBy`) may delete it; another person's,
or one a source or the morning search brought in (`system`), only someone
with `leads.any:delete` (owners and admins). It goes for good with its ad's
text, matches, candidates and favourites (cascades); a folder's item for it is
removed from every folder (1.182.1). The same job's open copies on other sites
(listed with it) go too when the caller may delete them; those they may not
(another person's, or a source's) stay, and the answer says how many (`kept`). A source's opening still
listed comes back at its next check.
The lead's side panel shows **Delete** (asked first) to those who may.

## Where a lead came from

`origin`: `feed` (a source), `manual` (saved by hand), `linkedin` (read by the
companion), `web` (an internet result picked in Job leads or Lead finder,
step 3: "Internet search"), `finder` (picked from a Lead finder run, step 2;
saving one of the company's own leads never copies a lead, so none has it
today; whom a lead was found for is in its side panel, "Found for"). A LinkedIn ad saved by hand before the companion read it
keeps `manual` (how it came in stays), so it is under "Saved by hand", not
"LinkedIn companion". `portal` (the
site: LinkedIn, JobStreet, JobsDB, Indeed, Glassdoor, Hiredly, Foundit,
MyCareersFuture, Kalibrr, Greenhouse, Lever, Ashby, SmartRecruiters, Workday,
a careers page, other) is worked out from the source or the address when the
lead is read (`leads.Portal`), not stored, so it never goes stale.

## The ad's text

`job_lead_evidence` keeps an ad's text: from a source that gives it (Lever's
and Ashby's plain text, a careers page's JobPosting description; Greenhouse's
list leaves it out), pasted when saving by hand, or sent by the companion. It
is tidied to plain text (one blank line between paragraphs, so headings stand
apart) and cut at 16,000 characters, with `truncated` set when the ad was
longer (CV Studio kept 20,000). It is only on `GET /v1/job-leads/{id}`, never
in the list.

A source's daily check saves an ad's text only when the lead has none yet: it
never rewrites the text saved before (the companion's is often fuller), so
**Saved** in the panel is when that text was saved, not the last check. A
capture or a save by hand replaces the text, and only when it differs.

A capture that adds nothing to a lead saved already (the same location and
posted date, or none) leaves the lead's version as it was, so a panel open on
that lead can still save.

## Lead finder (step 2)

CV Studio's Lead Finder searched the internet for one CV. Step 2 brings over
its rules and looks through the company's **own open leads** (no cost); step
3 adds the internet, when the company has chosen a search provider (below).

**A run** (`lead_run`, migration 00266; `POST /v1/lead-finder/runs`, 202)
holds what was asked (`LeadRunInput`: candidate, CV, target role, extra
titles (the AI's, step 5), notes, industry, places, sites, how many results,
filters), its status (queued → running → done or failed), the role and titles
looked for, warnings, the provider and how many internet searches it made, and
how many leads were looked at and kept. Checks when it starts:

- the caller needs `candidates:read` and `documents:read` as well as
  `leads:manage` (`FORBIDDEN`), and must see the candidate (`NOT_FOUND`);
- the CV must be that candidate's (another candidate's is `NOT_FOUND`), one
  they sent (not formatted), read, with text, and not in the bin
  (`LEAD_CV_NOT_READABLE`, 422). The documents module answers through
  `documents.CVForLeads`, passed in as the `leads.CVs` interface;
- one run or Job leads internet search going at a time per user
  (`LEAD_RUN_BUSY`, 409, `details.runId` or `details.searchId`; held by
  unique partial indexes too, and by a lock per user, `LockGoing`, taken
  before the check, so a run and a search started at once never both start).

The notes have amounts of money taken out (`redact.WithoutMoney`) before they
are stored; the audit entry (`lead_run.created`) names the candidate, CV,
role, places and sites, never the notes or CV text.

**The search** is the core-queue job `lead_run.search` (Go), run with no
transaction open (`OutsideJobHandlers`): a short transaction marks the run
running and reads what it needs, the internet is searched with none open,
and another keeps the results. It reads the CV again (it may have been
binned meanwhile), takes pay out (`redact.WithoutSalary`), and:

1. **the role** (`ResolveRole`, `finder_titles.go`): the target role typed in,
   unless its role family (14 of CV Studio's: data, software, HR, finance,
   sales, ...) does not suit the CV's; then the CV's own role, with the
   warning shown on the run. No target role: from the CV, the notes and the
   industry;
2. **the titles** (`TitleAngles`): the role, the titles ticked from the AI's
   suggestions (step 5), its seniority variants and the family's titles, up
   to 40;
3. **the leads**: the open leads not ignored (and not ignored for this
   candidate before), on the chosen sites (`FinderPortal`,
   `finder_urls.go`), in the chosen places (`Placed`: from the lead's location, or
   its ad's host when the location names no place ("Riyadh, Saudi Arabia" on
   `my.jobstreet.com` is not in Malaysia), and place names, never short codes, in its title; the ad's
   text never places it, since "Job ID" or "?id=" is not Indonesia and "our
   Singapore HQ" is not a job there. Malaysia includes every state and the
   main cities; any other country is placed by its names ("KSA", "Türkiye"),
   its main cities ("Riyadh", "Jeddah", "Doha") as whole words, or its own
   site (`sa.linkedin.com`, `.com.sa`): `platform/country`, whose
   `places.go` says which city is where, and `read.go` how a place is read: one
   ending in an American state or a Canadian province is there only ("Dublin, OH"
   is not in Ireland; "Perth, WA" is in Australia). APAC is Asia-Pacific (South-East Asia's countries and places,
   Hong Kong, Japan, India, China, Australia, Korea, Taiwan, New Zealand, ...,
   as whole words: "Indianapolis" is not India), not anywhere: HyPlug weighs
   its own leads from boards all over the world, where CV Studio's web search
   was already narrowed to the region. A remote ad counts when its opening
   lines name the country asked for, or APAC / South-East Asia for a region
   that is in it), whose title matches
   (`MatchesTitles`, broad words such as "manager" or "business" do not
   count alone), not ruled out by the filters (`finder_filters.go`: words to
   exclude as whole words in the title, company, location and first 600
   characters of the text, so "intern" does not drop "International" and a
   word deep in the ad does not drop it, CV Studio's "safe hard filters only";
   companies to exclude in the company's name only);
4. **search relevance** (`Weigh`, `finder_relevance.go`): title 30 to 50, a
   direct ad +10, place +5 to +10, posted recently +4 to +10, must-have words
   up to +15, seniority, work setup, employment type and a preferred company
   a few points each, at most 100, with why in words. It is labelled
   **Search relevance** everywhere: it is not a reading of the CV against the
   ad (a meaning-model fit is for later);
5. the best 20, 40 or 60, shared fairly between the sites
   (`BalancePortals`), go into `job_lead_match` (run, lead, candidate, rank,
   relevance, why).

6. with internet search on, **the internet** (`runFinder`, `finder_jobs.go`):
   `WebQueries` and `QueryBudget` (`finder_query.go`, CV Studio's queries:
   the role on each site in the first place, then in the second and third,
   then the other titles; places after the third count only for the
   company's own leads, which the form says; at most 5 / 8 / 12 for quick / standard / thorough,
   5 / 7 / 8 results each), stopping early once the run's 20 / 40 / 60 ads
   are in; the ads kept are weighed by the same `Weigh` and kept on the run as
   `lead_web_result` rows (leads they are already, by address or by company
   and title, are left out: the run lists those as its own results).

**Results stay on the run.** `POST .../web-saves` (`resultIds`) makes each
picked internet result a lead (`origin` web; the lead it is already, if the
same ad was saved meanwhile) and saves it for the candidate (a
`job_lead_match` row after the run's own, rank 1000 and up), audited as
`job_lead.created` and `job_lead.found_for`. `POST .../saves` marks picked results saved
(`saved_at`, `saved_by`): that is what puts a lead in Job leads as **Found
for** the candidate (`JobLead.foundFor`, from `job_lead_match` rows saved,
with row-level security on the candidate, so a viewer who cannot see a
candidate never sees their name). Saving does not copy the lead: two
candidates' runs saving the same lead make one lead found for both, and
saving twice changes nothing. Each newly saved result is audited
(`job_lead.found_for`). `POST .../ignores` (`ignored: true|false`) ignores a
result for that candidate: their later runs skip it, and each of their runs
shows it ignored; taking it back (`ignored: false`) takes it back in all their
runs. The lead's own status is untouched (`lead_run.results_ignored`). A lead is saved for a candidate or
ignored for them, never both: ignoring a saved result unsaves it in all their
runs (`job_lead.found_for_removed`), and saving one takes back an ignore.

**Found for in Job leads**: `GET /v1/job-leads?candidateId=` lists only the
leads saved for that candidate (the filter beside the others, a candidate
searched by name, for those with `candidates:read`); the match's row-level
security means a caller who may not see the candidate gets none.

**Who sees runs**: `lead_run` and `job_lead_match` have tenant row-level
security that also needs `leads:read` and `candidates:read`, and a
restrictive policy `app_sees_candidate(candidate_id)`, so a recruiter who
sees only their own candidates sees only runs for them. A run whose candidate
is in the Bin is not listed or opened (as Found for leaves them out) until the
candidate is put back. Runs follow a merged
candidate (`MoveCandidate`): all of them, through the SQL function
`app_move_candidate_lead_finder` (security definer, only with
`candidates:merge`), since a role may merge without seeing Lead finder and
the rows it could not see would otherwise be deleted with the duplicate. A
job that dies marks its run failed (`searchDied`), so its user can start
another. A CV in the bin is hidden, so a run for it is refused as not found.

**Not in step 2**: **Email HR with this CV** (sending a candidate's CV to a
company that is not a client is a disclosure under Malaysia's and
Singapore's PDPA: it needs the candidate's recorded agreement to be marketed,
the formatted or blind CV attached rather than the original, and a
`lead.cv_sent` audit entry; left for later rather than done without those
safeguards). Also not built yet, from CV Studio's finder: sorting the
results (they come best first), the "fresh" toggle (the "posted in the last
14 days" number is shown instead) and CSV export; "Use AI to review search
results when no ads are found" was left out of the AI step (5): a second paid
AI call that only re-reads ads the rules already rejected. Leads saved by hand
without a link have no site, so they fall under **Other sites**, which is off
by default: tick it to have Lead finder look at them.

## Internet search (step 3)

**The setting** (Settings › Integrations, `GET` / `PUT
/v1/lead-search/settings`; reading needs `leads:read`, changing
`integrations:manage`): **Off**, **Free** (no key, no cost, no scraping:
HyPlug's own leads only, the same as Off for searching the internet),
**Tavily**, **Brave Search**, **SerpAPI** (Google Jobs first, which names the
employer and links its own page; Google's results when it finds none) or
**Serper**, each with the company's own API key, and a **monthly cap** on
searches (200 by default). The page says each one's free tier, shows "X of Y
searches used this month", and **Test** makes one search (counted).

- **Keys** (`lead_search_key`, migration 00274) are sealed with
  `HP_AI_KEYS_SECRET` (AES-256-GCM, `platform/sealbox`, shared with the AI
  provider keys; the associated data names the company and the provider, so a
  sealed key cannot be moved to another). Only the last four characters are
  ever shown (`…WXYZ`); a server without the secret refuses keys
  (`LEAD_SEARCH_KEYS_NOT_SET_UP`). Row-level security keeps the rows to
  `integrations:manage`; the search jobs read them as the system. Keys are
  never logged, audited (only `keyChanged`) or sent back, and a provider's
  failure is said in words that never hold the key or the address (SerpAPI
  takes the key in its address). **Remove key** turns search off if it was
  the one in use.
- **The cap** (`lead_search_usage`, one row a month in the company's time
  zone): each query is counted before it is made, by one conditional upsert
  in a transaction of its own (`UseSearch`), so two searches at once never go
  over it. At the cap a new search is refused (`LEAD_SEARCH_LIMIT_REACHED`,
  429) and a search already going stops with a warning. SerpAPI's fall back
  to Google's results is a second paid search: it is counted (`Again`)
  before it is made, and not made at the cap.
- **Calls**: 16 seconds each, at most 2.5 minutes a search; a failed query
  is a warning ("A search failed: Tavily did not answer in time."), said
  twice at most; a search whose every query failed ends **failed** with the
  reason. A failure every query would meet (the key refused, 401/403; the
  account's searches used up, 402/429: `ProviderError.Fatal`) ends the
  searching at once, so no more searches are counted or sent.
  `LEAD_SEARCH_PROVIDER_FAILED` (502) is the Test's.
- **The provider** a search or run shows is the one it searched with, even
  if the setting changed meanwhile. A run or search marked failed while it
  searched (its job given up) keeps nothing: what it found is rolled back.
- **After a restore**: `lead_search.run` is held with the other outbound
  jobs. A Lead finder run (`lead_run.search`) is not (it also searches the
  company's own leads, and would block its user's next run); while the
  restore's held jobs wait for an owner it searches only the company's own
  leads and says why.
- `HP_LEADS_SEARCH_URL` points every search at a stand-in that answers as
  the providers do (`<url>/<provider>/...`), for trying it without a paid
  key; refused in production. Tests use a local fake server: no test or
  screenshot calls a real provider.

**What is kept** (`KeepWebHits`, `search_results.go`, CV Studio's
`_lead_provider_results_to_leads`): direct job ads only (`IsDirectAd`: a
job site's ad page or a careers page, never a listing, search page, article
or blog), on the sites asked for, each ad once (by `url_key`, and one job of
one company on several sites once: its careers page, else LinkedIn, else
another site's copy, by company and title in any case and spacing); the job and
the company are read from the result's title and words ("Data Engineer at
Maybank", "Axiata is hiring a ...", "Senior Data Engineer - Maybank -
LinkedIn", "Grab | Data Engineer", a careers page's address; no AI is paid
to read them), and the posted day from the provider's date or words ("3
days ago", "Dec 3, 2026"). HyPlug never opens the pages found. A result
without a place is taken to be where its search asked, unless its title
("... Job in Jakarta at ...") says another place, or its site
(`my.jobstreet.com`) another country while neither its title nor its words
name the one asked for (`placeInTitle`, `askedPlace`). Words after an "in" are
a place only when they are nothing else: "Officer in Charge, Kuala Lumpur" and
"Specialist in China Tax" stay whole.

**Job leads › Search the internet** (`POST /v1/lead-searches`, 202,
`leads:manage`; `GET /v1/lead-searches/{id}`; the core-queue job
`lead_search.run`, outside a transaction): a job title or a company, and a
place: any country, JobStreet's own four first (it has no site for the
others: their ads are the ones for work abroad on those four, "Electrical
Engineer Job in Saudi Arabia" on `ph.jobstreet.com`, and the panel says so).
Up to 4 queries (LinkedIn, JobStreet, careers pages, other sites);
results need some of the words typed in their title or company (all of them
score more), the place asked for, and score more when posted in the last 14
days; at most 40, best first, kept 30 days (`lead_search`,
`lead_web_result`). A result that is a lead already (the same ad, or the same
company and job; looked up each time the results are read, so a copy saved
meanwhile counts) shows **Already a lead**. `POST .../saves` (`resultIds`)
makes only the picked ones leads (`origin` web); a picked result whose ad or
company's job is a lead by then is that lead, never a second one. Off or Free: the panel says
an owner or admin chooses a provider in Settings › Integrations.

## AI-suggested titles (step 5)

**Suggest titles with AI** in Lead finder (`POST
/v1/lead-finder/title-suggestions`, 202; `GET .../{id}`): the AI suggests the
titles employers put on ads for the candidate; those ticked are sent with the
run (`titles`) and searched with the role. It is the ai-queue job
`lead_titles.suggest` (Python, `jobs/lead_titles.py`), answered by
`lead_titles.suggested` on the core queue, counted under the AI feature
`lead_finder` (Settings › AI usage: "Lead finder titles"), held after a
restore like the other paid AI jobs. Refused with `LEAD_AI_OFF` (422) when
the company has no AI or this month's allowance is used up.

**Only facts go to the AI** (`ReadCVFacts`, `titles_ai.go`): the role read
from the CV (or typed), job-title lines (never a line with a date, a
company's or a school's name, an address, a link or a phone number; a title
is cut where its employer starts, "Finance Manager, Maybank", "… at Grab",
and only the part that is a title is kept, never "Siti Aminah" of "Siti
Aminah | Senior Accountant"; no title with a word of the candidate's name or
of the name heading the CV), the
skills section, the most years of work said, the seniority, and the places
asked for, with amounts of money taken out first. Never the candidate's
name, contacts, employers or pay, nor the CV's text. The answer is kept
tidy: at most 12 titles and 12 keywords, each once, none that looks like
contact details.

## Favourites

Each user's own (`job_lead_favorite`, row-level security on the user):
`PUT` / `DELETE /v1/job-leads/{id}/favorite`, the star on a row or in the
panel, and the **★ My favourites** filter.

## Steps

| Step | What |
|---|---|
| 1 | The page with tabs, the shared list, origin, one lead per ad, statuses and follow-up, favourites, ad text, the side panel, paging, the capture endpoint. |
| 2 | Lead finder, no cost: search a candidate in HyPlug, pick which of their CVs to read, find matching ads among the company's own leads; results stay on the run and go into Job leads only when picked (Save per row / Save selected). |
| 3 ✅ 1.160.0 | Internet search, chosen per company: Off, Free (HyPlug's own leads only), Tavily, Brave Search, SerpAPI or Serper with the company's key and a monthly cap; Job leads' Search the internet and Lead finder's internet results. |
| 4 ✅ (1.159.0) | LinkedIn jobs through the companion (1.17.0): **Find on LinkedIn** reads a LinkedIn job search page by page in the recruiter's own browser and saves only the jobs picked (`POST /v1/job-leads/capture-batch`, with `POST /v1/job-leads/known` marking those already in Leads); the side panel's **Save this job ad** saves the ad being viewed, one per click (`POST /v1/job-leads/capture`). See LinkedIn jobs below. |
| 5 ✅ 1.160.0 | AI-suggested related titles for Lead finder. |

Not brought over: CV Studio's existing job leads (no import, the owner's
call), its folders and trash, its bulk "Update my clients" and bulk HR scans
(LinkedIn forbids automated access), and its SMTP email check.

HyPlug's server never reads LinkedIn or JobStreet: LinkedIn jobs come only from
what a recruiter's companion reads in their own browser, with their own
LinkedIn sign-in, when they ask.

## LinkedIn jobs (step 4, 1.159.0)

The owner: "job leads are meant to crawl leads from linkedin", as CV
Studio's Job leads does, and "One ad per click", "Save only the ones I
pick". The plan's earlier "no search-page reads" is set aside at the
owner's word; what stays is that nothing runs on HyPlug's server, nothing
runs unasked, and nothing is saved unpicked.

- **Find on LinkedIn** (Job leads, for roles that manage leads; also **Jobs
  at this company on LinkedIn** in a lead's panel when it is linked to a
  company, offered only while no search is open, so it never replaces one
  and its jobs not saved; the search needs that company's LinkedIn page): job keywords, a location, maybe one company, and pages (3,
  at most 15); or **Use a search already open**. The companion (1.17.0 or
  later; an older one is asked to update) opens the search in a background
  tab, kept open, and HyPlug walks it: read, scroll to the end of the page
  (8 scrolls at most), Next, showing "Page 2 of 5, 48 jobs so far" with
  **Stop** (which also stops the lookup of a company's LinkedIn number, done
  only when HyPlug does not keep it, so no search opens after it). A page that moved somewhere else, a sign-in or
  check page, or a page that never loads ends it with the reason, keeping
  the jobs read. The location typed must be the one LinkedIn shows, or the
  start of it ("Kuala Lumpur" for "Kuala Lumpur, Federal Territory of Kuala
  Lumpur, Malaysia"). A run HyPlug leaves (its page reloaded or closed
  mid-run) ends in the companion after 90 seconds without a read, when its
  HyPlug tab closes, or at 10 minutes, so the companion is never left busy.
  Each job is looked up in Leads once a page is read; a lookup that failed
  is asked again at the end of the run.
- The jobs read are a list to pick from, each marked **Already in Leads**
  (the same ad, by its key, or a lead with the same company and job title,
  case and spaces aside; it opens that lead) or **New**, with filters by
  company and title and **Select all** / **Select none** (of the new ones
  shown). **Save selected** saves them in one transaction (100 at most a
  call; the page sends more in turns) as leads from LinkedIn (origin
  `linkedin`), without text (a results card's summary is not the ad), and
  says "Saved 12, 3 already in Leads". The posted day is kept only when
  LinkedIn gives one: its "2 weeks ago" is shown in the list as "about" a
  day, never saved as the day. A batch never replaces an ad's text saved
  before, and skips a job whose company and title are a lead already (or a
  job picked earlier in the same save): company and title are compared with
  case and every kind of space aside, looked up once for the whole save. Each
  lead saved gets its own `job_lead.captured` audit entry (ids and flags
  only, `batch: true`).
- The full ad text: a lead from LinkedIn without it has **Read ad**: open
  the ad on LinkedIn, then Read ad keeps its description (the companion reads
  the tab that is open; it opens nothing). Ads are not read in the
  background during a search. An ad beside a search whose pane has not drawn
  yet is only its results card: the companion waits for it and, if it never
  draws, keeps no text ("the ad has not loaded"), so a card summary never
  replaces an ad's text.
- **Save this job ad** in the companion's side panel, on a LinkedIn job ad:
  one click saves that ad (`POST /v1/job-leads/capture`, with its full
  description) and says **Saved to Leads** or **Already in Leads**, naming
  the job and company HyPlug saved, with **Open in HyPlug**
  (`#/leads?lead=<id>` opens the lead's panel). While LinkedIn moves from
  one ad to the next, the panel names the new ad by its number until its
  title catches up, never by the last ad's title.
- Finding them: **Came from: LinkedIn companion** with the search words
  (company or job, any case, part of a word) lists them; with none yet, the
  page says to use Find on LinkedIn or Save this job ad.
