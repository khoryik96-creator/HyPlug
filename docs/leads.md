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
- **Lead finder**: step 2 (not on the page until it works).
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

The `leads_unified` migration (00264 on this branch; renumbered above main's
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
00264) because they are steps of the work; its "won" is "became a client" and
its "closed" is "ignored", which HyPlug had already and which the audit log
and reports know.

## Where a lead came from

`origin`: `feed` (a source), `manual` (saved by hand), `linkedin` (read by the
companion), `finder` (picked from a Lead finder run, step 2). `portal` (the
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

## Favourites

Each user's own (`job_lead_favorite`, row-level security on the user):
`PUT` / `DELETE /v1/job-leads/{id}/favorite`, the star on a row or in the
panel, and the **★ My favourites** filter.

## Steps

| Step | What |
|---|---|
| 1 (this) | The page with tabs, the shared list, origin, one lead per ad, statuses and follow-up, favourites, ad text, the side panel, paging, the capture endpoint. |
| 2 | Lead finder, no cost: search a candidate in HyPlug, pick which of their CVs to read, find matching ads among the company's own leads; results stay on the run and go into Job leads only when picked (Save per row / Save selected). |
| 3 | Internet search, chosen per company: none (HyPlug's own leads only), Tavily, or others. |
| 4 | The companion saves the LinkedIn ad the recruiter is viewing, one ad per click (no search-page reads, no walking through pages), through `POST /v1/job-leads/capture`. |
| 5 | AI-suggested related titles for Lead finder. |

Not brought over: CV Studio's existing job leads (no import, the owner's
call), its folders and trash, its bulk "Update my clients" and bulk HR scans
(LinkedIn forbids automated access), and its SMTP email check.

HyPlug's server never reads LinkedIn or JobStreet: LinkedIn ads come only from
what a recruiter's companion reads in their own browser, one page per click.
