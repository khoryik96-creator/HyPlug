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
  brought it in. Filters: words, status, where it came from, still listed or
  closed, and **★ My favourites**. A page holds 100 leads; **Show more** reads
  the next (cursor paging on `GET /v1/job-leads`, so nothing drops off the end
  as the 500-row cap did). Clicking a lead's job opens its **side panel**:
  where it came from and the site, posted and first seen dates, status,
  follow-up date and notes (saved together), the star, **Open the ad**,
  **Find HR**, and the ad's text when it was saved. **Find HR** on a row opens
  the same panel at Find HR. **+ Save a lead** saves an ad by hand, with its
  text pasted if wanted.
- **Lead finder** (`#/leads/finder`, `?candidate=<id>` to start with a
  candidate picked, as the candidate page's **Find leads** does): only for
  those with `leads:manage`, `candidates:read` and `documents:read`. See
  below.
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

## Where a lead came from

`origin`: `feed` (a source), `manual` (saved by hand), `linkedin` (read by the
companion), `finder` (picked from a Lead finder run, step 2; saving a result
never copies a lead, so none has it today and Job leads' "Came from" filter
does not offer it: those leads are under "Found for"). `portal` (the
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
its rules but looks only through the company's **own open leads** (no cost);
internet search is step 3.

**A run** (`lead_run`, migration 00266; `POST /v1/lead-finder/runs`, 202)
holds what was asked (`LeadRunInput`: candidate, CV, target role, notes,
industry, places, sites, how many results, filters), its status (queued,
done, failed: the search runs in one transaction, so there is no "running"
to show until internet search, outside it, comes in step 3), the role and titles looked for, a warning, and how
many leads were looked at and kept. Checks when it starts:

- the caller needs `candidates:read` and `documents:read` as well as
  `leads:manage` (`FORBIDDEN`), and must see the candidate (`NOT_FOUND`);
- the CV must be that candidate's (another candidate's is `NOT_FOUND`), one
  they sent (not formatted), read, with text, and not in the bin
  (`LEAD_CV_NOT_READABLE`, 422). The documents module answers through
  `documents.CVForLeads`, passed in as the `leads.CVs` interface;
- one run going at a time per user (`LEAD_RUN_BUSY`, 409, `details.runId`;
  held by a unique partial index too).

The notes have amounts of money taken out (`redact.WithoutMoney`) before they
are stored; the audit entry (`lead_run.created`) names the candidate, CV,
role, places and sites, never the notes or CV text.

**The search** is the core-queue job `lead_run.search` (Go). It reads the CV
again (it may have been binned meanwhile), takes pay out
(`redact.WithoutSalary`), and:

1. **the role** (`ResolveRole`, `finder_titles.go`): the target role typed in,
   unless its role family (14 of CV Studio's: data, software, HR, finance,
   sales, ...) does not suit the CV's; then the CV's own role, with the
   warning shown on the run. No target role: from the CV, the notes and the
   industry;
2. **the titles** (`TitleAngles`): the role, its seniority variants and the
   family's titles, up to 40;
3. **the leads**: the open leads not ignored (and not ignored for this
   candidate before), on the chosen sites (`FinderPortal`,
   `finder_urls.go`), in the chosen places (`Placed`: from the lead's location and
   its ad's host, and place names, never short codes, in its title; the ad's
   text never places it, since "Job ID" or "?id=" is not Indonesia and "our
   Singapore HQ" is not a job there. Malaysia includes every state and the
   main cities. APAC is Asia-Pacific (South-East Asia's countries and places,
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

`WebQueries` and `QueryBudget` (`finder_query.go`) build CV Studio's internet
search queries; nothing uses them until step 3.

**Results stay on the run.** `POST .../saves` marks picked results saved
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
safeguards); internet search (step 3);
AI titles (step 5). Also not built yet, from CV Studio's finder: sorting the
results (they come best first), the "fresh" toggle (the "posted in the last
14 days" number is shown instead) and CSV export; "Use AI to review search
results when no ads are found" moves to the AI step (5). Leads saved by hand
without a link have no site, so they fall under **Other sites**, which is off
by default: tick it to have Lead finder look at them.

## Favourites

Each user's own (`job_lead_favorite`, row-level security on the user):
`PUT` / `DELETE /v1/job-leads/{id}/favorite`, the star on a row or in the
panel, and the **★ My favourites** filter.

## Steps

| Step | What |
|---|---|
| 1 | The page with tabs, the shared list, origin, one lead per ad, statuses and follow-up, favourites, ad text, the side panel, paging, the capture endpoint. |
| 2 (this) | Lead finder, no cost: search a candidate in HyPlug, pick which of their CVs to read, find matching ads among the company's own leads; results stay on the run and go into Job leads only when picked (Save per row / Save selected). |
| 3 | Internet search, chosen per company: none (HyPlug's own leads only), Tavily, or others. |
| 4 ✅ (1.160.0) | LinkedIn jobs through the companion (1.17.0): **Find on LinkedIn** reads a LinkedIn job search page by page in the recruiter's own browser and saves only the jobs picked (`POST /v1/job-leads/capture-batch`, with `POST /v1/job-leads/known` marking those already in Leads); the side panel's **Save this job ad** saves the ad being viewed, one per click (`POST /v1/job-leads/capture`). See LinkedIn jobs below. |
| 5 | AI-suggested related titles for Lead finder. |

Not brought over: CV Studio's existing job leads (no import, the owner's
call), its folders and trash, its bulk "Update my clients" and bulk HR scans
(LinkedIn forbids automated access), and its SMTP email check.

HyPlug's server never reads LinkedIn or JobStreet: LinkedIn jobs come only from
what a recruiter's companion reads in their own browser, with their own
LinkedIn sign-in, when they ask.

## LinkedIn jobs (step 4, 1.160.0)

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
  **Stop** (which also stops the lookup of a company's LinkedIn number, so
  no search opens after it). A page that moved somewhere else, a sign-in or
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
