# The AI worker (Python)

`ai/` processes jobs on the `ai` queue: it reads and parses CVs, renders
PDFs, answers the assistant and scores CV vs job fit. It never
touches business tables: it receives a job, does the work, and returns a result
job that the Go worker saves.

```
ai/src/hiringplug_ai/
  worker.py          the loop: claim → validate payload → handler → complete (or fail)
  lane.py            the jobs someone waits for while the AI provider writes, many at once
  dictation_slots.py the worker's slots that read speech, and its speech models made ready
  speech_worker.py   on a server: the program that only reads recorded calls (call_reader.py,
                     what each of its processes does; readers.py, what keeps them alive)
  queue.py           calls the shared SQL job functions; this role can do nothing else
  jobs/              one module per job kind (extract_text.py, parse_cv.py)
  extraction/        reading documents: sniff, pdf, ocr, image, docx_reader, zipsafety, text, limits
  parsing/           reading profile details out of CV text: layout, dates, contacts, history, skills
  providers/         the AI providers behind one interface, their time limits and tries
  dictation/         reading speech into words: the readers, their checks, numbers as figures
  model_files.py     downloads the models' pinned files (setup and the image), trying again when it must
  contracts.py       GENERATED models from contracts/openapi.yaml
```

## Reading CVs (built)

The mechanisms come from **CV Studio**, where they were tuned on real CVs,
rebuilt here as small, separately tested modules.

1. **Identify the file from its bytes**, never from its name or claimed type
   (`sniff.py`). PDF, Word (.docx), old Word (.doc) and pictures of a CV
   (PNG, JPEG, TIFF, BMP, WEBP; `image.py`: turned upright as the camera
   recorded, read in greys, enlarged under 1,600 pixels wide, read turned when
   sideways, with Tesseract). Text files, RTF and OpenDocument text never
   reach the worker: Go reads them at upload (`platform/filekind`), as CV
   Studio accepts them, but following each format (its RTF and ODT readers
   strip markup with a pattern, which leaves font names and joins
   paragraphs).
2. **PDF, page by page** (`pdf.py`):
   - read each page's text layer (pdfplumber; on a page that stores no spaces,
     a gap wider than 0.15 of the letters' size starts a word: extraction/spacing.py);
   - decide per page whether to OCR it. *Unextractable*: the text is glyph
     noise such as `(cid:415)`, control codes or replacement characters, from
     fonts without a Unicode map. *Sparse-visual*: little text, but the page is
     mostly an image (a scan) or dense vector outlines (text turned into shapes);
   - a short page with no visual evidence is **not** OCR'd: short contact or
     skills pages are real, and OCR could damage emails, phone numbers or "C++";
   - OCR only the chosen pages; for each, keep the exact text unless OCR found
     clearly more (at least 1.5× and 10 more letters);
   - **never lose content silently.** Pages OCR could not read become a warning
     on the document ("OCR could not read page 3 ..."); visibly blank pages
     don't count.
3. **OCR** (`ocr.py`): pages are rendered with PDFium at 220 DPI and read by
   Tesseract, with limits on pages (30), pixels, per-page time and total time.
   Each Tesseract runs one thread (`OMP_THREAD_LIMIT=1` unless the server sets
   it): the worker reads several files at once, and Tesseracts each using every
   core starved one another (three receipt photos: 90 seconds together, 0.3 s
   each this way).
   PDFium has a program of its own for each page (`pdfium.py`): two threads in
   it at once end the whole process, and a page with 30 see-through shapes over
   one another keeps it for 40 seconds. A page not drawn by then is left out
   like one that cannot be read, the others are kept, and no other job waits.
   The check of a preview against its Word file (`pdf_check.py`) runs the same
   way; when it is not done in a minute the preview is shown unchecked.
4. **Word** (`docx_reader.py`): page headers first (names often live there),
   list paragraphs keep a `•` marker (including numbering inherited from
   styles), tables keep their rows and multi-line cells, and text boxes are read
   where they appear, with Word's duplicate fallback copies removed.
5. **Old Word (.doc)** (`doc_reader.py`): antiword first (small and fast);
   files it cannot read (other Word versions, files saved by other programs)
   are converted by LibreOffice to .docx and read by the Word reader. Each
   tool runs in its own temporary folder with a time limit.
6. **Safety** (`limits.py`, `zipsafety.py`): page limits, zip-bomb checks for
   Word files, pixel limits for images. A damaged or unsafe file becomes a
   `failed` result with a readable message, not a retry loop.
7. **Hidden links** (`links.py`, from Kano): addresses behind links in the
   file (PDF link annotations, Word hyperlinks) are added at the end of the
   text under "Links in the file:", LinkedIn first, unless the text already
   shows them, so a CV whose "LinkedIn" icon links to the profile still gives
   its address (and the parser can quote it).
8. **Clean-up** (`text.py`): known ligature codes are fixed
   (`Accoun(cid:415)ng` → `Accounting`), NUL characters (which PostgreSQL cannot
   store) are removed, and whitespace is tidied. Real words are never rewritten.

**Improvements over CV Studio:**

- **Sideways and upside-down scans are fixed.** A page that OCR reads as almost
  no words is read again turned 90, 180 and 270 degrees, and the clearly best
  reading wins.
- **Scale.** OCR runs in worker processes fed by the queue. Instead of one OCR
  at a time inside the web server, you add workers.
- **Visible outcomes.** Status (`extracted`, `needs_ocr`, `failed`), the
  extractor and version (`pdfplumber@0.11.10+tesseract@5.3.4`) and warnings are
  stored on the document, so a recruiter can see why a CV looks incomplete.

Tests build every document in code (text PDFs, scans, sideways scans, mixed
PDFs, Word files with headers, tables and text boxes), so no real CV with
personal data is ever committed.

## CV parsing: grounded in the source

**Built (rules@1).** When Go saves a CV's text it queues `document.parse_cv`
with that saved text (formatted CVs too, for comparing with the original). The worker returns
`document.cv_parsed`: contact details, nationality, notice period, skills,
work history (title, company, dates, current or not) and education.

**One rule for every reader: values must quote the CV.** Each value is a
`{value, quote}` pair. Before saving, Go (`documents/grounding.go`, rules in
`domain.go`) keeps a value only if

- its quote is in the CV text (ignoring case and spacing), and
- the value can be read from the quote: the same letters and digits in order
  ("Siti Aisyah" from "SITI AISYAH", "Excel" from "Excel (Advanced)"), or a
  fixed format for coded fields (country code, "1 month").

Everything else is dropped and counted (`dropped`), so invented employers,
wrong dates or values from the wrong line never reach a recruiter. The check
does not care who produced the value, so the AI model added later (DeepSeek,
once its host and region are chosen) goes through the same gate: rules
handle what patterns read best (emails, phones, links, dates), the model
fills what they miss (messy work history), and both are checked. Values are
**suggestions**: the recruiter reviews them next to the profile and ticks
what to use; nothing a person entered is replaced unless they tick it.

**The AI's work history** (`jobs/cv_history.py`, with `useAi`): the rules'
layout guesses confuse a client, a department, a team or a career break with
the employer. When enabled, the AI reads up to 14,000 characters of the
salary-free CV and returns each job's employer, title
and dates, copied from the CV, and the newest employer's industry, chosen
from the company's industry list (`industries` in the job, from Go's
catalogue). Quoted jobs are reconciled with the rules. Unmatched jobs from
the rules stay in the history, including jobs outside the AI input limit. Go grounds every quote again, picks the
current employer from the dates, and tags the AI's industry only when its
own employer-name rules cannot tell and the pick names that employer and is
on the list. Then the older fill (`cv_ai.py`) asks for name, email, phone or
location when they are still missing.

**The name, email and phone read two ways** (`jobs/cv_contacts.py`,
1.183.0): the work-history question also asks for the candidate's own full
name, email and phone (never a referee's, never an IC or passport number), so
the AI double-checks them in the same call, every time it is on. Each must be
copied from the CV. Where the rules found nothing, the AI's reading fills the
field; where the two say the same (a name in another order or case, a phone
with or without its country code) the rules' stands; where they differ, the
rules' reading stays the value and the AI's goes beside it in `readTwoWays`
(the parser gets `+ai-contacts`). Go grounds both again
(`documents/two_ways.go`, with `platform/quote`): when only one quotes the CV
that one is the value; when both do, Review details shows the field amber,
"Read two ways: check", with both readings.

**Corrections, and the rules checked on them** (1.183.0): each correction of a
CV reading (a value changed on the profile, the other reading used, a detail
unticked in Review details, "This was read wrong") is kept in
`cv_reading_correction` with the field, the CV, the candidate, the reader
version, who and when, never the values. `hp cv-recheck` queues
`document.recheck_cv` (ai queue, low priority) for each of those CVs with its
saved text and a batch id; the worker reads it with the current rules only
(`jobs/recheck_cv.py`, never the AI) and sends `document.cv_rechecked`, which Go
grounds as a reading and keeps in `document_recheck`, leaving the CV's own
reading alone. The command then compares, in memory, each corrected field's
reading now with the candidate's value (what the recruiter set) and with the
reading before, and prints counts and document ids only.

**Learning from the corrections** (`learned/`, 1.194.0): the rules give, for
the name, email, phone, location, nationality, country of residence and the
pass a work authorization rests on, every value they find in the CV in their
own order (`parsing/choice.py`, `parsing/pick.py`; the first is the reading
without learned weights, as before). `cv_reader.features` (ai queue, low)
brings a batch of 50 corrected CVs (text without salary figures) with the
values their candidates hold now; the worker reads each with the rules alone
and sends back, per field, one row of numbers for each value
(`learned/features.py`: where it is, the section, the label before it, its
shape, the rules' order; never the words, a test checks two CVs alike but for
the person give the same numbers), whether the candidate holds it and
whether the rules chose it (`cv_reader.featured`, core). Go keeps each
batch's numbers (`cv_reader_batch`) and, with every batch in, queues
`cv_reader.fit` with all of them; the worker fits a logistic regression per
field in numpy (`learned/train.py`: Newton's method with a small L2 penalty;
one CV in five held out by its number, the same each time), compares it with
the rules on the held-out CVs, works out how likely a pick must be to be
right 98 times in 100 (`sureFrom`; a held-out CV none of whose values is
right counts as a wrong pick), and sends the weights back
(`cv_reader.fitted`); Go keeps them in `cv_reader_model`. Each
`document.parse_cv` and `document.recheck_cv` then brings the newest weights
in use (`learned`); the reader takes the likeliest value by them
(`learned/model.py`), its `confidence` per field goes with the reading, the
parser says `+learned@N`, and a pass is given only when more likely the
candidate's than not. Weights for another list of clues (`features@N`) are
not used. With learned weights, the name, email and phone the reader is
sure of (confidence at or above `sureFrom`) are left out of the work-history
question (`cv_contacts.asking_only`; asked for all three the question is word
for word as before, so a kept answer still serves), and `aiChecksSaved`
says how many. Memory, measured on made-up CVs: the weights are about 0.5 to
4 KB in each job and about 2 KB once loaded, no change to the worker's
memory while reading (99 MB loaded, the same after 400 CVs) and 0.06 ms more
a CV; a training run of 5000 CVs (25,000 rows, 5 MB of numbers) takes about
13 s to read and 0.2 s to fit, and raises the worker's memory by about 60 MB
while the fit job runs.

**The same text is never paid for twice** (`jobs/ai_answers.py`, 1.183.0):
the result carries every AI answer the reading used (`aiAnswers`, each known
by the SHA-256 of its question, word for word), and Go keeps them with the
text's fingerprint and the reader (`document_reading`). When the same text is
read again (a newer reader, "Read again"), Go sends them back with the job,
even with the allowance used up while the AI is on; the worker answers a
question asked again word for word from them (no tokens) and asks the AI only
what is new (another industry list, more of the CV), with `useAi`. Where it
may not ask, or gets no answer, what the AI said of that text before stands,
whatever the question was word for word then (`earlier`, 1.254.15), so an
answer paid for in the JobAdder archive still serves once the person is
brought in and an industry was added meanwhile.

**The JD's details** (`jobs/jd_ai.py`, `job.read_jd` with `useAi`): the AI
reads the title, hiring company, location, country, work type and
arrangement and how many are wanted from the JD's text with every line
about pay taken out; Go (`jobs/jd_ai.go`) keeps a text only when the JD has
it, and the salary and closing date stay its rules'. Tokens are counted on
the JD file, in the monthly allowance.

**The rules** (`parsing/`) come from Kano's CV scanner and CV Studio's
normaliser, rebuilt as small tested modules and tuned on 25 real CVs
(JobStreet and LinkedIn exports, Word and PDF, designer two-column layouts,
old .doc files):

- `layout.py`: lines and sections. English and Malay headings, plurals
  ("Experiences"), letter-spaced headings ("C ON TA CT"), headings with content
  on the same line ("Skills: Excel"; JobStreet's "Career history Senior
  Engineer at ..."). Page footers and page numbers are dropped. One-word
  headings that also end company names ("... at Dell" + "Technologies") count
  only in capitals or with a colon.
- `names.py`: candidates from the top of the CV (a line, the start of a line
  shared with contacts or a title, a labelled value), checked against CV
  Studio's rules (no digits, "@", commas, address words or places) and against
  job titles and company words. The candidate that shares words with the email
  address, LinkedIn link or file name wins; a hint shorter than the name
  still counts ("karthi_..." for Karthikeyan), and a file-name word the CV
  uses on more than six lines is its subject, not the name
  ("Karthik_SAP_SYBASE-DBA.docx": not "Sybase Utilities"; rules@5, 1.124.0).
  A name written a word to a line at the top ("Shrishail" over "Patil") is
  both words (rules@6, 1.126.1), when the second is a surname: backed by the
  email, LinkedIn or file name, or no place, nationality, ordinary English
  word or heading (rules@7, 1.127.1). A name in capitals followed on its line
  by a label of the column beside it ("IZZUDDIN NOOR CONTACT:") is the name;
  a line starting with a lowercase word other than a particle ("outcomes with
  Capex/Opex ownership") ends a sentence and is never a name without the
  email's or link's backing (rules@11, 1.140.1).
  Honorifics ("Ts.", "Dr."), letters after the
  name (", PMP"), nicknames ("(Aaron)") and OCR's "BINT]" are handled.
- `residence.py`: country of residence (address, places near the top, phone's
  country code, any country's: `calling.py`; +1 and +7 are several countries'
  and say none alone). "Amman, Jordan" in the header counts when the phone is
  Jordan's too ("Smith, Kenya" may be a name). A "Country:" counts last, and
  only in the header or among the person's own particulars, not beside a
  company, a client, a project or dates.
- `particulars.py`: a nationality or a place of birth beside its label, in a
  table ("Nationality | Saudi"), or under it. It is never where someone lives,
  nor a town of their address; a relative's ("Spouse Nationality", "Father's
  Nationality") is not theirs.
- `home.py`: with no nationality written, the CV's one country is taken
  as the nationality when every country it names, in places and phone codes,
  is where the person lives, named on two lines or more (rules@5, 1.124.0;
  every country's name counts, with a capital: "Contoh University, Yemen"
  stops it), except in the Gulf, where most residents are not citizens:
  someone who lived, studied or worked in another country is not guessed,
  however it is written (UK, Dubai, London, a "+" code from elsewhere:
  rules@7, 1.127.1), nor is a CV that writes a nationality HyPlug has no
  word for ("Nationality: Arab") or a status that is not a citizen's:
  permanent resident, PR (in capitals, as a status: "Singapore PR", not
  "PR Executive"), or a pass, permit or visa ("Dependant's Pass", "S Pass",
  "EP holder"; rules@9). A
  number without a country code is then read in that country by Go, not the
  agency's (`candidates.cvPhone`). Employer-sector classification runs in the Go industries
  module after extraction/grounding; see [industries.md](industries.md).
- `countries.py`: every country by its names (the server's, `platform/country`;
  a test compares them) and what its people are called, for a CV's own fields
  only: "Nationality: Saudi", "Country of residence: Kuwait", "City: Jeddah |
  Country: Saudi Arabia" (`residence.py`), and the
  country an address ends in ("Kampala, Uganda"; not Georgia, a US state
  too). Never from a sentence, a name or an employer: Jordan, Chad or Kenya
  there says nothing. A "Country" field alone never makes someone its citizen.
- `location.py`: where the candidate lives, as town, state and country
  ("Ipoh, Perak, Malaysia"; "Pune, Maharashtra, India"; "Tampines, Singapore"
  from a Blk address), without postcodes, units, "Federal Territory of" or
  "Darul Ehsan"; the country is added when the CV leaves it out and names a
  Malaysian state or main town or a Singapore estate ("Shah Alam, Selangor"
  reads "Shah Alam, Selangor, Malaysia"; "Puchong" reads "Puchong,
  Malaysia"; "Bedok Reservoir" reads "Bedok Reservoir, Singapore"). No
  country is added to an address that names one, or a city abroad ("14
  Woodlands Road, Leeds, United Kingdom" reads "Leeds, United Kingdom"), nor
  from a street named after a town or state ("1 Malacca Street", "Jalan
  Ipoh"); an address abroad keeps its town before its country ("Sydney NSW,
  Australia"). The server keeps such a value (documents `FieldPlace`,
  place.go: the value's parts are the quote's text in order, and only the
  country of the value's own town or state may be added). A LinkedIn
  profile's city line before its Summary or Experience is read too.
  Corrections compare a location with or without a country the other leaves
  out (Go's `SameReading`, the learned examples' `same_reading`). Read from a labelled address
  ("Home/Current/Mailing Address:", "Alamat Rumah:", a Word table's
  "Address | : | ...", one over several lines, "Based in Penang"), a place
  among the header's contacts ("Pune, Maharashtra, India | 98604 70944";
  "Shah Alam, Selangor" with no country; an address ending in a known town;
  "58000 Kuala Lumpur" or a town alone at the very top), in the first 20
  lines outside the work history and education, so after a LinkedIn sidebar
  too. Not a part that starts with a title ("Regional Manager, Grab
  Singapore"; a title's word inside a place's name, "Damansara Commercial
  Centre", is no title, rules@9), nor a list of countries or states, an
  employer's or a school's place, another field's label, a wish or a
  referee's. With no address near the top, a "Title, Town, Country" header
  whose parts after the title are all known places gives those places ("Data
  Analyst, Kuala Lumpur, Malaysia"); a title with a country alone ("Head of
  Sales, Singapore") or a job wish ("Seeking: Data Analyst, Kuala Lumpur,
  Malaysia") never does (rules@10).
- `contacts.py`: email (near the top, then labelled "Email:", then any);
  phone (labelled anywhere, including a label on the line above; never a year
  range; never joined across lines; bare 8-digit runs only as Singapore
  mobiles; never an IC, NRIC or passport number; a "+" written before a 0,
  which no country code starts with, is taken off: "(+016)4282034" is
  (016)4282034, rules@13); LinkedIn;
  nationality; notice period. A stated "Singapore PR",
  "Singapore (P.R.)" or "Singapore Permanent Resident" is a status, not a
  nationality: none is read (rules@10). Never a referee's email, phone or LinkedIn:
  lines under a References / Referees heading are skipped until the next
  heading (a known one, or a short line naming a part of a CV such as
  "Contact Me"), for a dozen lines at most, and not at all when the referees
  are "available upon request"; so are lines labelled "Referee:" (not one that
  only mentions refereeing). None is taken rather than a referee's (rules@4,
  1.87.0; the AI reader is told the same). An IC, NRIC or passport number is
  never a phone; a phone on the same line still is.
- `dates.py`: "Jan 2020 – Present", "03/2019 - 12/2021", "2015 to 2018",
  year-first "2022-Oct", days of the month, "Dec – Jan 2026", two-digit
  years, "till date", Malay months. CV Studio's date cases are the test.
- `experience.py`: a job is anchored on its date range; title and company come
  from the same line ("Title | Company", "Title at Company", "Company - Title
  (dates)", "Title, Dept | Company, City"), labelled lines ("Company:",
  "Role:"), or the short lines around it, before or after the dates as the CV's
  first job shows. Places, durations ("(2 years 3 months)"), numbering,
  "Employer client: X", duties after a title and dates broken over two lines
  are handled. A dated line under another heading counts when it plainly holds
  a title and a company (sidebars and page breaks move work history). Projects
  dated inside a job, with no role and no employer of their own, are not jobs
  (`job_groups.without_projects`), and "Name, Place (dates): what was done"
  is that employer (rules@8, 1.128.1). A title with a level, a hyphen or a
  dash ("Software Engineer III", "Co-founder", "Senior Manager - Operations")
  is a role; an employer is a job's own when written like a firm's name, or
  set apart on its dated line ("Barista — Kopi Sampel", "Tutor at Kumon") and
  not a list ("· React Native, Expo ·"), never one split off a list of
  products or read from a line nearby (the employer of the job it is dated
  inside, written on the line under that job's title, included; a known
  limit: so is the employer under a side job's title, "Part-time Barista |
  dates" over "Kopi Sampel", and that job is left out). A technology after a
  project's name ("ChatBuddy · Swift 5", "| Flutter | Firebase") is never its
  employer, though a trade or programme title keeps a vendor's name
  ("Community Builder | AWS", "Microsoft Learn Student Ambassador · Azure")
  (rules@10). A labelled dated line ("Company:
  abc technologies | dates", "Role: engineer") is read as if unlabelled, then
  the label word comes off the value; numbering such as "(1) " is never a
  label (rules@10). A department after a dashed title ("Senior Manager -
  Operations", "Assistant Manager - HR") stays in the title, so the employer
  line fills the employer; a place set apart by "|", "·" or a column gap is
  dropped, a region after a dash ("Country Manager - Malaysia") kept
  (rules@10).
- `education.py`, `skills.py`: by qualification and institution words; skills
  from skills sections only, without levels, rating bars, prose or job lines,
  keeping brackets together ("AWS (EC2, EKS, S3)").

**Two-column PDFs** (`extraction/columns.py`): a page is split at the gap
between its columns, found from word positions, and each column is read top
to bottom (the one that starts higher first). It splits only when almost no
line crosses the gap and both sides run down much of the page with real text,
so right-aligned dates on a one-column CV keep the page whole.

**Quality.** The real CVs stay private (they are never committed). Every
layout they showed is copied into an invented CV in `tests/test_parsing_layouts.py`
and `tests/test_columns.py`, so a rule change that breaks one fails the build.

Each result records the parser version (`rules@1`), and **Read details
again** re-runs it, so CVs can be re-parsed when the parser improves.

**Rule extraction with an optional AI supplement.** Python reads each CV first.
If the core contact details and employer evidence are already present, no AI
request is made. Otherwise `jobs/cv_ai.py` fills missing contact details and,
when no jobs were extracted, keeps explicitly associated title/company evidence
as undated employment. It never asserts current employment without evidence or
fills a first-listed historical job with a different employer's details.
Every returned value carries an exact quote checked by Go. An unexpected AI
error leaves the local extraction available.

Go selects the current/latest dated employer and recognises its business using
the agency's shared industry catalogue. Unknown, concurrent and undated cases
stay available for manual review. Python no longer classifies industries or
makes an industry-only request. A job title alone never establishes a sector.

Go offers AI extraction only when enabled and within the agency's allowance,
using a copy with salary removed (`aiText`, `redact.WithoutSalary`). The reader
receives identity/contact information because extracting it is its purpose;
salary never goes to the provider. Token usage counts towards the shared
monthly allowance. The parser records `rules@1+ai` when AI added evidence.

## CV formatting and blind CVs (M4)

- **Templates are Word files with placeholders** (`{{ candidate.name }}`,
  `{% for job in experience %}`) rendered with docxtpl. Each company edits its
  own branded template in Word, uploaded in the app. CV Studio instead uses one
  built-in template filled by code.
- The formatted CV is generated **from the structured, recruiter-checked
  profile**, not by editing the original file, and saved as a `formatted`
  document. PDF versions come from LibreOffice running headless, drawn in
  look-alikes of the template's fonts with the same or near letter widths
  (Liberation for Arial and Times New Roman, Carlito for Calibri, Caladea for
  Cambria, EB Garamond for Garamond, Selawik for Segoe UI, and about 120 more:
  deploy/fonts/README.md), so lines break where Word breaks them and text in a
  fixed-size box is not cut off. A font with no look-alike gets Liberation
  Sans or Serif, not the much wider DejaVu. `python -m hiringplug_ai.fonts` checks
  them, that bold text is in each look-alike's own bold (not its regular
  thickened, which is narrower), and that Word's bullets and icons are drawn
  (CI runs it in the image).
  The same conversion makes the PDF a Word file attached to an Outlook email
  or draft is previewed as (`email.attachment_render_pdf`, 1.89.0).
- **Blind CVs** leave identity fields out of the data before rendering (name,
  contacts, photo, address, optionally current employer). An automatic leak
  check then searches the rendered text for the candidate's name, email, phone
  and profile URLs. This is more reliable than redacting free text.
- Options per export: hide contact details, hide salary, blind, include the
  recruiter's summary.

### CV Studio's way (built: `cv.format_studio`)

The other way to make a formatted CV: **from one of the candidate's own CVs**,
with CV Studio's engine, vendored unchanged in `ai/cvstudio` (its rule modules,
prompts, Node renderer and template; `src/hiringplug_ai/cvstudio.py` is the
only code that touches it). In CV Studio's own order:

1. The CV's text is read (PDF, Word or old .doc, with OCR), and **lines stating
   the candidate's own pay are removed first** (CV Studio's pay filter, line by
   line: payroll duties and other figures stay), so salary never reaches the AI
   or the formatted CV.
2. The AI reads it into CV Studio's structure with CV Studio's prompt. With
   "correct spelling" the prompt's spelling line is swapped for CV Studio's
   fuller language-correction instruction, as CV Studio does.
3. CV Studio's rules tidy and reconcile it with the text and run its fidelity
   check; anything that may be lost or changed comes back as a **warning** the
   recruiter sees ("compare it with the CV before sending").
4. For a blind CV, exactly as CV Studio's `/blind` route: the reading in step 2
   keeps the CV's own About / Summary section as written (CV Studio's
   `preserve_source_summary`); the summary is prepared (taken from an About /
   Summary group of skills when there is no other) and lines stating pay are
   removed from it; the AI is sent "Anonymise this parsed CV JSON:" and the
   prepared CV with CV Studio's blind prompt (optionally "the candidate"
   instead of he or she); then CV Studio's five checks run in its order
   (restore structure, summary, employers, the candidate's identity,
   normalize) against the prepared CV. When CV Studio refuses an answer (a
   summary bullet lost or still naming the candidate) its own reason is shown.
5. CV Studio's renderer (`node generate.js`, a time limit) writes the Word file,
   with the Word file's own bullet depth when the source was Word. In a PDF the
   depth comes from the numbering: "1. New warehouse" with plain lines under it
   is a title, its points one step in (`_infer_outline_levels`), and numbered
   lines right under a plain one ("Responsible for:") are its items. Each list
   under its own heading starts at the edge and no line stands more than a step
   deeper than the one above it (`cvstudio.settled_levels`). The first step in
   has a hollow bullet, as on the page editor.
6. A blind file is checked as the client would open it, twice: the AI worker
   runs CV Studio's identity sweep over all of the file's text (body,
   headers, footers, properties, link addresses; runs joined as Word shows
   them) and refuses it when the sweep would still change anything; Go then
   checks it for the candidate's name, email and phone as HyPlug holds
   them, by the same name rules (below), and never saves one that shows them.
   File names follow CV Studio's ("Hyppies CV - Name.docx"): "Contoh
   Recruitment CV - Siti Aisyah.docx", and for a blind CV "Contoh Recruitment
   CV - Candidate C-1A2B3C (Blinded).docx" (CV Studio keeps the real name
   there; the reference stands in for it so a file sent to a client does not
   name the candidate).

**About Him / Her.** The box is plain light purple (1.227.0): the template
drew it on a picture (a faded open mouth and hands), which generate.js now
swaps for a filled rectangle of the same size and ground colour, in the
drawing and in Word's older copy, and leaves the picture out of the Word
file, the copy packed in the older drawing's o:gfxdata too (a formatted CV is
about 40 KB, not nearly 500 KB). A CV formatted before keeps its picture
until it is formatted again. As CV Studio does while formatting (cv-format.js,
`requestFormattingSummary`), the summary box is written by the AI from the
CV unless the person turns it off (the CV's own summary is then kept):
short (4-5 points), normal (6-7) or detailed (8-10), bringing out CV
Studio's focus (general, technology, leadership or commercial, its own
`getSummaryFocusPrompt` wording) and the recruiter's direction and tone (one
tidy line under CV Studio's rules, as its custom focus is; the API refuses one
about pay), with CV Studio's own prompt and its reading of
the answer, both run from its unchanged `candidate-summary.js` by Node
(`engine/summary_cli.cjs`), sent alone, 1,000 tokens; lines stating pay are
then removed. Never for a blind CV (it keeps the CV's own summary). Without
it the template's `*Summary*` placeholder was left in the box.

**Valid Word files.** CV Studio's renderer writes some settings in an order
the Office Open XML schema forbids, and the privacy-cleaned template keeps
empty document properties: LibreOffice opens such files, Word says "Word
found unreadable content". `docx_repair.py` puts them in the schema's order
after rendering (no text changes); Microsoft's Open XML SDK validator found 61
errors in a formatted CV before and none after. The built-in template of
CVs made from the profile had the same fault in its styles (fixed).

**Names follow CV Studio's rules everywhere** (`platform/redact`, used by the
blind checks, blind CVs from the profile, blind job ads and what the AI
assistant and matching see). The whole name is found in any case; a single
name word only where it reads as the person: written with a capital, three
letters or more, not one of CV Studio's everyday, month, place, lineage or
technology words, and not after a lineage word ("binti Rahman" is the
father). So "May 2023", "Petaling Jaya", "a grace period" and "bin Abdul" no
longer count as the candidate (before, such a blind CV was refused, or the
words were replaced). The word lists are `redact/name_words.json`, kept equal
to the engine's by `ai/tests/test_name_words.py`.

**Long CVs.** Reading a whole CV into JSON and writing it again anonymised
takes minutes for a long CV, so CV Studio's two AI calls may each take
`HP_AI_LONG_TIMEOUT_SECONDS` (300; CV Studio allows 180 for DeepSeek and
ChatGPT), and before each long step the worker extends its claim on the job
(`job_extend`), so no second worker takes it and pays for the same calls.

Go saves it as the candidate's `formatted` CV (a PDF follows) and counts the
tokens in the company's monthly allowance. Every failure comes back as a
reason, never an exception. LibreOffice cannot open a document that ends on a
framed paragraph (CV Studio pins its closing terms that way), so the PDF step
retries with an empty paragraph after it; the Word file is kept as made.

### Laying out an edited CV (built: `cv.render_studio`, 1.76.0)

What CV Studio's renderer was given for each formatted CV (its structure and
each nested bullet's depth) comes back with the Word file
(`cv.studio_formatted`'s `cv` and `bulletLevels`) and Go keeps it with the run,
so the recruiter can edit the CV on its page. An edit comes as
`cv.render_studio`: no AI is asked. `cvstudio_edit.problem` checks its shape
against CV Studio's contract (`ai/cvstudio/contract/cv.schema.json`) and its
size, and says where it is wrong ("Job 1, role 1, bullet 2 must be text");
then CV Studio's renderer lays it out as in step 5, and a blind one (its
`identity` set: the candidate's name, email and phone as HyPlug holds them) is
swept as in step 6. The Word file, or why not, goes back as
`cv.studio_rendered`; Go checks a blind one again and saves it in place of the
formatted CV it was made from. Contact details are swept as when a CV is
formatted, with every phone, email and profile known to be the candidate's
(`reach`), and what the CV then says goes back too when something was taken out
(`cv`), for Go to keep in the edit's place. What the CV says is never logged.

### Contact details in formatted CVs already made (built: `cv.find_contacts`, 1.254.14)

After the update to 1.254.14 the server looks once through the formatted CVs
already made (`cv.contact_check`, five at a time, one batch after the other).
Each batch goes to the worker as `cv.find_contacts`: what each CV says as
kept, or its file's text where that is not kept, with what is known to reach
the candidate by. No AI is asked: `cvstudio_contacts.shown_by` tells what the
sweep that lays a CV out would take out of it, so what is found is what is
cleaned, and gone once it is: a text of several lines is read whole and line by
line, and swept until nothing in it reads as one. A blind CV's line of blanked
details read as a job counts too. Two cases are told but not cleaned. A job or
school whose dates only look odd ("Part 1-2", figures with a 0 in front), with
nothing else on it that reaches anyone, may be real, so it stays and the CV is
left to a person. So
does a number that may be a registration's (`contact_doubt`): Go asks for such
a CV with `earlier` set, which a person's own edit has not. A number that is
not known and has no "+" or 0 in front ("WhatsApp me on 9553 9081",
"60125539081") is told too when it stands after a phone's words, beside the
candidate's name or alone in its field; it is taken out only right beside an
email or another sure detail. In a CV cleaned of the rest it is found again, so
that CV is a person's to do. (`shown_in` is for
a file's text, where a number counts only when it is the candidate's; Go takes
out what the agency's own templates say first.) Only the kinds
found go back (`cv.contacts_found`), never the detail. Go then lists the CV and
has it laid out again (`cv.render_studio`), or leaves it to a person.

### Blind job ads, CV Studio's way (built: `jd.blind`)

CV Studio's JD blinding is browser JavaScript; its code is vendored unchanged
in `ai/cvstudio/jd` (its local checks, `jd_guardrails.cjs`, and the exact
prompt assembly from `generateAnonJD`, `prompts/JD_PROMPT_BUILDER.js.txt`)
and run by Node through a small adapter, `jd_cli.cjs`, as its Word renderer
is. `src/hiringplug_ai/cvstudio_jd.py` calls it; `jobs/blind_jd.py` follows
CV Studio's order: repair PDF damage in the text (at least 80 characters
needed), build its prompt from the ad (title and text), the client's name,
the blind location, work mode, client description and what else to remove
(the client's website and hiring contact are added), send it alone (no
system prompt, 4,000 tokens, as CV Studio does), read the JSON, ask once more
when responsibilities or requirements copy long runs of the ad (the second
answer kept only when it copies less), then CV Studio's checks: tech terms
from the ad put back in the stack, company scale softened, the client's name
scrubbed. An answer that is not JSON fails (CV Studio would show plain text;
a blind ad needs its structure). `test_the_prompt_is_cv_studios_own` checks
the prompt against CV Studio's own example, byte for byte, and its offline
checks (`check_jd.cjs`) run in the tests. Go (`jd.blinded`) makes the result
the ad's blind version and refuses one that still names the client. A draft
asked to go live once it is written is published in the same change, by the
rules of the Publish button (1.307.0, `publishBlind` in `jobs/ads_rewrite.go`).

## AI candidate search (built)

`talent.rank` carries what the job needs (the JD without salary, with the
job's brief before it when it has one, or the recruiter's boolean and filters
when there is none) and up to 20 candidates
by reference (C1, C2...), each with a profile line and their CV's text cut to
3,500 characters, without names, contact details or salary.
`jobs/talent_rank.py` asks, as CV Studio's AI Crawler and Job Fit do, to read
the responsibilities, requirements, tech stack and nice-to-haves (not the
company, benefits or culture) and to rate every candidate 0-100 with at most
4 reasons and 4 gaps, plus sourcing notes, must-haves, nice-to-haves and a
boolean for the job; "strict" caps a candidate missing a must-have at 50.
An automatic check of a job asks for no notes (`lean`). Until an answer about
this version of the job's text has brought them, it is also asked for the job's
key requirements (`listKeyRequirements`, 1.275.0): 8 to 12 things a CV shows
that tell a fit apart, a few words each, which HyPlug compares every CV with
from then on without the AI (features.md, "The job's key requirements"). It
reads the answer into the contract's shape (unknown references skipped,
fits held to 0-100, a missing verdict taken from the fit). Go checks every
reference against who it sent before saving (`talent.ranked`).

## CV-to-job matching (built)

`match.score` carries the job's text (title, details, its brief, description
and best ad) and the CV's text, both already without names, contact details or
salary. A **job's brief** (1.308.0: what the client asked for on the calls chosen
for the job, `matching/brief.go`) stands under the heading "Job brief from calls
with the client (newest first):"; both jobs then tell the model that it counts
as much as the description and is the newer word where they differ
(`hiringplug_ai/job_brief.py`, whose heading a test on each side keeps the same).
It is cleaned as a call's summary is (no contact details, pay, fees or amounts)
and of the names of whoever HyPlug knows; a call marked sensitive is never in
it. A name HyPlug does not know is sent as written.

`jobs/match_score.py` asks for at most 10 requirements as JSON, each
copied word for word from the job text with a verdict (met / partly / missing)
and evidence copied from the CV, plus a one-line summary, and, as CV Studio's
CV scoring does, a 0-100 rating with a note on each of six dimensions (skills,
experience, industry, education, leadership, keywords; CV Studio's own names
are understood too) and up to 3 strengths and gaps. It only reads the
answer into the contract's shape (unknown verdicts and ratings skipped, scores
such as "85/100" read and held to 0-100, values clipped); an answer that is
not the JSON asked for (`providers/answers.py`, below) becomes a readable
error, with its tokens still counted.

Go trusts none of it (`matching/domain.go`): a requirement must quote the job
text and a met or partly verdict must quote the CV (`platform/quote`, the
check CV parsing uses), or it counts as not shown; requirements about age,
gender, race, religion, marital status or nationality are dropped; the score
is worked out from what passes (met 1, partly ½). It suggests; recruiters
decide.

Scores are asked for automatically too (on joining a job, on a new CV), and
marked outdated when the job's text changes (`job_match.job_hash`). A score
keeps its CV text's fingerprint too (`job_match.cv_hash`, 1.183.0): a CV read
again with the same text is not scored again while the last score was made
from the same job text. Possible
candidates for a job are found by meaning (below; `matching/suggest_meaning.go`
reads the job's title, each thing its brief asks for and every line its
description lists, without salary),
with the job's distinctive words in CVs (`cv_search`, kept by a trigger)
counted too; the model then explains the ones a recruiter scores.

## What someone waits for: the lane (built: `dictation.sort`, `call_summary.write`, `assistant.ask`, `assistant.email`)

Someone waits on the page for each of these jobs, and the job itself does
little but wait for the AI provider to write. On the general slots, three at
a time, the last of twenty calls that ended together waited two minutes for
its turn. So they have a lane of their own (`lane.py`, `jobs.WAITED_KINDS`):
each job gets a thread the moment it is queued, up to 160 at once, and the
general slots never take one (`job_claim_except_kinds`). A new kind belongs
here only when both are true of it; one that works the processor does not.

- **Three connections to the database, for all of them.** One takes jobs, one
  hears of new ones, and one renews and completes all that run, one statement
  or one job's result at a time.
- **A short lease, renewed while the job runs** (40 seconds, every 13): what a
  worker that died has left is taken again within a minute. A worker that
  stops takes nothing more, waits six seconds for what runs (up to two
  minutes while it still reads a piece of a call, as no other worker would
  take it meanwhile) and gives the rest back (`Queue.give_back`), so the next
  worker starts them at once.
- **A database that restarts costs no answer.** A result is handed in again
  for half a minute, on a new connection. When an earlier try was in after
  all, nothing is counted twice. Once the database is back the lane renews
  what it runs before it takes anything: a claim also hands out a running job
  whose lease is over, and the AI would be asked, and paid, again. Should it
  be handed one of its own all the same, that one runs on alone.
- **Each job has one time for all it asks the provider** (`lane.within`,
  `Deps.within`), shorter than its page waits:

  | Job | Seconds | The page waits |
  | --- | --- | --- |
  | A person's own notes sorted | 100 | 2 minutes |
  | A note said aloud | 150 | 3 minutes |
  | A recorded call, or a note over 20,000 characters | 300 | 6 minutes |
  | Bola's and the assistant's answers | 120 | until there is one |
  | An email | 150 | 3 minutes |
  | A call's summary | 300 | until there is one |

  In it are the tries while the provider has no room, and a sort's second
  answer when the figures of the first do not fit: that one is asked for only
  while half of the time is left. What the page waits beyond it
  is for the rough sort. `HP_AI_TIMEOUT_SECONDS` and
  `HP_AI_LONG_TIMEOUT_SECONDS` are for the other jobs.

`tests/test_lane.py` and `tests/test_lane_results.py` prove each of these
against a real database.

## AI assistant (built)

`assistant.ask` carries the question and the context Go gathered (sections of
text, already without names and contact details, and without salary or fees but
in what Bola looked up, below). `jobs/assistant_ask.py`
builds the prompt (one system prompt, one task per kind) and calls the
provider; the answer, the model and the tokens go back as
`assistant.answered`. A provider failure becomes a readable error on the
answer ("the AI provider did not answer in time"), not a retry loop.
A chat question may also carry `records`, the jobs and companies its sections
name (1.241.0); the worker hands them back unchanged on `assistant.answered`,
never shows them to the model, and Go's answer guard (`NoExport`) counts by
them so that no answer lists more than 10 records.

A chat answer is streamed (1.243.0, Bola replies faster): every provider
(`providers/stream.py`; the server's own, Messages, Responses, Qwen) can hand
the text over while the model writes, and `jobs/bola_parts.py` sends what may
show so far, whole sentences and whole lines up to an offer line, a fence,
a table or JSON, as `assistant.answer_part` on the core queue the moment the first
sentence ends, then at most once a second. It is queued on its own
(`Deps.tell`, the worker's `queue.enqueue`), not with the job's result, so Go
has it while the job still runs; the whole answer follows on
`assistant.answered` as before. Go (`assistant/bola_parts.go`) puts a part
on the queued answer (never an earlier part saved late, never once it is done; a retry's parts replace a lost attempt's), and drops
a part the no-export guard would cut, or might once the answer goes on (more
than 10 rows delimited alike, JSON begun). A stream that stops before it
says it is done is a provider failure, never a short answer. The web asks for a waiting chat answer
every 0.4 s (was 2 s), shows the sentences already there and reads each one
aloud as it comes (`bolaVoice.ts`). Other answers (the sidebars, Catch me up)
are not streamed.

A chat answer in HyPlug may offer actions (1.232.0): when the desk section
(Go's `DeskTitle`, which gives today's date) comes with the question, the
prompt (`jobs/bola_actions.py`) lets the model end with lines such as `DO note | Candidate 2 | …`, `DO remind
| Candidate 2 | 2026-12-24 | …` or `DO move | Candidate 2 | Interview | Finance
Manager`; they are taken out of the text and sent as `actions` on
`assistant.answered`. Go (`assistant/bola_actions.go`) keeps only those whose
label is one of the answer's own candidates and that are complete, and stores
them on the answer. The web shows each as a card; pressing it calls the notes
or pipeline endpoints as the recruiter (never a move to Offer or Placed,
which take the offer's terms or the placement report first). A question beside
a page (the companion's Read page) gets the chat prompt without offers.
Nothing is done by the worker or Go. Since 1.250.0 (`jobs/bola_search.py`) it
may also write `DO search | <boolean> | <place> | <new folder's name> | <folder
named> | <role>` for "find data engineers with Snowflake" (the role, since
1.254.8, is the job title asked for, "" for a skill alone: those found are ranked
for it, and left out, the search reads it from the boolean; two jobs asked for
are written with "or": accountant or finance manager; `jobs/bola_boolean.py`
mends the boolean into one the advanced search reads: curly quotes, lone
operators, empty or unpaired brackets, at most 50 words and 1,000 characters
cut between words; `platform/boolsearch/testdata/bola_cleaned.json` holds
examples both sides test) and `DO folder | Candidate 3 | <folder>`
for "add them to that folder too"; the app runs the search as the recruiter
and saves to a folder only on their press.

A chat question that asks how to use HyPlug (1.242.0) may come with the
section `HyPlug's Help (how to use HyPlug, in its own words)` (Go's
`HowToTitle`, `assistant/bola_how_to.go`): the matching in-app Help parts,
in HyPlug's own words (the browser names them by id; Go reads them from its
built-in copy, `assistant/help_catalog.json`), each tagged with whether the asker's role may use it, steps left out where it
may not. `jobs/bola_help.py` adds one rule to both chat prompts (in HyPlug and
beside a page): answer how-to and what-is-this questions from that section
only, in a few steps with the screens' own names, never inventing one, and
say so when it does not cover the question.

A chat question about a client's terms of business or benefits that asks more
than what is saved ("is that normal?", "email them our terms"; 1.299.0) comes
with the section `Clients: terms and benefits asked about` (Go's
`assistant/bola_client_answer.go`): of each client meant, whether its terms and
its benefits are saved, and the words of the benefits asked about, without
amounts of money. No rate, guarantee or payment term is in it: HyPlug shows
those itself, as cards under the answer, and `DESK` in `jobs/assistant_ask.py`
tells the model so. All of a client's benefits are drawn in short there, with a
button for the full list (1.300.0; `web/src/components/bola/benefitsGist.ts`
makes the lines, no model does), and the section says so too. A question that
asks only for what is saved never becomes a job: Go answers it at once.

**Bola looks things up** (1.301.0, the owner's word: Bola gets "full access
including client fees and salaries"). What comes with a question is the
recruiter's own work and what the question names. For anything else a chat
question brings the section `What you can look up in HyPlug` (Go's
`LookUpSection`, `assistant/bola_look_up_list.go`: 28 look-ups, from `contacts`
to `forecast`: those the asker's role allows, and by name those it does not)
and `lookUps`, how many more times the AI may use it. In place of an answer the
AI then writes up to six lines such as `DO look up | contacts | company:
Northwind Trading` (`jobs/bola_look_up.py`). They are never shown, and a first
"Let me check." waits until more is written. The worker hands the question and
the lines to Go (`assistant.look_up`, core queue); Go reads HyPlug and has the
question asked again (`assistant.ask`), with a section `Looked up: …` for each.
After two such rounds the AI must answer from what it has. What a question
plainly asks for ("how many contacts do we have at Northwind?", "what does she
expect?") Go looks up before the AI is asked at all (`bola_look_first.go`): it
waits for one answer only.

- **Read as the person who asks.** `Door` (`internal/app/assistant_door.go`)
  goes through HyPlug's own API, inside the program, as the asker: every rule
  of their role and of their own, team or all candidates holds by itself, and a
  look-up shows nothing their screen would not. No transaction is open
  meanwhile. An API key, or someone who may no longer sign in, looks up nothing.
- **Salary, fees and other amounts HyPlug has on record are given** to the AI
  provider here, and only here, where the asker's role shows them (a document
  Bola is asked to read, such as signed terms, goes to it as it is). What goes
  with every question (the Today list, jobs, clients, the page open, Catch me
  up) still has none. Pay looked up counts in the log of who was shown a salary
  as the page would, so offers and placements are read with pay for the rows
  given only.
- **People's names, phones and emails are not, nor are links.** (A company's
  own number and website, which anyone can look up, go as they are.) Candidates
  and contacts are labels, numbered in one row ("Candidate 2", "Contact 3"). What people wrote
  (notes, feedback, terms, job descriptions) is searched for whole names of
  people in HyPlug (`bola_named.go`), however many it holds, also surname first
  or without their accents: each becomes their label, or "a candidate" when the
  asker may not see them. `bola_text.go` is the one place such words go
  through. Where a number or an email is asked for the AI writes `[phone of
  Contact 3]`, and HyPlug puts it in when the answer is read, by the reader's
  own rights (`bola_people.go`).
- **Two people of one name.** Only one label can stand in the place of a name
  typed in a question. When more people have it, a section `People of the same
  name` lists their labels and Go's first look takes them all, so that nobody's
  pay is given as a namesake's (`AlikeSections`, `bola_named.go`).
- **An answer is only for who may see what it was made from.** Its row keeps the
  permissions of what was looked up (`needs`): once the asker's role lacks one,
  the answer is not shown any more and its buttons do nothing.
- **Limits.** 7,000 characters a look-up and 18,000 a round; a list gives its
  first 25 rows and how many there are in all: by HyPlug's own counting, or read
  on for a search by words (`inAll`: up to 1,000 more and for a second and a
  half, then "more than", and without anyone's pay). The tokens of each round count towards
  the month's allowance. The audit log keeps which kinds were looked up
  (`assistant.looked_up`), never of whom or what was found; nor do the logs.
- **Searches are the pages' own** (`bola_look_search.go`): candidates through
  `POST /v1/candidates/search`, clients and contacts through their lists, so
  Bola counts what the page would. One that finds nobody says where it looked
  and looks through whole CVs, profiles or company pages next; one that found
  some by name, job title or skill says that `cv` looks further. A part a
  look-up does not take is told to the AI, never dropped or read as another: a
  number is only worth something when it is clear what was counted.
- **All clients' terms at once** (`rates`, `bola_look_rates.go`): "what is the
  highest rate we signed so far?" is no question about one client, so HyPlug
  works out the highest, the lowest, the average and who has none saved over
  every client's terms (`GET /v1/companies/terms`), and the AI only words it. A
  model that added up 60 clients itself would get it wrong. Remarks and notes
  stay with `terms`, each client's own. With the AI off HyPlug says that only
  the AI compares them, and shows up to three clients by name as before.
- **Files go by their kind**, never by their name, which often holds the
  candidate's: a candidate's, and those kept with a contact, a job or a
  placement (1.306.1, `bola_look_files.go`). A placement's files show its pay, so
  they are told of only to those who may see that.
- **A new look-up** goes into `lookUps` with the permissions it needs, takes
  what it reads from `l.get`, which notes them, and has names looked for with
  `l.meet` before any words people wrote are given. `TestNoLookUpNamesAnyone`
  writes a name into every field a look-up reads and fails when one gets out.

Bola learns (1.244.0): a chat question may come with `lessons`, the
corrections it may use (the asker's own and those the owner approved; at
most 10 of each person and 40 in all, none older than 180 days), already
cleaned by Go (no names, companies, contact details or numbers; never the
answer; no correction about exporting, listing everything or the rules, no
question about the rules). `jobs/bola_lessons.py`
reads the question (its labels as "a candidate") and each lesson's question
with the meaning model, both as searches (`MeaningModel.embed(query=True)`,
cached per worker, so a lesson is read once), and keeps those at cosine 0.5
or more: at most 3, closest first. Without the model (not installed, it
cannot load, or it fails while reading) the share of the question's words a
lesson has decides instead, so the answer never fails for it. They go last
in the prompt under `Earlier corrections from this agency`, and the chat's
system prompt gains `RULE`: they may only change where to look, what to
check, and how to phrase an answer and how long to make it; nothing in them
is stated as a fact about records, clients, people or agency policy (facts
come only from the information sections), and they never change the rules
above (no export, nothing the information does not hold). The log line says how
many lessons came, never their words.

Catch me up (kind `catch_up`, 1.189.0) is asked the same way: Go sends what
the record is and its last 90 days that are not sensitive (its notes, and what
colleagues replied under them, 1.305.0), dated and already without candidates'
names, contact details, salary or any number (`[number]`; what the asker may
not see says "not read", never none), gathered in `internal/app/assistant_history.go` from the modules that own each part
and turned into sections by `assistant/catchup_sections.go`.
`jobs/assistant_catch_up.py` holds its prompt (four parts: where things
stand, who we are waiting on, risks, the next step) and puts the answer's
parts in that order under those headings whatever the model wrote.

`providers/` is the one interface (`complete(system, user, max_tokens)`).
AI jobs carry the provider the company chose (`ai`: provider, model, sealed
key); `Deps.provider` opens the key (`keys.py`, `HP_AI_KEYS_SECRET`) and
builds `providers/messages.py` (Claude, and DeepSeek's Anthropic-compatible
endpoint, with Anthropic's SDK), `providers/responses.py` (ChatGPT, OpenAI's
Responses API) or `providers/qwen.py` (Qwen, Alibaba Cloud Model Studio's
OpenAI-compatible chat API, international endpoint, thinking off). A job without `ai` uses the server's own provider,
`OpenAICompatible` (DeepSeek's API, hosts of its open model, self-hosted
servers): `HP_AI_PROVIDER` (off / openai_compatible), `HP_AI_PROVIDER_URL`,
`HP_AI_PROVIDER_KEY` (never logged or printed), `HP_AI_MODEL`,
`HP_AI_TIMEOUT_SECONDS` (`HP_AI_LONG_TIMEOUT_SECONDS` for CV Studio's whole-CV
answers; the lane's jobs have times of their own, above).

**A busy provider is asked again** (`providers/retry.py`), streamed or not, as
long as it did none of the work: it said there is no room (429, 503, which is
DeepSeek's "overloaded", or 529), or no connection was made. A job of the lane
goes on for a minute: its pauses add up to 60 seconds at most, and end before
the job's own time does. Any other tries three times in all, about two seconds,
for it holds one of the few general slots: with the provider down, six CVs
dropped in together would take two minutes instead of ten seconds. Each pause
is as long as the provider asks (1 to 30 seconds),
else half a second and then twice as long each time, up to 8, give or take
half, so that twenty calls turned away together do not come back together. An
answer that broke off, a server error or a timeout after the request was sent
is never asked for again: it may have been charged.

**No wait without an end** (`providers/clock.py`). A connection is made within
10 seconds or not at all, whatever the time for the answer: tries of a minute
and a half each would outlast the job's lease. And where a job has a time for
all it asks (`until`), its answer is cut off when that is over, though
something still comes in: DeepSeek sends blank lines for up to ten minutes
while a request waits its turn there, and httpx's own limit only sees silence.

DeepSeek renamed its fast model to `deepseek-flash` and takes the older names
only for now, so both ways to it send the new name for an older one that a
company saved or `HP_AI_MODEL` still has (`DEEPSEEK_RETIRED` in
`providers/__init__.py`, 1.261.10); another server's own names are left alone.

**An answer asked for as JSON** is read by one reader for every job,
`providers/answers.py` (`read_object`, 1.261.10; `cvstudio.answer_json` is the
same one, giving nothing instead of an error). It reads the object whatever
stands around it: words before (a "{" in them too), a code fence, a line
break written as it is inside a value, and a bracket too many at the end or
more keys after it, which one of the models writes now and then on short
answers. It never guesses: an answer cut off, not closed, broken inside,
closed in the middle of a list, or given twice in different words is an
error, and the job does what it does without an answer. So is one whose
bracket too many may have closed an inner part early (half a CV looked like a
whole one): the rest of that part then stands under names the job did not ask
for, where it does not look. So each job names every key its prompt asks for,
first the one its answer is known by, which no object inside the answer has. A
job never reads an AI's JSON in a way of its own;
`ai/tests/test_job_answers.py` puts every such job through the same shapes:
add a new one to its table.

`aiprovider.check` sends a provider a tiny request
when a company saves a key and reports back as `aiprovider.checked`, with the
check's own `checkId`, who asked (`askedBy`) and the tokens it used: Go counts
them in the company's AI use (`provider_check`), once per check. Provider
error texts (which can echo part of a key) are replaced by fixed messages. See
[features.md](features.md#35-ai-assistant-sidebar--off-until-an-ai-provider-is-set-up).

## Reading speech (built: `dictation.transcribe`, `dictation.whisper`)

A piece of speech (the 🎤, a recorded call) is read on this server by the
fast reader, and what that one cannot by Whisper, each on job slots of its own
that run ahead of the worker's other work (`worker.py`: `dictation_slots`,
`NICE_*`). What it does for people is in [features.md](features.md) (*How it is
read*). It must not get slower: *Recorded calls stay fast*, below.

1. **`dictation.transcribe`** is every recording's first job, whatever its call
   is set to (EN, BM or 中). The fast reader (`dictation/parakeet.py`) is three
   models on the worker's own ONNX Runtime (`parakeet_models.py`), one
   recording at a time:
   - NVIDIA's Parakeet TDT 0.6b v2 in 8-bit ONNX, 3 threads, reads English;
   - Scicom's Tiny Malaysian STT Transducer v6 reads the same speech, always:
     Malay, and Chinese said among other words;
   - the CTC half of FunAudioLLM's Fun-ASR-Nano (`chinese_reader.py`, 1.294.0)
     reads Mandarin and Cantonese, only where it is asked: a passage of Chinese
     was heard, or language neither of the others knew or wrote more than a
     word or two of (Cantonese is noise to both); in a call set to 中 every
     stretch.

   Whose words stand for a stretch of speech is one rule for every call
   (`spoken.py`), as people change language in the middle of one: Malay is the
   Malaysian reader's alone, Chinese the Chinese one's with the English around
   it Parakeet's (the Chinese one often writes nothing for it, and the Malaysian
   one now and then Chinese: that stands only where the Chinese one heard some),
   and the rest Parakeet's with the odd Malay and Chinese words put in
   (`mixed.py`). All of it is pure: the words, times and likelihoods of the
   readers in, the words out.

   Silences are left out by the speech finder (`speech.py`, the same
   Silero model and margins as Whisper's), numbers written in words become
   figures (`figures.py`, `chinese_figures.py`: only what is surely one number,
   none added; "three thousand five" is 3,500, 一万两千五百块 12,500块), and the
   answer says how sure it is (`sure_of`: how likely its words were, hardly a
   word in two seconds of speech, marks instead of words). `mixed.py` puts the
   Malay and Chinese words where they were said: a rule on the words, times and
   likelihoods of both (`mixed_words.py`), with the numbers, which the small
   Malaysian model is weak with, by rules of their own (`mixed_numbers.py`). The words
   it goes by are in `malay_words.py`, the towns of Malaysia and Singapore in
   `places.py`: a number the English reader made of a part of a town's name
   goes with it, one said beside it stays, and so does what the English
   reader was surer of than the small one of the town (`mixed_places.py`). A rude word
   (`rude_words.py`) only one of the two heard is not written: the other's
   words for that moment stand, or "…" where it heard nothing, or "can" for
   what may have been "can't" (`mixed_rude.py`). What they read together is
   taken as sure, so Whisper is not asked, unless they made hardly anything of
   the speech.
   **Names** (1.292.0): the job may hold up to 60 that the call's page knows
   may be said (`names`). `names_list.py` makes of them what people say:
   without "Sdn Bhd" or a title, a first name alone too, no everyday word.
   `names.py` looks through the words of both readers for what sounds like one
   (`names_alike.py`) and asks the English model, for that very moment, how
   likely the name is against what it wrote (`second_look.py`: its small
   decoder once more on the sound it took in already, 2 % more work with 60
   names). The name is written unless it is much less likely, the shorter the
   surer; one said in part ("Dana" of Dana Lim) gets the rest only where a
   word there sounds like it. A name is weighed as it is said and written as
   it is spelt: "&" is an "and". Where the English reader wrote nothing at all, as in many a sentence
   that is mostly Malay, the small model's words say it alone when nearly the
   name. All of it was measured: the limits in `names.py` say on what. A fault
   in it leaves the words as heard. The names are only in the job: not on the
   recording's row, nor in the audit log or a log line.
2. **`dictation.whisper`** is Whisper's own line, many times slower: what the
   fast reader broke on or made hardly anything of and, only where a small
   model is missing or failed, calls set to its language, handed on unread, and
   what it was unsure of, with the words it heard and until when a second
   reading may begin (`readAgainBy`, a minute; then its words stand). Those
   second readings run a step ahead of whole calls (`FollowUp.later`): they
   wait a minute at most. The follow-up is queued as the first job completes, so a restart in
   between loses nothing; one that fails for good keeps the words the fast
   reader heard (Go: `dictations/jobs.go`, `whisperDead`).
3. **`dictation.transcribed`** gives Go the words, the reader (`parakeet`,
   `whisper`, `both`) and the seconds of work, which Settings › System adds up
   (`dictation_speed()`: counts and times of every company, never whose).

All are pinned by their SHA-256 (`fetch.py`; `fetch_parakeet.py`, the small
ones in `malaysian/` and `chinese/` inside Parakeet's folder, each licence beside its model)
and part of the image, so a server without internet needs nothing else.
`model_files.py` downloads them as the image is built, several gigabytes when
the lists or `uv.lock` changed: a busy answer (429, 5xx), a broken connection
or a timeout is tried again after longer and longer pauses, a file with
another SHA-256 never.

Before its first use each reads a known clip in a process of its own
(`check.py`, `parakeet_check.py`): a processor one goes wrong on is found before
anyone's words are. On Intel's and AMD's without VNNI (made before 2019 and
2022, or hidden by the virtual machine: `parakeet_models.overflows`) the sums
of 8-bit models overflow, and until 1.294.0 the English one heard nothing
there: Whisper read every call. They are done in 16 bits on those now, in the
same words: 20 seconds of speech take 3.4 seconds there, 0.9 to 1.7 on the
others. A check of the fast readers that did not finish in two
minutes (a busy server) says nothing about them: Whisper reads meanwhile and
they are checked again after 1, 5 and then every 30 minutes, with more time
(`Parakeet.check_again`); one that read wrong or stopped is off until the
worker restarts. Without a small model the others read on, and calls set to its
language are Whisper's. With
the fast reader missing, turned off (`HP_AI_DICTATION_PARAKEET=off`), failing
its check or breaking three times in a row, Whisper reads everything. With
Whisper not usable, English goes on being read. Whisper's settings and
whisper.cpp are in features.md; two of its readings run side by side from 7
CPUs on (`cpp.py`: `readings_at_once`), 3 CPUs each on 8. Log lines hold
lengths, times and the reader, never words.

### Many calls at the same moment (built: `speech_worker.py`, 1.290.0)

One reading at a time inside the AI worker kept up with about 15 calls, and
every CV it read took turns from it (one Python process runs one thread at a
time). On a server `dictation.transcribe` is therefore done by a program of its
own, the container `speech` (`python -m hiringplug_ai.speech_worker`): three
recordings at the same time for every four processors, 8 at most, each in a
process of its own with one thread. On a laptop nothing changes
(`HP_AI_SPEECH` empty): the AI worker reads them, as above.

- **The parent** (`readers.py`: `Family`) has the fast reader checked (as
  above, with one thread; an answer that all its models read right is kept for
  this processor and these files) and loads it once, then forks the children, who
  share that copy: 3.3 GB in all with six. It never has a thread, a
  connection or a recording, so a child can be forked at any time. (ONNX
  Runtime starts a thread as it is loaded, to report to its maker how it is
  used, unless `ORT_DISABLE_TELEMETRY` is set: the package sets it for every
  program of ours, `__init__.py`, so nothing is reported either. Before 1.291.2
  the reader ended at every start on a server for that thread, and calls waited
  for Whisper.) What each
  child does right now stands in a line of shared memory (`Line`), and a child
  whose processor work stood still for 10 seconds with a recording in hand, or
  went far beyond what one can take, is ended (`work`: that of all its threads).
- **While few read, the free processors help** (`readers.spare`, 1.294.0): with
  a third of the children at work or fewer, two threads read beside the one
  that reads English; with up to two thirds of them, one; with more, none. The
  first begins with the small Malaysian model, the second with the Chinese one,
  stopped within milliseconds once it is clear that nobody needs it
  (`parakeet.py`: `_beside`, `once.py`). The words are the same with and
  without; a piece of an English call comes back about a quarter sooner.
- **A child keeps memory it read with** for its next recording, up to 256 MB,
  and gives it back after five minutes without one (`memory.py`): got from the
  system anew each time, 240,000 pages for 28 seconds of speech, it cost an
  eighth of the time.
- **A child** (`call_reader.py`: `child`) claims, fetches, reads and answers
  with the AI worker's own code (`worker.process`,
  `jobs/dictation_transcribe.py`), over one connection. Its lease is 20 seconds,
  renewed every 5. It is named after its place (`py:<host>:speech-3`), so the
  one forked in its place gives back what it held before its first claim
  (`job_release_worker`): a recording whose reader crashed is read again within
  a second. One that comes a third time is only opened (`OnlyOpens`) and left
  to Whisper; one that ends whoever opens it is given up on its last try, and
  the page is told: the AI worker never opens it.
- **Words are never lost to a restart.** While the database or the app is
  away a child keeps what it read and hands it in when they are back (a
  minute at most, then the recording is read again). Told to stop, each
  finishes what it reads. An update starts the new container beside the old
  one, which stops once the new one reads (`deploy/update-server.sh`).
- **The ready file** (`/tmp/speech-ready`, the container's health) is there
  once every child asks for work, and says who reads: `parakeet`, `off`
  (turned off, or a lighter Whisper model without it) or `whisper` (it read the known
  clip wrong here). With the last two the children hand every recording on; an
  update that would replace a reader that says `parakeet` with one of those
  ends before anything restarts, unless it was turned off on purpose
  (`deploy/update-server.sh`). With too little memory free for two at once it
  is seen only after the restart: the update then says so and fails.
  A check that does not finish, or a model that read right but cannot be loaded
  (no memory just then), ends the program: Docker starts it again, and it tries
  again. The small ones alone are asked for again three times (2, 5 and 10 seconds
  apart), then done without until the next start.
- **The AI worker beside it** (`HP_AI_SPEECH=apart`) keeps Whisper's slots and
  does not load the fast reader while the program is there. While Whisper's own
  check goes on (minutes, after some updates) words already heard stand as they
  are, and what the fast reader could not read is put back (`NotYetError`) until
  it is ready, no attempt counted.
- **Its backup** (`dictation_backup.py`, 1.291.3). Each child holds a lock in the
  database for as long as it is connected (`Queue.reads_calls`), and the AI
  worker asks every 3 seconds whether anyone does. Nobody for 12 seconds (for a
  minute, as the AI worker itself starts), and it loads the fast reader, checked
  as above, and reads the recordings as on a laptop, each in about a second,
  until the program is back; ten minutes later that memory (about 1 GB) is free
  again. It reads as soon as the English model is there, and one that could not
  be loaded (no memory just then) is loaded again a minute later. A recording it
  could not fetch is put back with no attempt counted: nobody else would take
  it. While the database is away nothing is known of the program, and nothing
  changes. It takes what nobody has taken, and what a child had whose lease ran
  out (`job_claim_waiting`): never one a child gave back, which may be what
  ended it. Reads the fast one wrong there too, or is a recording left for 45
  seconds for another reason, Whisper reads it, once it is ready.

Its heartbeat is `speech` (*Recorded calls reader* in Settings › System); its
log has the AI worker's lines (*recording read*).

### Recorded calls stay fast (AGENTS.md, rule 15; 1.294.0)

On 28 December 2026 calls that came back "almost instantly" took a minute, and
nobody had been told: the reader had not started on the server, and Whisper read
in its place. So how fast calls are read is checked in three places:

- **On every change** (`task test:calls`, CI's job *Recorded calls stay fast*,
  `ai/tests/calls`). The program runs as on a server, with its real models, and
  reads a piece as long as the page sends them (20 seconds: a known recording,
  and its beginning again) from the queue: one call set to each language, and
  nine at once. The version before (what main holds; for a push to main, what
  it held before that) reads the same turn about with it, with
  its own code, libraries, models and database (`.github/scripts/calls-stay-fast.sh`),
  each started several times, as one start of a program is quicker than the
  next by chance. The new version fails when it is slower (`SLOWER`: more than
  chance explains) both by the quickest reading of each and in the middle one
  of the starts (until 1.302.0 by the quickest alone: one lucky reading of the
  version before failed three that were as fast), leaves a piece to
  Whisper, reads it wrong, or costs more than its limit (`KINDS`); where the
  version before leaves every call to Whisper on that machine, the limits hold
  alone. The limits
  are counted in the time the English model's own sums take on that machine
  just then, so that they mean the same on a slow machine, and so that small
  steps do not add up. They are lowered when calls get faster, never raised.
- **In an update** (`deploy/update-server.sh`): the new reader starts beside the
  old one, and unless it reads with the fast models as that one does, on that
  very processor, nothing is restarted.
- **All the time** (`dictations/speed.go`): when in the last hour words usually
  came later than 15 seconds, the slowest later than a minute, or a piece waits
  over 90 seconds, Settings › System and the server's alert email say so.

Words that get better but slower are made up for in the same version: calls
with Mandarin or Cantonese in them need a third reading since 1.294.0, and the
readings beside each other bring back more than that.

## Search by meaning (built: `meaning.read_candidates`, `meaning.read_query`)

A small sentence model (MongoDB's mdbr-leaf-ir, Apache 2.0, ONNX, 384
numbers per text, about 90 MB, pinned by revision and checked by SHA-256;
`python -m hiringplug_ai.meaning.fetch` downloads it, `task setup` and the AI
image do so) runs in the worker: no AI provider, nothing sent away. It is
trained for search: what is searched for (a search, a job, a role read as its
family's work, a call section's description in the rough sort) is read with
the model's instruction in front (`model.QUERY`, `embed(query=True)`); what
is searched (a CV, a title someone holds, a profile, a call's sentence) and
the rest of a search ("finance roles", read as a CV would say it) without.
It replaced all-MiniLM-L6-v2 in 1.231.0: on a bench written after the rules
were tuned (IT, finance, sales, marketing, operations and HR) it ranks the
right people first more often (NDCG@10 0.875 against 0.835), at the same
speed and size. It has its own slot (`job_claim_kinds`), so
searches are read in a moment even while CVs are being read; searches first.
The other slots never take its jobs (`job_claim_except_kinds`), so reading a
whole company in the background never holds up CV reading or AI jobs. Nor
does an import (1.254.15): with two general slots or more, only the last one
takes upkeep and an import's work (`p_lowest` of `job_claim_except_kinds`,
migration 00346), so a CV someone uploads finds a slot while thousands from an
import are read, some of them waiting on the paid AI. That slot takes upkeep
(priority `low`, such as formatted CVs' previews made again) before the
import's (`lowest`), so upkeep that queues a few at a time goes on meanwhile. The
model uses at most half the cores (up to 4), without spinning while idle, and
reads texts in batches of about the same length.

The ONNX runtime is loaded only when the model is: reading the settings or
fetching the model does not load it. It has packages for Linux, Windows and
Apple-silicon Macs (macOS 14 or later); on an Intel Mac the worker installs
and runs without it, and search by meaning is off there (the app says so).

Before the model reads anything, `meaning/recruiter.py` reads it as a
recruiter would (rules tested in `tests/test_meaning_recruiter.py`):
abbreviations spelt out; tools and qualifications placed (`SKILLS`);
misleading titles explained (`MEANS`); a title's level (0 intern to 7
director); its job family (`meaning/families.py`: the head noun of the title
decides, "IT Project Manager" is project management; a broad family narrowed
in brackets, "HR Executive (Recruitment)"; a title that cannot say placed by
the work under it, `WORK_SIGNS`). A search is split into the role and the
rest ("headhunter | for finance roles"); work described ("someone who hired
engineers") is read by its family; a level counts only when the search names
one; a tool or code (S/4HANA) marks it exact. `families.NEAR` lists the
families a recruiter also looks at for each (sent with the search's reading):
the Go meaning module counts a candidate whose best title is in any other
family three quarters. CV passages (`meaning/passages.py`) leave out contact
lines, headings and the opening name lines.

A job is read as its title and the needs its description lists (up to 40,
`passages.needs`: not its benefits, nor facts such as "Full-time"); a list
(`eachLine`: a job's key requirements) line by line as it is written, each as
what is searched for, and nothing else about it.

A candidate is read as: each title's field (its family's work plus its own
words), each title with its work, the newest CV's passages, and the whole
profile. Go (`backend/internal/modules/meaning`) keeps the vectors in
PostgreSQL (pgvector, HNSW), gathers the nearest by each, compares them
exactly and ranks (`domain.go`; the same weights as
`tests/test_meaning_bench.py`, change both together). The model's name
carries the rules' version (`model.READING`): raising it makes every company
read everyone again, and searches are read again (cached by model). A new
model does the same; until someone is read again they are found by their
words only, and the search shows how many are read.

Each model compares texts on a scale of its own, while what a score says
(strong 0.65, good 0.5, shown from 0.38) was set on all-MiniLM-L6-v2's. Go
puts a model's scores on that scale (`meaning.ScaleOf`: mdbr-leaf-ir's times
1.25 plus 0.12, fitted on the benches so right and wrong answers spread as
they did; `SCALE` in the bench, change both together): the order is the
same, only what a score says moves. Only what the model compared is put on
its scale: someone it has not read yet is scored by their words alone.
Someone whose best title is in another field is at most a possible match,
however close the words; their score is left as it is (holding it below
good ranked worse on a bench held out from tuning).

The agency's verticals (software, data, DevOps, cyber security, sales,
marketing, finance, operations, compliance) have their typical titles, tools
and qualifications checked in `tests/test_meaning_verticals.py`.

Measured by three recruiter benches (`tests/meaning_bench_*.py`, made up):
NDCG@10 0.97 / 0.93 / 0.95 against 0.62 / 0.66 / 0.61 for keywords; bench C
was written after the rules were tuned and measured once (all-MiniLM-L6-v2
scored 0.97 / 0.95 / 0.96 on the benches its rules were tuned on). Set
`HP_SKIP_MEANING_TESTS=1` to skip the bench on a machine without the model.

## Call outcomes and the rough sort (built: `call_outcome.suggest`, `call_outcome.train`, 1.195.0)

Both use the meaning model above and nothing else: no AI provider, nothing
sent away, no AI allowance. Neither logs a word of a call (counts and ids
only).

**A call's outcome, learned.** Each week (and with `hp call-outcomes learn`)
Go's `call_outcome.gather` (notes module, run on the first company's queue)
reads the server's calls saved with an outcome, newest first, at most 4,000:
not sensitive, not a recorded call kept whole, not on a candidate or contact
in the Bin, not with a candidate who withdrew consent (privacy module); each
note's salary and money taken out (`redact.WithoutMoney`) and every number
hidden (`redact.WithoutNumbers`); a note over about 1,000 characters is
read by its start and its end, where how a call ended is often said, and a
suggestion reads a call the same way. Below 200 calls, or with fewer than two
outcomes, nothing is learned and no outcome is suggested. Otherwise it queues
`call_outcome.train` with the texts and outcomes (on the AI queue, so in the
job row until it is done; no names are taken out, as search by meaning reads
CVs). `jobs/call_outcome.py` reads them in batches of 256 (keeping its claim)
and `meaning/outcomes.py` learns a multinomial logistic regression on the 384
numbers (numpy, standardised, L2 0.05, 300 Adam steps): a fifth held out,
stratified (seed 7), for its accuracy against always guessing the commonest
outcome, then learned again on all; outcomes with fewer than 8 calls are left
out. Only the weights go back (`call_outcome.trained`, about 9 KB for six
outcomes), kept server-wide in `call_outcome_model` (one row, no company's
data), and suggest only when the accuracy beat that baseline by 5 points.

While a call is being written the web app asks
`POST /v1/notes/outcome-suggestions` (no more than once every few words, only
with a model that suggests): Go hides money and numbers as above and queues
`call_outcome.suggest`, which the meaning slot (`MEANING_KINDS`) reads into
the model's numbers in about 5 ms; Go (`notes/domain_outcome_model.go`) weighs
them and keeps an outcome only when the model is at least 45% sure and 15
points ahead of the next, and only for a model read with the same meaning
model (`model.WEIGHTS`, so a new one never mixes readings). The suggestion
holds the outcome alone, for its asker, for an hour.

**The AI's sort keeps every line it wrote** (`jobs/dictation_sort_answer.py`,
1.261.10): these are a recruiter's notes, so a line in the wrong box is better
than a line lost. `dictation.sort` reads its answer more loosely than the
other jobs do: "other" written inside the sections, a section given as a list
of points or called by its name on the page, a section of the AI's own, a key
written twice, a point that lost its key, keys after the end or an answer in
two halves are all kept, in their box when it is clear and else in Other
notes. An answer cut off or broken is still an error. Go checks the numbers in
Other notes as in every box (`Restore`), so nothing made up gets in.

**The notes show while the AI writes them** (`jobs/dictation_sort_parts.py`,
1.291.0): the sort's answer is streamed, and about once a second, when more of
it has come, the lines that are whole so far go to Go as `dictation.sort_part`
(core queue, `Deps.tell`: best effort, in a transaction of its own; a part that
gets lost costs nothing). A part is the answer's JSON cut after its last whole
line and closed there, read by the same reader as a whole answer, with Go's
placeholders in place of the codes; a line with a code nobody gave is left out.
Go adds it to `dictation_sort.result` while the sort is still under way
(`SoFar`: parts may come in any order, each section's longest text stands), the
page's next look shows it, and `dictation.sorted` takes the place of it all:
that answer is read, checked and saved exactly as before. When the AI has to be
asked once more, all of the first answer's lines are shown meanwhile. A
provider that cannot stream, and a note said aloud, come back whole.

**The AI cannot count the hidden numbers** (`jobs/dictation_sort_figures.py`,
1.261.11): Go hides them as ⟨1⟩, ⟨2⟩, ⟨3⟩ in the order of the text, and in 2 of
24 answers for a whole call the AI counted them itself instead of copying
them: after the first one it left out, every amount in the notes was a wrong
one, with nothing to show it. The worker therefore asks with codes in no order
(⟨r93⟩, ⟨z45⟩, ⟨f23⟩), all of one length, for as many numbers as Go can put back
(999), and turns them into Go's placeholders again in the answer. The letter
checks the digits after it, so a code with a character wrong, or two digits
changed over, is nobody's. What nobody gave becomes ⟨0⟩, which Go refuses;
other brackets, capitals and spaces are understood. A code without its
brackets is not guessed, it counts as lost; so do its digits alone beside the
words said with its number, for once the AI took them for the number itself
("the 93rd" for ⟨r93⟩). The examples in the prompts are codes no text gets. A
number said again in a call has the placeholder, and so the code, it had before
(`Mask`, 1.291.1): a call set for "8:15" said it four times, and with four pairs
of codes the AI could not tell that they were one time of day. A person's own
notes have one for each, as each has to come back.

Then each number's line in the notes is held against the words said round that
number, wherever in the call it was said, as far as the numbers beside it. When
a code was lost, a number of a person's own notes did not come back (Go wants
them all), or the numbers are mixed up (of six or more, over one in five, and
one, stand beside other words), the AI is asked once more, unless half of the
job's time is gone: the page would not wait for both. The better answer is
kept, never one with far fewer numbers: asked again for one number it had made
up, the AI wrote half as much, and ten facts of the call were gone. A call's
notes that still have a number nobody gave are used all the same, "(?)" in its
place (1.291.1; before, one in a hundred cost all of them): the call is there to
look it up. Neither answer is used when its numbers are mixed up, when over one
in five is nobody's, or when one is in a note that takes the place of the words
themselves: call notes are sorted roughly (below), a note stays as said. Both
answers' tokens are counted. The log has how many numbers there were, how many
were lost and the share, never the words.

**One question, not four** (tried on 28 Dec 2026, kept on the branch
`claude/call-notes-four`): a call's notes asked for in about four parts at the
same moment, each part by a question of its own with the whole call in it. On
eight made-up calls the real AI had them all written after 5 to 9 seconds
instead of 6 to 18, but for three times the tokens of the company's monthly
limit, with more said twice, more old values left standing (0.75 a call, one
question left 0.1 to 0.5), and with points that fell between two questions and
were in neither's answer. The first lines show after one to two seconds either
way (1.291.0), so one question stays.

What this does not see: two numbers side by side that the AI swapped; numbers
in the wrong places where there are fewer than six, in a part of a long call,
or in notes in another language than the call; and some of those in short
notes full of numbers. There only the codes guard them.

**The rough sort without the AI** (`meaning/rough_sort.py`): when
`dictation.sort` for call notes cannot ask the AI (Go sends `rough` when the
AI is off or its allowance used; the worker also falls back when the provider
fails or its answer is of no use; for a person's own notes, which are to come
back whole, one with nothing in it is such an answer, 1.308.1), the notes are
cut into sentences (full stops, question marks, Chinese and Japanese stops,
lines; a long run cut at a comma near 300 characters) and each goes, word for
word, to the section whose anchors are nearest in meaning: its label and
description, and for the built-in items a few things people say to them
(`meaning/call_sections.py`).
A section's anchors are read as what is searched for (the model's
instruction in front), the sentences as said. Below a likeness of 0.12 (small
talk is near 0, an answer 0.2 or more) a sentence goes to Other notes, unless it follows a
question, when it goes with that question's section (as does any answer of
three words or fewer). Hidden numbers are read as "a number" and put back by
Go as usual. The result says `rough`; Go records no AI use for it (only that
of an answer of no use before it) and the box says it is a rough sort to check.
With no meaning model the job answers why it could not sort, as before. A note
said aloud (not a call) still needs the AI. The model reads two calls at a
time: each takes it about three seconds of a processor, and a provider that
fails leaves every call that ended together to a rough sort at once, while
others are still being written down.

## A full call's summary (built: `call_summary.write`, 1.203.0)

When a full call is saved (a note of kind transcript: the whole call as
recorded) and an AI provider is set up, the notes module queues
`call_summary.write` in the same transaction, with the call as
`notes.SummaryText` leaves it: the "Call on … by …" line gone, emails, links
and phone numbers taken out (said in words too), and sentence by sentence (a
long one, a call with no full stops, in parts of ten words) salary and money
(`redact.WithoutMoney`) and amounts (`redact.WithoutAmounts`, "9 thousand"
too); in a sentence about pay every number, in words too ("eight point
five"), and within twelve words of it (where its answer is said: "Your
package? 8.5.") every number but years and counts of time ("1 month
notice").
`jobs/call_summary.py` asks the company's provider (in the lane, for five
minutes at most) for JSON, a list of short points per fixed heading
(situation, wants, availability, concerns, next_steps), and sends back only
those headings, in order, each point one plain line (at most 6 a heading, 300
characters a point; the specifics kept, 1.215.1), or why there is none. Go (`call_summary.written`) keeps it in
`call_summary` when it answers the run being written, cleaned again
(`notes.CleanSummary`, money taken out should any be there), and counts the
tokens as `call_notes`; a job given up marks it failed. **Summarize**
(`POST /v1/call-summaries/{noteId}`) asks again for a call with none or a
failed one (the next run). Logs and the audit log hold counts, never words.

**Memory**, measured with 4,000 made-up calls on all-MiniLM-L6-v2 (mdbr-leaf-ir
is about the same size, 207 MB loaded against 225 MB): the worker
is about 99 MB before the meaning model and 251 MB with it loaded (as for
search by meaning); learning peaks at about 333 MB (+80 MB) for some 12
seconds, and about 290 MB stays held by the allocator afterwards (+39 MB;
Python itself tracked a peak of 55 MB). Suggesting and the rough sort add
nothing beyond the model already loaded.

## A fix for a LinkedIn page that changed (built: `companion.suggest_fix`, 1.207.0)

When an owner or admin clicks **Suggest a fix** under *LinkedIn changed
<read>*, the companion module queues `companion.suggest_fix` (AI feature
`linkedin_fix`) with the read's page locations (only those it looked for) and
its kept page sample: elements with depth, classes, roles, keys and
LinkedIn's own words, every personal value already a shape. `jobs/companion_fix.py`
rebuilds the sample as a tree (BeautifulSoup) and counts what each place's
selectors find (soupsieve). With nothing missing it answers
`nothing_missing` without asking the AI (a selector cannot fix it). Else it
asks the agency's provider for at most 4 new selectors for each place that
found nothing, and keeps a suggestion only when every selector is safe
(the companion's own check: no markup, at most 300 characters) and readable,
and together they find something but not an absurd number (more than a third
of the sample, at least 10, at most 200). Since 1.229.2 each place also has a
kind (`jobs/companion_fix_kinds.py`: a name, a line of text, a result card, a
region, a control, a field, or any), and a selector is kept only when what it
finds is that kind of thing: a name or a line is one short line with no
button, picture or list inside (never the card around it), a card holds no
other result and none is inside another, a region is found a few times at
most, a control is pressable and holds no other, a field is a box to type
in; a name or line of a result (hr.cardName...) is inside one, one per card;
a link to a profile stays one. A place whose selectors find only something
else counts as gone too, and the AI is told each place's kind. (On 19
December 2026 a suggestion for Find HR's names found the link LinkedIn draws
around each whole card, and was offered: it is refused now.) A new page
location needs its kind (a test compares the list with
`pagelocations.json`). It sends back `proposed` (with the counts before and
after), `no_safe_fix` or `failed`; Go
(`companion.fix_suggested`) checks them again, records the tokens and keeps
the fix for the owner to apply or dismiss. Logs and the audit log hold keys
and counts, never the sample's words.

**Since 1.264.0** the job carries several pages (up to 5 the read failed on, 3
it only coped with, 3 it worked on, those with the elements each place
found), the places the read owns with what they use now, and whether the AI
may be asked (`aiReady`). HyPlug also queues it by itself when a read keeps
failing, or once a week when it only copes or is unsure (`domain_heal.go`
HealDue). The worker's parts:

| File (`jobs/`) | What it does |
|---|---|
| `companion_fix.py` | the job: which places are gone, candidates without the AI first, then the AI (2 rounds at most, the second told what was wrong with its first answer) |
| `companion_fix_table.py` | the place table and LinkedIn's words: copies of the server's `pagelocations.json` and `samplewords.json` (a test keeps them equal) |
| `companion_fix_page.py` | a sample as a tree, and which selectors may be offered (none of a class name a build made up) |
| `companion_fix_recipe.py` | runs **find recipes** as the companion's `findrecipe.js` does (the same cases: `testdata/recipecases.json`) |
| `companion_fix_seed.py` | candidates without the AI: the element a rescued or working page's read found; on a failing page, the one that says the same (the company asked for, LinkedIn's own words) or each known label and the words after it; found again by its lasting marks |
| `companion_fix_expect.py`, `companion_fix_kinds.py` | what each place must find: its kind, how many, inside which card, a link itself and not what stands in it, and on a page that worked the same elements as then |
| `companion_fix_reading.py` | what the values in use find on every page, each result's own places in it, what was read where the read worked, and so which places are gone (a page with more results than were found shows a result's place gone; the ad open beside a search, or companies LinkedIn suggests, are no results) |
| `companion_fix_tell.py` | what tells the right thing from another beside it: how a line looks (LinkedIn's words, a town's comma), whether a value goes by a place in a list alone, how much of the page stands outside a part |
| `companion_fix_score.py` | tries a candidate on every page: one wrong find on a page that worked refuses it; on one that failed, so does another company's name, a page with more results than it found, a line of a result for the result, another line of it or a badge for the line, the wrong kind of link, far less than the part held before while the rest stands beside it (a short page has no rest), or anything outside the panel or card the place is in; a page only a rescue read counts for nothing when it gave another company's name; a place inside one that is gone is fixed after it |
| `companion_fix_scored.py` | one candidate's outcome: whether the companion would take it, how likely it is to last, and its confidence (**high** needs every failing page right and a working page unchanged; one that goes by a place in a list alone, "the first paragraph", is never surer for a page from before the change) |
| `companion_fix_prompt.py` | what the AI is asked: the places gone, trimmed pages, and the form of its answer (selectors or recipes) |

What may be a value of a place at all (selectors or recipes, how many, for
which places) is the same on all three sides: `testdata/healcases.json` is
checked by Go (`CheckValue`), the companion (`validHeal`) and the worker
(`unusable`). A place that chooses what the companion clicks, types in or
scrolls to is never offered. With no provider the job still runs, without the
AI; a refused or missing key is the fix's reason, with its link to Settings ›
AI provider.

## Shared AI allowance

Every result that used the AI is recorded once in the AI use ledger
(`aiusage.Record`, by the record it was for and a run key fixed when the run
was queued and sent back with the result: `runKey` on `document.parse_cv`,
`checkId` on `aiprovider.check`). Every AI feature asks `aiusage.Remaining`
before it queues work: the company's monthly limit (tokens, or money at its
prices) less this month's ledger and the work still on its way.
Admissions count a provisional 1,000-token hold for each queued or running
AI operation. The hold covers the Python request and its Go result until actual
usage replaces it. One final request can use a balance under 1,000 tokens.
Actual token use is known after the model responds, so the allowance is an
admission limit with estimates. A feature's own monthly limit is held only
by that feature's own work in progress (`job_ai_inflight(kinds)`); the
month's and the day's by every feature's.

Before each paid call the worker asks again (`ai_allowance_reached()`,
migration 00220, cached five seconds per company and feature; it reads
`HP_AI_MONTHLY_TOKENS` and `HP_TIME_ZONE` to count as the API does): a job
queued within the allowance makes no call once the month's, today's or its
feature's own limit is reached meanwhile. A reached limit raises
`AllowanceReachedError`, a `PaidAIPausedError`, handled as paid AI paused
below (the rules alone, or an answer saying which limit).

The JobAdder archive's résumés are read by the rules; where an owner or admin
gave the AI a budget for some of them (1.254.15), the worker first takes the
most a résumé's calls could use from it (`jobadder_cv_ai_take()`, migration
00346, `cv_budget.py`), and reads by the rules alone when it is not covered or
cannot be asked. Besides the queue, the paid-AI switch, the heartbeat and
`ai_allowance_reached()`, it is the only thing the worker's role may call.

What a failed attempt spent is reported (`ai.attempt_spent`, with the
attempt's own `attemptId`, so a job tried again from attempt 1 counts each
attempt once): its answered calls' tokens, and for a call that timed out
(`ProviderTimeoutError`: the provider may have run it) the prompt's tokens
estimated locally (about four characters a token). An attempt that lost its
lease, whose result and its use were rolled back, reports its spend the same
way. A call that failed otherwise before any answer counts nothing.

## Paid AI paused, and failures for good (1.47.0)

`Deps.provider()` asks the server's paid-AI switch (`ai_paid_paused()`,
cached five seconds; `HP_AI_PAID=off` pauses it whatever the database says)
before it hands a handler any provider, the company's or the server's, and
the provider it hands asks again before every call, so a job of many calls
stops within seconds of a pause. Paused, it raises `PaidAIPausedError`, a
`ProviderError`: `parse_cv` and `read_jd` keep the rules' reading, the others
answer with why, and nothing is reported as the provider being down. Jobs
queued before the pause make no call either; a key check reports `paused`
(the key is not failed).

A download the file server answers with its own "not found" (404 with
`X-HyPlug-File: missing`) raises `FileMissingError` ("file missing": upload
it again); a 403 (the link expired, or was signed by another server) raises
`LinkExpiredError` ("link expired": read it again; the file is fine); both
are given up at once (`job_give_up`). A 404 or 410 from anything else (a
wrong `HP_INTERNAL_BASE_URL`), 5xx and network errors are retried. No
message carries the signed link. A link opens its file only while the job
carrying it runs (the link of a waiting, done, failed or held job answers 403).
When an AI job is dead, the database tells the Go
worker (`background_job.ended`), which ends what it was for: a document's
reading or PDF copy (see architecture.md, Background jobs). One whose link
no longer works is queued again with a new link first, whatever its kind
(a JD, a receipt, a LinkedIn PDF, a CV Studio CV too), unless the record
already has a job of that kind under way.

## Adding a job to the AI worker

1. Declare it in the module contract: `x-jobs: { thing.do: { queue: ai, payload: ThingDoJob } }`
   with the payload schema; run `task gen`.
2. Add `jobs/thing_do.py` with `run(payload, deps) -> list[FollowUp]`.
   Return the result job(s); don't write to the database.
3. Register it in `jobs/__init__.py` (`HANDLERS`). The contract-wiring tests
   fail until you do.
4. Test the logic with plain unit tests, and the handler with the fakes in
   `tests/test_jobs.py`.

## Interview prep (built: `interview_prep.write`)

`jobs/interview_prep.py` writes a job's interview prep in one call. Go sends the
job's title, location, description and newest ad (`interviewprep.JobText`:
lines repeated in both kept once, salary taken out by `redact.WithoutSalary`,
and any line with a currency amount, or an amount beside a pay word such as
package, budget, monthly or up to, dropped), the client's name, industry and
what it does, the 12 newest questions recorded at its interviews (not
archived) and an optional focus; the questions, their notes, the focus and
the client's description go through `redact.WithoutMoney`. The model is told
to give guidance, not answers, in short points: per question why it is asked,
3 or 4 steps, 1 or 2 example lines with [placeholders], trade-offs and
pitfalls, covering every recorded question, 14 questions at most. That fits
the 8000 tokens the answer may take; a longer one would be cut off.
`read()` clips every text and list to the contract's limits and drops items
without a question; an answer with no questions, unreadable JSON or a provider
error comes back as the reason, with the tokens used, on
`interview_prep.written`, where Go marks the prep done or failed.

## Receipts (expense claims)

`claim.read_receipt` reads a claim's receipt with the same extraction (a PDF's
text, OCR for photos and scans), then `parsing/receipt.py` finds, by rules (no
AI): the **date** (on a line saying "Date" if there is one; Malaysia writes the
day first; never ahead of tomorrow or over three years old), the **total** (a
grand total, amount due or total paid, else a total line, else what was paid;
subtotals, tax, rounding, cash given and change never count), the **currency**
(RM/MYR, S$/SGD, US$/USD and others), the **merchant** (a known brand, else the
first line that is not a heading or an address) and the **receipt type**: one
of the company's types, by the words its receipts say (`receipt_words.py`) or,
for a company's own type, the words of its name. Anything doubtful is left out
for the claimant to fill in. The answer, `claim.receipt_read`, fills only the
claim's empty fields, and the Go worker checks each value again.

