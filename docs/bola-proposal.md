# Bola: proposal and plan (draft, nothing built yet)

Status: **idea, for the owner to revisit.** Nothing here is built. See also
[cleaning up migrated contacts](contact-cleanup-proposal.md). Names
in examples (Aina, Daniel, Mei Ling, Maju Foods, Kopi Hub, Contoh Berhad,
Lumen Bay) are made up.

Contents:

1. [What Bola is](#1-what-bola-is)
2. [Ten signature moves](#2-ten-signature-moves)
3. [Beyond the recruiter](#3-beyond-the-recruiter)
4. [What Bola does day to day](#4-what-bola-does-day-to-day)
5. [Voice commands](#5-voice-commands)
6. [Self-healing: the issue watcher](#6-self-healing-the-issue-watcher)
7. [Spotting contacts who moved, without crawling LinkedIn](#7-spotting-contacts-who-moved-without-crawling-linkedin)
8. [Architecture](#8-architecture)
9. [Feasibility with DeepSeek](#9-feasibility-with-deepseek)
10. [Hard parts](#10-hard-parts)
11. [Plan: build order](#11-plan-build-order)
12. [Decisions needed from the owner](#12-decisions-needed-from-the-owner)
13. [Sources](#13-sources)

---

## 1. What Bola is

Bola (first called "Jarvis") is a personal assistant for each recruiter,
**mainly controlled by voice**. It reads and acts inside HyPlug: pipeline,
emails, calendar, calls, sourcing.

The name works on two levels. It's Malay for "ball", so Bola can literally
be a ball on your screen, and the line writes itself: **"Pass it to Bola."**

### The moment that sells it

You hang up a screening call. Before the phone is down, Bola speaks:

> "Done. Aina's profile is updated: Contoh Berhad, one month notice, wants
> hybrid. Her CV is formatted blind. She fits two of your jobs, Finance
> Manager at Kopi Hub and Head of Finance at Maju Foods. I've drafted her a
> WhatsApp with next steps. Send?"

You say "Send." No typing after a call, ever. That moment is the product.

### Why it's new

Siri chats, Copilot drafts, and ATS chatbots answer FAQs. Bola is different:

- **It acts:** it works inside your pipeline, shows you what it did, and
  every action can be undone.
- **It remembers with proof:** answers come with the audio from the call.
- **It understands rojak** (Malaysian English–Malay code-switching).
- **It never sees money:** HyPlug's own salary reader (rules, not AI) handles
  figures; the AI only writes the words. A selling point for clients and PDPA.

## 2. Ten signature moves

1. **Hang up, it's done.** Bola follows the call and fills fields as they're
   said, and nudges you on screen ("you haven't asked about notice yet"). At
   hang-up: profile filled, CV formatted, summary written, candidate matched
   to jobs, follow-up drafted. Salary is caught by the rules-based salary
   reader, so the AI never hears the numbers.
2. **A ball you can throw.** A glowing ball in the corner of HyPlug. Drop it
   on a candidate to hear everything about them; on an email for a reply
   draft; on a job for a shortlist; on a client for "prep me for this call".
   - **It shows its work:** when it moves Daniel to Shortlisted, you watch the
     ball roll to his card and carry it across.
   - **Colours:** blue listening, purple thinking, orange working, green done
     (the same colour language as the open-records bar).
3. **Undo anything.** "Bola, undo that." Every action sits in a feed with
   one-tap undo. This is what makes people trust it.
4. **Speak your rules.** "From now on, when a client rejects someone, email
   them a kind note the next day." Bola turns it into a real automation card
   (HyPlug's existing WHEN/IF/THEN rules). Confirm once; it runs for good
   with no AI needed each time.
5. **Total recall, with receipts.** "What did Daniel say about relocating?" →
   "On 3 Dec he said he'd move to Penang for the right role. Here it is," and
   it plays those 8 seconds of the call recording.
6. **Bola FM.** A 4-minute personal audio brief for the morning drive:
   today's interviews, who's gone quiet, the deal closest to closing, one
   company to call. Interrupt any time: "call her", "remind me at 3", "skip".
   - **Drive mode:** "Who do I call back?" → "Call Aina" → your phone dials.
     Afterwards: "Bola, log it: keen, one month notice."
7. **Money radar.** Connects dots nobody has time to: "Kopi Hub just posted a
   Head of Finance. You placed their last finance hire, and their HR head
   just moved to Lumen Bay as HR Director. Two openings, drafts ready."
   - Wakes the sleeping database: "12 past candidates just hit 2 years in
     their role. They're likely open to a move."
   - Contact moves come from [section 7](#7-spotting-contacts-who-moved-without-crawling-linkedin).
8. **Missions, not commands.** "Bola, get Aina ready for Maju Foods." Approve
   once, then a checklist runs on screen: blind CV, client summary, client
   link sent, prep call booked, prep pack on WhatsApp.
9. **Speaks rojak.** "Bola, tolong book call with Aina esok pukul tiga, then
   send dia the JD."
10. **Self-healing.** Bola watches HyPlug and the pipeline, records issues,
    emails you and offers the fix: "Mei Ling's Outlook disconnected at 2pm,
    so 3 invites didn't go out. Resend them when she reconnects?"
    (See [section 6](#6-self-healing-the-issue-watcher).)

## 3. Beyond the recruiter

- **Bola for clients:** the client-link shortlist gets an "Ask Bola" box.
  "Who has the most SAP?", "Can no. 2 start in January?", "Book 1 and 3 next
  week", answered only from what you shared.
- **Bola for candidates:** 24/7 on the careers page and booking links, after
  a one-time code: application status, rescheduling, questions about the
  job, using only that candidate's own information.
- **Bola on your phone:** send Bola a voice note from anywhere. Telegram is
  free and quick to set up; WhatsApp needs Meta's Business API.
- **Moonshot: Bola makes calls.** Interview confirmations, availability
  checks, reference-check scheduling, always opening with "Hi, I'm Bola,
  Aisyah's assistant." Biggest time saver, highest risk, so it comes last.

## 4. What Bola does day to day

**Morning ("what needs me today")**
- Interviews today, plus any not confirmed.
- Candidates waiting on client feedback for more than 3 days.
- Client links not answered, offers about to expire, overdue tasks.
- New applicants who fit open jobs; past candidates who fit a job opened
  this week.

**Inbox**
- Reads new email and links each one to the right candidate, contact or job.
- Sorts it: application, client feedback, reschedule request, candidate reply.
- Drafts a reply using what HyPlug knows (stage, interview time, the job).
  You approve or edit before it goes.
- Imports a CV attachment. When a client says "proceed with Aina", it
  suggests moving her stage.

**Scheduling**
- "Set up a call with Aina next Tuesday afternoon": checks Outlook free time,
  offers slots or a booking link, sends the invite once you approve.
- Handles reschedules; reminds the candidate the day before.

**Texts**
- Drafts WhatsApp follow-ups: interview reminders, "still interested?"
  nudges, document requests; one nudge to every candidate gone quiet.
- Two ways to send:
  - **Through the companion (start here):** Bola drafts and opens WhatsApp
    Web filled in; you press Send. Free, no Meta approval, not automatic.
  - **WhatsApp Business API:** fully automatic, but needs Meta business
    verification, pre-approved templates and per-conversation charges.

**Sourcing**
- "Find 10 SAP FICO people in KL with 5+ years": searches your own database
  first, with reasons for each match; then suggests LinkedIn search strings
  or runs Find HR, and shortlists into the job.

**Pipeline housekeeping**
- Candidates stuck in a stage with no next step; no formatted CV before a
  client link; duplicate records; contacts who may have moved company.

**Client and business development**
- A weekly pipeline update email per client.
- Companies posting jobs where you already know someone ("Maju Foods posted
  3 finance roles; you know their HR head"), with an outreach draft.

**After calls**
- The full-call summary (1.203.0) already exists; Bola turns its next steps
  into tasks.

## 5. Voice commands

HyPlug already has most of the voice side:

- **Speech to text:** HyPlug's own Whisper runs on the server (dictation,
  Owl's microphone, spoken emails and notes). Audio never leaves the server.
- **Voice to action:** "spoken email" and "spoken note" already turn speech
  into a drafted email or note. Bola generalises that to every skill.

### How a command flows

```
Hold the Bola key (or click the mic) and speak
   → Whisper on your server writes it out (English, Malay, or mixed)
   → names are matched to your records ("Aina" → Aina Rahman, Finance Manager)
   → the AI picks the skill and inputs (text only, names pseudonymised)
   → read skills answer at once, spoken back and shown on screen
   → action skills read back a summary: "Email Aina: interview moved to
     Thursday 3pm. Send?"  You say "send", "make it 4pm", or "cancel"
```

Examples:
- "What's on today?" → reads out interviews and anything waiting on you.
- "Book a call with Aina Tuesday afternoon" → "2pm or 4pm?" → "4" → invite sent.
- "Remind everyone interviewing tomorrow" → WhatsApp reminders drafted and opened.
- "Any new emails from clients?" → summaries; "reply to Maju Foods saying
  we'll send two CVs Friday" → draft, read-back, send.
- "Move Daniel to shortlisted and add a note: strong SAP, one month notice"
  → done after you confirm.
- "Find me finance managers in KL with SAP" → top matches and why.

### Design points

- **Push-to-talk first:** hold a key or tap the mic, in HyPlug, in the
  companion side panel, and on the phone. An always-on "Hey Bola" wake word
  (run on the device) can come later; it only works while HyPlug is open and
  false-triggers in a noisy office.
- **Speaking back:** start with the browser's built-in voices (free,
  instant; Malay voices vary by device). A better private voice (e.g. Piper
  on the server) later.
- **Confirming by voice:** anything that sends, books or changes something
  is read back and shown as a card. Approval stays until you trust it.
- **Names are the hard part:** Whisper mishears Malay, Chinese and Indian
  names, so Bola matches against your records (like Owl's /find) and asks
  "Aina Rahman or Aina Yusof?" when unsure.
- **Speed:** about 3–6 seconds from end of speech to answer (Whisper 1–3s,
  AI 1–3s, then speech). Fine for commands, not like a phone call.
- **Privacy improves with voice:** audio stays on your server; the AI only
  sees the written text, with names swapped for placeholders.

## 6. Self-healing: the issue watcher

A watcher runs on a schedule and catches two kinds of issue:

- **System issues:** errors people hit (the Problems page already collects
  these), failed background jobs, the AI provider down or near its monthly
  limit, a disconnected Outlook, a failed backup, an outdated companion.
- **Business issues:** an interview tomorrow not confirmed, an offer
  expiring, a placement guarantee ending, a client silent for a week.

Each issue is recorded in a Bola log (beside Problems), shows in the bell,
and is emailed to the owner (HyPlug already has `HP_ALERT_EMAIL`).

**Detection is plain rules, not AI:** reliable, free, and working even when
the AI is off. The AI only writes the plain-English summary of what
happened and what to do.

## 7. Spotting contacts who moved, without crawling LinkedIn

**Problem:** today the companion crawls LinkedIn to see whether a contact
left and where they went. Done often, and by 20 recruiters, it gets
accounts banned. LinkedIn watches each account for robot-like viewing
(many profiles, fast, at regular times), and it acts: Proxycurl, which sold
scraped LinkedIn data, shut down in July 2025 after LinkedIn sued it.

**Answer:** yes, it can be done without a crawler. LinkedIn has no way for
ordinary apps to look up where other people work now, so the signal comes
from three parts, none of which use a recruiter's LinkedIn account. (When
other developers say "no crawler", they most likely mean buying data from
a data company: part 2.)

### Part 1. Free signals from your own email and data (no LinkedIn, no cost)

These tell you someone left, and often where they went.

Already in HyPlug:
- **Bounces:** after an email goes out from a Microsoft 365 mailbox, HyPlug
  reads the "Undeliverable" replies (15 minutes and 2 hours later,
  `email.bounce_scan`) and marks the contact's email as gone.
- **Email checker:** its "bounces" result does the same before sending.
  Automations skip such contacts and the recruiter gets a task.

New, to build:
- **Auto-replies:** "Daniel is no longer with Maju Foods, please contact Mei
  Ling." HyPlug marks Daniel as left and offers Mei Ling as the company's
  new contact.
- **LinkedIn's own emails in the recruiter's Outlook:** "Congratulate Daniel
  on his new role at…", and Sales Navigator job-change alerts if anyone has
  it. This reads your own inbox, not LinkedIn, and it names the new company.
  It only covers the recruiter's connections, and only if their LinkedIn
  email notifications are on.
- **Same person, new address:** Daniel emails you from his new company's
  address; HyPlug matches him by the name and phone in his signature.
- **Replacement ads:** the job ads puller sees Maju Foods advertising
  Daniel's own role. That often means he left.
- **CVs:** Daniel applies or is added as a candidate and his CV shows a new
  employer. HyPlug already matches duplicates by email, phone and LinkedIn
  link.
- **Bursa filings:** listed companies must announce "Change in Principal
  Officer" and "Change in Boardroom", so you can see someone leave one listed
  company and join another. Official, but only senior people at listed
  companies.
- **Check-in emails:** a periodic "still at Maju Foods?" draft; the reply or
  bounce answers it.

Simple rules handle most of this; only unclear auto-replies need the AI.
Limit: HyPlug only reads Microsoft 365 inboxes today. Google and SMTP
mailboxes would need extra work.

### Part 2. Paid data, only for the contacts that matter

Data companies collect job histories and sell them through an API. HyPlug
asks them, never LinkedIn.

- **Apollo**, which HyPlug already connects per recruiter. Its People
  Enrichment API (`POST /api/v1/people/match`, bulk up to 10 per request)
  gives current employer and job history.
  - Re-check only flagged contacts and key ones, e.g. HR contacts at active
    clients once a month; compare with what HyPlug has; report "moved to X".
  - Each check uses Apollo credits.
  - Apollo's own job-change alerts only show inside Apollo's app, so HyPlug
    has to ask and compare itself.
- **Services that alert you:**
  - DataMagnet: register profile links; it sends a signed webhook when the
    job changes. Free for 50 profiles.
  - ContactOut's tracking API also sends alerts.
  - Crustdata, People Data Labs and Coresignal sell data you compare yourself.
- **Caveats:** vendors report their own accuracy, and Malaysian coverage
  varies. Before paying, test on about 50 contacts where you already know
  who moved. A vendor can vanish like Proxycurl did, so HyPlug should be
  able to switch provider.

### Part 3. The recruiter confirms with one click

- A **"May have moved"** tag on the contact shows the evidence: auto-reply,
  LinkedIn email, bounce or Apollo result.
- One click: marks them as left and moves them to the new company (created
  with the 1.201.0 quick add if needed), keeps their history, and links them
  as a lead. Someone who already knows you is now at a new company: the
  warmest kind of lead.
- The existing **Employment check** stays as the manual confirmation: the
  recruiter saves the LinkedIn profile as PDF and drops it in.

### The companion

Stop using it for move checks. If anything stays, it reads only the profile
a recruiter already has open and never browses on its own, and the result is
shared across all 20 recruiters so each contact is looked at once a month at
most. That adds no LinkedIn traffic, but automated reading is still against
LinkedIn's terms.

### What to expect

Without a crawler you won't catch every move, and some show up weeks late
(people update LinkedIn late too). Part 1 catches people you actually email;
part 2 fills the gaps for the contacts that matter.

In Bola this becomes a morning line: "2 of your contacts moved. Daniel left
Maju Foods for a new company, according to his auto-reply. Update him and
draft a hello?"

### Build order for this piece

1. Part 1 inbox signals (auto-replies, LinkedIn emails, new address) plus the
   "May have moved" tag and one-click update. Free, no ban risk.
2. Apollo re-checks on flagged and key contacts.
3. A paid alert service, only if gaps remain, after a 50-contact accuracy test.

## 8. Architecture

```
You: HyPlug · companion (Owl) · voice · phone · email
        │
   Bola in Go: the conversation, your permissions, an approval queue, undo feed
        │  job queue
   AI worker (Python) → the AI decides: "use skill X with these inputs"
        │
   Go runs that skill as you (your permissions, audited):
     ├─ read skills (search, free time, inbox, pipeline): run at once
     └─ action skills (send an email, book, text, move a stage):
        shown as a card, Approve · Edit · Skip, and undoable
   Watchers (Go, on a schedule, rules) → Bola log + bell + email
```

- **Grows out of Owl.** Owl already chats with your AI, reads pages and adds
  CVs. Bola is Owl plus skills, plus voice.
- **The AI never touches data or sends anything itself.** It only proposes;
  Go carries it out with the asking person's permissions, and everything is
  audited, the same rule HyPlug already follows.
- **Approval for anything that leaves HyPlug,** at least at first. Later,
  auto-send for set templates such as interview reminders.
- **Each skill is one small, tested function** around a module that already
  exists (calendar, emails, matching, leads, Find HR, pipeline, automations).
  Skills are added one at a time.
- **Same privacy filters:** salary never reaches the AI; contact details are
  stripped where the AI doesn't need them.

Existing building blocks: Whisper, call recording and full-call summaries,
the salary reader, automations (WHEN/IF/THEN), Today with chasers, booking
links, Outlook calendar and mail, client links, Find HR, Apollo, matching,
market map, the job ads puller, Problems and the alert email.

## 9. Feasibility with DeepSeek

- **Already supported.** DeepSeek is one of HyPlug's AI providers (V4 Flash).
  In the company setting, the retired names `deepseek-chat` and
  `deepseek-reasoner` are switched to V4 Flash automatically. The
  server-wide setting (`HP_AI_MODEL`) is **not** switched, and
  `.env.example` still says `deepseek-chat`, so a server using that would
  fail. **To check separately.**
- **Picking a skill.** DeepSeek supports function calling and JSON mode.
  Bola would have it answer in JSON (skill plus inputs), as the call summary
  does; that works the same with Claude, ChatGPT and Qwen, so the provider
  can be switched.
- **Cost: very low.** A turn is roughly 5,000 tokens in and 300 out. At
  third-party listed V4 Flash prices that's about 0.1 US cent per turn, or
  roughly US$4–5 a month for a busy recruiter. Prices change; check
  DeepSeek's official page.
- **Quality.** Good at picking a skill, drafting short replies in English
  and Malay, and rojak. Weaker than top models at long multi-step plans, so
  each request stays one or two steps, with approval in between.
- **Privacy: the big one.** DeepSeek's API stores data in mainland China,
  and Bola reads email (candidate and client personal data). Under
  Malaysia's PDPA cross-border rules, and with clients who may object, there
  are three routes:
  1. **DeepSeek's API, pseudonymised:** names, emails and phones become
     "[Candidate 1]" before the AI sees them; HyPlug puts them back in the
     draft. Works well for skills and drafts.
  2. **DeepSeek's open model on a server in a region you choose:** HyPlug
     already supports this via the server-wide setting. No data goes to
     China, but GPU hosting likely costs hundreds of dollars a month.
  3. **A mix:** DeepSeek for low-sensitivity skills, another provider for
     the inbox skill.

## 10. Hard parts

- **Live listening during calls:** Whisper runs after the call on the
  server's CPU today. Live needs short chunks and likely a GPU or a faster
  model. Measure on the server first.
- **Misheard names:** match to records and ask "which Aina?" when unsure.
- **Automatic WhatsApp:** needs Meta's Business API; until then Bola drafts
  and you tap Send in WhatsApp Web.
- **LinkedIn:** human-paced only through the companion, no bulk scraping
  (see section 7 for contact moves without it).
- **AI phone calls:** need a phone provider, live voice, disclosure and
  consent.

## 11. Plan: build order

1. **Bola wakes up:** the ball, push-to-talk, read skills ("what's on
   today", "find…", "show me…"), spoken answers, the undo feed, and the
   issue watcher that records problems and emails the owner.
2. **Hang up, it's done:** after the call first, then live listening.
3. **Voice actions with spoken confirmation:** move stage, add note, book a
   call; speak your rules; Bola FM and drive mode.
4. **Inbox by voice, Missions, and rojak tuning;** WhatsApp drafts through
   the companion.
5. **Money radar** (including contact moves from section 7, whose part 1 can
   be built at any time) and **total recall with audio receipts.**
6. **Bola for clients and candidates;** Bola on the phone (Telegram first).
7. **Moonshot: Bola makes calls.**

**Recommendation:** start with "Hang up, it's done" (after the call), with
the ball as its face. It's the demo that makes people say wow, and most of
its parts already exist. Contact-move part 1 is independent, free and
low-risk, so it can run alongside. A visual proposal page with mockups of
the ball, the after-call moment and Bola FM can be made before building.

## 12. Decisions needed from the owner

- **What goes first:** the after-call autopilot, the ball foundation, or
  contact-move part 1 (inbox signals + "May have moved" tag).
- **DeepSeek route:** its API with pseudonymised names, its open model
  self-hosted in a chosen region, or a mix.
- **Approvals:** is approving every message that leaves HyPlug fine to start?
- **Texts:** companion (WhatsApp Web, you press Send) first, or apply for the
  WhatsApp Business API.
- **Paid data for contact moves:** whether to spend Apollo credits on
  re-checks, and whether to trial an alert vendor.

## 13. Sources

DeepSeek:
- [DeepSeek Models & Pricing (official)](https://api-docs.deepseek.com/quick_start/pricing)
- [DeepSeek API pricing 2026 (DEV Community)](https://dev.to/khushi_dubey/deepseek-api-pricing-2026-models-token-costs-and-how-to-optimize-536f)
- [DeepSeek API pricing breakdown (Puter)](https://developer.puter.com/tutorials/deepseek-api-pricing/)
- [DeepSeek V4 API pricing (DEV Community)](https://dev.to/hassann/deepseek-v4-api-pricing-2j8f)
- [DeepSeek API developer's guide (Abstract API)](https://www.abstractapi.com/guides/other/deepseek-api-the-developers-guide)
- [DeepSeek Privacy Policy, Feb 2025](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy-2025-02-14.html)
- [Tom's Hardware on DeepSeek storing data in China](https://www.tomshardware.com/tech-industry/artificial-intelligence/chinese-made-deepseek-ai-model-collects-extensive-user-data-stores-it-on-china-based-servers)
- [VentureBeat: is DeepSeek really sending data to China?](https://venturebeat.com/ai/is-deepseek-really-sending-data-to-china-lets-decode/)
- [NPR on regulators probing DeepSeek](https://npr.org/2025/01/31/nx-s1-5277440/deepseek-data-safety)

Contact moves:
- [Apollo People Enrichment API](https://docs.apollo.io/docs/enrich-people-data)
- Apollo job change alerts: Apollo Knowledge Base (knowledge.apollo.io)
- [DataMagnet job change API](https://datamagnet.co/job-change-api)
- [ContactOut API](https://api.contactout.com)
- Proxycurl's shutdown after LinkedIn's lawsuit: LinkedIn newsroom
  (news.linkedin.com), Social Media Today, StartupHub
- Bursa "Change in Principal Officer" and "Change in Boardroom" examples:
  bursa.listedcompany.com, MarketScreener
- Overviews of job-change data companies: autobound.ai, cufinder.io
