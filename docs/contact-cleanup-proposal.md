# Cleaning up migrated contacts and candidates: proposal (draft, nothing built yet)

Status: **idea, for the owner to revisit.** Names in examples (Daniel Tan,
Maju Foods, Sinar Logistik) are made up. Related:
[Bola proposal](bola-proposal.md), section 7 (spotting contacts who moved).

## The problem

About **30,000 contacts** come over from JobAdder. Many emails are outdated,
names and companies are tagged wrongly, and much of it is irrelevant. Bring
it all in as live records and HyPlug starts life as "a pond full of dead
fish": searches full of noise, automations emailing dead addresses, a
mailbox reputation damaged by bounces, and recruiters who stop trusting the
data.

**Goal:** only clean, useful contacts become live in HyPlug. Everything else
is kept, searchable, out of the way, and either fixed, followed to where the
person went, or deleted on schedule.

## What HyPlug already has

- **The JobAdder archive (1.196.0).** Every JobAdder record is kept exactly as
  extracted, outside the live data. Candidates already stay in the archive
  until someone presses **Bring into HyPlug**, so they are pulled in when
  needed, not pushed in all at once.
- **But companies and contacts are made live straight away** (part 2 of the
  import): a contact is matched by email or by name at the same company, and
  otherwise created, its email marked "not checked yet". **This is where the
  dead fish would get in**, and the main thing this proposal changes.
- `-dry-run`: the whole import run and rolled back, printing counts.
- **Email check** on every email (format, whether the domain takes mail,
  shared `hr@` or disposable addresses): free and instant.
- **Email verifier** (`contact.check_mailbox`): asks the mail server whether
  the mailbox exists, without sending an email. Free, but slow (two at a
  time, one per domain) and often answered "not confirmed" when the
  server's network blocks port 25.
- **Real bounces** from Microsoft 365 mailboxes, the **duplicate check**, the
  **Bin** (30 days, then deleted for good), and **Employment check** (drop a
  LinkedIn PDF).

## The plan in one line

**Triage before import, not clean-up after.** Score every contact, sort it
into one of four buckets, and only let the good ones in.

## Step 1. A health score for every contact (free, automatic)

Worked out from the archive with plain rules, no AI and no emails sent:

| Signal | Good sign | Bad sign |
|---|---|---|
| Last activity in JobAdder (notes, jobs, placements, emails) | in the last 2–3 years | nothing for 5+ years |
| History with you | jobs, placements, a client you billed | none |
| Email format and domain | valid, domain takes mail | invalid, domain gone (no mail server) |
| Email type | a person's work address | `hr@`/`info@`, disposable, blank |
| Email domain vs company | matches the company's website | different company's domain (mis-tagged or moved) |
| Name | a real first and last name | blank, "test", all one word, a job title or company in the name |
| Company | has a website, other contacts, recent job ads | no website, a duplicate spelling, only one dead contact |
| Duplicates | one record | the same person two or three times |

A domain that no longer takes mail is worth a lot: it often means the
**whole company** closed or renamed, so all its contacts move together.

## Step 2. Four buckets

| Bucket | Rule of thumb | What happens |
|---|---|---|
| **Keep** | recent activity or history with you, email looks fine | made live in HyPlug |
| **Check** | older but nothing says dead | made live, tagged "Check", email verified in the background |
| **Moved?** | email or domain dead, or mis-matched domain, **but** worth having (placements, a client, a senior title) | goes to a "May have moved" queue to find where they went |
| **Dead** | no activity 5+ years, no history with you, email or domain dead | **not** made live; stays in the archive, searchable, can be brought in with one click |

The thresholds (2 years, 5 years and so on) are settings the owner picks
after seeing the dry-run report (step 6).

## Step 3. Fixing wrong names and companies

Rules first, reviewed by a person; no guessing written straight into data.

- **Names:** split "Daniel Tan - HR Manager" into name and job title;
  "TAN, DANIEL" → "Daniel Tan"; titles (Mr, Puan, Dato') kept apart; a name
  that is really an email or a company flagged.
- **Companies:** one spelling per company ("Maju Foods Sdn Bhd", "Maju Foods
  Sdn. Bhd.", "MAJU FOODS" → one), grouped by website domain first, then by
  name; contacts follow the company they are merged into.
- **Contact at the wrong company:** if the email domain belongs to another
  company HyPlug knows, suggest moving them there (or flag "May have moved").
- **Duplicates:** same email, or same name at the same company → a merge
  suggestion through the existing duplicate check, never an automatic merge.
- **A clean-up desk:** one screen listing every suggested fix in groups ("142
  company spellings to merge", "380 names to split"), with **Accept all**,
  per-row accept, and undo. The AI is used only for unclear cases, under
  the same privacy rules as everything else (no salary, the chosen AI
  provider).

## Step 4. Find where the valuable "Moved?" people went

Use the no-crawler methods from the [Bola proposal, section 7](bola-proposal.md#7-spotting-contacts-who-moved-without-crawling-linkedin),
**only for the Moved? bucket**, most valuable first:

1. Free: auto-replies and LinkedIn notification emails already in the
   recruiters' inboxes, CVs and applications from the same person, Bursa
   filings for senior people at listed companies.
2. Paid, small: Apollo re-checks (credits) for contacts tied to placements
   or active clients.
3. Manual: the recruiter drops the LinkedIn PDF (Employment check).

Each one found becomes a warm lead: "Daniel Tan, who hired from you at Maju
Foods, is now at Sinar Logistik."

## Step 5. Verify emails without hurting your mailbox

- **Never test old addresses by sending a mass email.** Sending to thousands
  of old addresses gives a high bounce rate, and Microsoft 365 and Google
  then start blocking or junking the agency's real emails.
- Use the **email verifier** in the background on Keep and Check (it sends
  no email). For 30,000 contacts it takes a day or more, and many answers
  will be "not confirmed" when port 25 is blocked.
- If that leaves too many unknowns: a **paid bulk email-checking service**
  (charged per address) for those only. Price it before deciding.
- After cleaning, any outreach goes out **in small batches** to checked
  addresses only; its bounces and auto-replies feed step 4.

## Step 6. Do it in this order

1. **Dry-run health report** (before the real import): counts per bucket,
   top problems (dead domains, duplicates, bad names), the worst companies.
   The owner picks the thresholds.
2. **Import with triage:** Keep and Check become live; Moved? goes to the
   queue; Dead stays in the archive only.
3. **Clean-up desk:** names, companies, duplicates.
4. **Moved? queue**, most valuable first.
5. **Background email verification** on Keep and Check.
6. **Stay clean** (below).

## Step 7. Keep it from filling up again

- A contact not touched for 2 years gets re-checked automatically (email
  verifier), and moves to Check or Moved? when it fails.
- Every bounce, auto-reply or LinkedIn job-change email puts the contact in
  "May have moved" (Bola section 7, part 1).
- The Bola watcher reports data health monthly: how many dead, moved,
  duplicated.
- **Delete on schedule:** PDPA's retention principle says personal data
  should not be kept longer than needed. Archive-only Dead contacts with no
  history can be deleted for good after a period the owner sets (say 2
  years), with a list shown first.

## Decisions needed from the owner

- Thresholds: what counts as "recent" (2 or 3 years) and "dead" (5 years?).
- Dead contacts: keep in the archive (recommended) or delete outright.
- Whether to pay for Apollo re-checks or a bulk email-checking service, and
  how much.
- Whether to run the dry-run health report on a real export first.

---

# Candidates: re-reading imported CVs

## The problem

JobAdder's candidate fields are often wrong: a name that is really the
file name ("Resume Final"), half a name, a name in capitals, an old job
title, the wrong current employer, messy tags. Today, when a JobAdder
person is brought into HyPlug:

- the candidate is made **from JobAdder's fields**, and their résumés are
  added as CVs, which HyPlug's CV reader reads;
- the CV then updates the current job title, employer, industry and
  location, adds skills, and fills empty fields;
- **but the name is kept.** A CV never replaces a name. That protects names a
  recruiter typed, but it also means **a wrong JobAdder name stays wrong.**

## Proposal: read every CV once, compare, then fix (not a blind AI rewrite)

1. **Read all archive CVs in the background, before anyone brings them in.**
   HyPlug's own CV reader works first (rules, on the server, free). The AI
   helps only on CVs the rules can't read. Nobody is made live by this; the
   readings are kept beside the archive record.
2. **Compare each field with JobAdder's and sort it:**

   | Case | Example (made up) | What happens |
   |---|---|---|
   | JobAdder's is empty or junk | "Resume Final", "JobAdder candidate", an email as a name, a single word | **use the CV's**, automatically |
   | The CV's is a fuller version | "Tan Mei" → "Michelle Tan Mei Ling" | **use the CV's**, automatically |
   | Only the style differs | "TAN MEI LING" → "Tan Mei Ling" | **use the CV's**, automatically |
   | Job title, employer, location | the CV is newer than JobAdder's last update | **use the CV's**, automatically (the rules HyPlug already has) |
   | **The names don't match at all** | JobAdder "Daniel Lim", CV "Aina Rahman" | **flag it, change nothing**: usually the wrong CV was attached to the person |
   | A recruiter already changed it in HyPlug | | **never touched** (HyPlug's existing rule) |

3. **Keep the old value.** A replaced name is kept as "also known as", so
   searching the old name still finds them. Every change is audited and
   can be undone.
4. **Tags:** skills and industry come from the CV, using HyPlug's own lists.
   JobAdder's tags are kept as "From JobAdder" labels, never mixed into
   HyPlug's.
5. **One review screen** for the flagged ones, in groups ("212 names that
   don't match their CV", "40 people with two different people's CVs"),
   with Accept and Skip. Each correction also teaches the CV reader
   (1.194.0), so the next readings improve.

## Order

1. **Test 200 people first.** Check by hand how many fixes are right; tune.
2. Then the rest, in the background, rules first.
3. Then the review screen for what was flagged.
4. Their activity score (the contact steps above apply to candidates too)
   decides which ones are worth bringing in at all.

## Cost and privacy

- Rules reading is free. The AI is only needed for CVs the rules can't read.
  Even reading all of them with DeepSeek V4 Flash is roughly tens of US
  dollars for 30,000 CVs at listed prices (more with other providers).
  Price this on the 200-person test.
- A CV holds personal data, and DeepSeek's own API stores data in China. Use
  the AI route chosen for Bola (Bola proposal, section 9). Salary is never
  sent: HyPlug's salary reader uses rules.
- Nothing about a candidate is emailed or triggered by this (imported
  records already never fire automations).

## Decisions needed

- Auto-apply the safe fixes, or review everything at first?
- Read all archive CVs up front, or only when someone is brought in?
- Which AI route for unreadable CVs.

---

# Testing on the real HyPlug: the archive clean-up bundle

The owner prefers to test on the real HyPlug, using the archive as the
holding area. What the archive already does, and what to add:

**Already true (1.196.0):**
- Importing the same JobAdder export again makes **no duplicates in the
  archive**: records are keyed by JobAdder's own ids, so a second run adds
  what is new, updates what changed and leaves the rest.
- A person already brought into HyPlug is not brought in again.
- **Bring into HyPlug** checks the live candidates first (same email or
  LinkedIn, or phone with a name that agrees) and joins that candidate
  instead of making a second one.

**To build (one bundle):**
1. **Archive-only import:** candidates, companies, contacts and jobs all
   wait in the archive; nothing goes live until approved.
2. **"Already in HyPlug" indicator** on the archive list and page, before
   anyone brings them in (e.g. "Already in HyPlug: same email"), with a
   filter: Not in HyPlug yet · Already in HyPlug · Possible match.
3. **JobAdder's own duplicates:** the same person twice in JobAdder (two
   ids) shown as one group, brought in as one candidate.
4. **CV re-read on the archive** (rules first, AI only for hard CVs):
   names, titles and employers fixed as in the plan above, before bringing
   in, so the cleaned values are what come into HyPlug. Cleaner names and
   the CV's email and phone also make the duplicate check find more.
5. **Bulk bring-in** of what passed (safe, because matches join).
6. **Clear the archive** command, so a test that goes wrong can be wiped
   and run again.
