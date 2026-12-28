// Help topics on the daily recruiting work: candidates, search, jobs and the
// pipeline, interviews, offers, placements and invoices. Summarised from
// docs/features.md; keep them short and in the words the screens use.
import type { HelpTopic } from "./help";
import { CALL_AGAIN_HELP } from "./topicsCallAgain";
import { CV_LIST_HELP, TABLE_HELP } from "./topicsCvList";
import { CALL_HELP } from "./topicsCalls";
import { CLIENT_LINK_HELP } from "./topicsClientLink";
import { PROFILE_HELP } from "./topicsProfile";

export const RECRUITING_TOPICS: HelpTopic[] = [
  {
    id: "getting-started",
    title: "Getting started",
    summary: "The first things to set up, and how the app is laid out.",
    words: "start begin new setup set up first time checklist onboarding tour overview",
    links: [{ label: "Dashboard", href: "#/" }, { label: "Settings", href: "#/settings" }],
    sections: [
      {
        heading: "The getting-started checklist",
        needs: ["pipeline:read"],
        points: [
          "A new company sees a short checklist on the Dashboard: your company details, inviting your team, connecting your email, your first job, importing candidates and the AI provider.",
          "Each step links to its screen and ticks itself once it is done. You only see the steps your role can do.",
          "Hide it with the ✕ in its corner (Hide checklist). To see it again, use \"Show the getting-started checklist\" at the bottom of this help page.",
        ],
      },
      {
        heading: "Finding your way",
        points: [
          "The top bar has the main pages: Dashboard, Jobs, Candidates, Companies, Contacts, Placements and Leads; Reports, Import and Claims are under More.",
          "The icons on the right open Outlook Mail, the Calendar and your notifications (the bell), CVs you import from Outlook among them.",
          "Your name, at the right, opens Your account, Settings, this help and Sign out.",
          "Settings has a search box: type what you want to do, such as \"connect Outlook\" or \"who can see salary\".",
          "On a phone, the pages and your name (Settings, Help, Sign out) are under the Menu button.",
          "Your version of HyPlug is shown beside its name in the top bar.",
        ],
      },
    ],
  },
  {
    id: "add-candidates",
    title: "Add and import candidates",
    summary: "From CVs, LinkedIn PDFs, the LinkedIn companion, emails and spreadsheets (CSV or Excel).",
    words: "upload cv cvs resume resumes import bulk drop new candidate linkedin pdf csv excel xlsx spreadsheet companion extension careers applicants",
    needs: ["intake:create", "candidates:create"],
    links: [{ label: "Candidates", href: "#/candidates" }, { label: "Import", href: "#/import" }, { label: "LinkedIn companion", href: "#/companion" }],
    sections: [
      {
        heading: "From CVs",
        needs: ["intake:create"],
        points: [
          "Drop CV files anywhere on the Candidates page, on the Dashboard's \"Import profiles\", or on More › Import. Press Add CVs at the top of Candidates to pick files instead.",
          "PDF, Word (.docx and .doc), text, RTF, OpenDocument and photos or scans of a CV are read; scans are read with OCR.",
          "Each CV becomes a candidate owned by you, filled in from the CV: name, email, phone, location, nationality, current job, skills, work history and education.",
          "One check for duplicates, every way a candidate comes in (CVs, spreadsheets, applications, WhatsApp, Outlook, the LinkedIn companion): the same email, the same LinkedIn profile, or the same phone number with a name that agrees means someone already there, and the CV is added to them instead, filling only their empty fields. The same phone number with another name makes a new candidate, and the two are put on a list of possible duplicates to review. From a WhatsApp chat or an email, the chat's number or the sender's address fills an empty phone or email when their name agrees with the CV's.",
          "Choose the source first: click its logo beside Source (hover over a logo to see its name), e.g. LinkedIn or JobStreet. The import shows each file's progress with a link to each candidate. Very many files at once: when reading them would take more than a quarter of what is left of this month's AI, HyPlug says so first and offers its free rules instead.",
        ],
      },
      {
        heading: "From LinkedIn",
        needs: ["intake:create"],
        points: [
          "On a LinkedIn profile choose More › Save to PDF, then import the PDF like a CV.",
          "Or install the LinkedIn companion (Settings › LinkedIn companion) to add the profile you are looking at in one click, or paste a profile's link on Import and press Get PDF. If LinkedIn is slow or does not give it, Add them by hand opens a short form with their link in it; drop their CV on their page later.",
        ],
      },
      {
        heading: "From a spreadsheet (CSV or Excel)",
        needs: ["candidates:create"],
        points: [
          "More › Import › From a spreadsheet takes a CSV file or an Excel file (.xlsx; its first sheet). An old .xls file: save it as .xlsx first.",
          "Columns are matched to fields by their names (Full Name, E-mail, Mobile Number, ...); check and change the matches before importing.",
          "Every row gets the same checks as the forms. A candidate already there (the same email, LinkedIn profile, or phone and name) shows as \"already there\" with a link: their empty fields are filled from the row, nothing they have is changed. Rows to fix can be downloaded, corrected and imported again.",
          "Companies and contacts can be imported the same way; contacts find their company by name.",
        ],
      },
      {
        heading: "Other ways in",
        points: [
          "CVs attached to emails can be imported from Outlook Mail.",
          "People who apply on your careers page or through a job board link are added to the job by themselves.",
        ],
      },
    ],
  },
  {
    id: "search",
    title: "Search for candidates",
    summary: "Quick search, boolean search, the advanced filters and AI search.",
    words: "find look up boolean and or not near filters advanced ai search jd shortlist full resume read cvs cv beside list table view preview pdf phone email name keyword",
    needs: ["candidates:read"],
    links: [{ label: "Candidates", href: "#/candidates" }, { label: "AI search", href: "#/candidates/ai-search" }],
    sections: [
      {
        heading: "Quick search",
        points: [
          "The search on the Dashboard finds candidates, jobs, companies and contacts as you type.",
          "Type a name, an email or a phone number in any format (012-345 6789 or +60123456789); alternate ones are found too. Separate several with commas.",
          "\"name - company\" (a dash with spaces) keeps only people who work or worked at that company.",
        ],
      },
      {
        heading: "Boolean search",
        points: [
          "Type AND, OR, NOT (in capitals) in the Candidates search bar: it turns blue with a BOOLEAN badge and searches CVs and profiles.",
          "Use \"quotes\" for a phrase, manag* for any ending, and SAP NEAR/3 planning for words close together.",
          "Example: SAP AND (BW OR BPC) NOT internship.",
        ],
      },
      {
        heading: "Advanced search (Filters)",
        points: [
          "The funnel opens Filters: status, work authorization, nationality, where they live, source, industry, IT skills, certifications, tags, notice period, expected salary and when they were last updated.",
          "Owner, in the search bar, shows only the candidates of the people you tick: Me, one or more teammates, No owner, or Former teammates (who have left but still own candidates). It is kept in the address and works with every filter.",
          "Each result says whether the words were found in the CV or the profile, and opening a candidate marks the words in their CV.",
        ],
      },
      TABLE_HELP,
      CV_LIST_HELP,
      {
        heading: "AI search",
        needs: ["matching:create"],
        points: [
          "Candidates › AI search: drop the client's JD (or paste it) and the AI ranks your best-matching candidates from 0 to 100, with reasons and gaps.",
          "It also writes a boolean for the job; \"Use it\" puts it in the search.",
          "Under the shortlist, \"Rank the next\" (10, 15 or 20) has the AI rank the next candidates the search found; they join the same list, best first, marked New.",
          "Names, contact details and salaries are never sent to the AI. It needs the AI provider to be set up.",
        ],
      },
    ],
  },
  {
    id: "candidate-page",
    title: "A candidate's page and CVs",
    summary: "Status, work rights, details and tags, CVs, reading details from a CV, formatted and blind CVs.",
    words: "profile details tag tags source industry industries specialization skill skills certification certifications edit profile cv files format formatted blind cv studio alignment justified paragraphs summary compare read details review status work authorization salary notes edit note edit call edited activity reference check referee letter upload where now last contact jobs stage screening call update call record recording end notice period interview job description jd beside",
    needs: ["candidates:read"],
    links: [{ label: "Candidates", href: "#/candidates" }, { label: "CV templates", href: "#/cv-templates" }],
    sections: [
      ...PROFILE_HELP,
      {
        heading: "Notes and calls",
        needs: ["notes:read"],
        points: [
          "While you record a call (Record call), press Save once: it ends the recording, reads the last words, saves the call and opens the profile. To read the notes before you save, press Sort into the boxes: they fill in line by line. A (?) in them is a number the AI was not sure of: look it up in the Full call under the boxes and type it in. Names HyPlug knows for that call (the person, their employers, the client and its people) are written as it spells them.",
          "Edit (the pencil on a note in Notes and activity) changes a saved note or call in place: a call opens in the sections it was written in, with the colleagues who joined a meeting or interview; a note is edited where it is. Your own, or anyone's for an owner or admin.",
          "Its date and kind stay as logged, so the dashboard and reports count it as before: editing never adds a call. A whole recorded call and WhatsApp messages brought in cannot be edited.",
          "The note then says who edited it and when (\"Edited 9 Dec by Aisyah\"); the record's Activity says what was edited, never the words. If someone else saved it while you were editing, you are asked to reload first.",
        ],
      },
      {
        heading: "CVs and files",
        points: [
          "CV & files shows each CV as it looks. \"CV beside\" keeps the CV on the right while you read the details.",
          "Read details reads a CV; Review details shows what the CV says next to the profile, and \"Use ticked details\" saves it.",
          "Compare side by side shows two CVs and what they disagree on: the check before sending a formatted CV.",
        ],
      },
      ...CALL_HELP,
      {
        heading: "Formatted and blind CVs",
        needs: ["cvformats:create"],
        points: [
          "\"Make formatted CV\" lays the CV out in your agency's template, from their CV (with the AI) or from their profile (with a Word template). From their CV, HyPlug remembers how you like it: once you format one, the next says \"As last time: justified paragraphs, detailed summary, technology focus\" instead of asking, on any computer and for several CVs at once. Press Change for something else; that is kept from then on.",
          "Blind leaves out the name and contact details and describes employers instead of naming them.",
          "✎ on a formatted CV opens it as its page: type on it, bold, indent, add or remove a job, then Save. It is laid out again in the same template; a blind one is checked for the candidate first. Call notes beside it shows the candidate's calls and the AI summary of each recorded call (Call summary), salary left out. Bola has a tab there too: ask it to write, shorten or check a part, then Copy its words into the CV.",
          "When your server has the Word editor, ✎ opens the CV's Word file in it instead (any formatted CV); closing it saves it in its place. A blind one is checked first; one not saved is kept to open again and fix.",
          "A candidate keeps up to three formatted and four other CVs; adding one more asks which to replace.",
        ],
      },
    ],
  },
  {
    id: "jobs-pipeline",
    title: "Jobs and the pipeline",
    summary: "Add a job (from the client's JD), move candidates through the stages, and advertise it.",
    words: "job order vacancy requisition jd job description stage stages board steps move submit shortlist reject withdraw careers page job board ad advert client link send share cv blind hide name call again old past previous ready to move revive reconnect",
    needs: ["jobs:read"],
    links: [{ label: "Jobs", href: "#/jobs" }, { label: "Pipeline stages", href: "#/settings/stages" }],
    sections: [
      {
        heading: "Add a job", needs: ["jobs:create"],
        points: [
          "Jobs › Add job (the + button). Drop the client's job description (PDF or Word) and the form is filled in from it.",
          "A job has its company and hiring contact, title, status (open, on hold, filled, closed), location and work type.",
          "The salary budget is seen only by roles that may see salaries.",
        ],
      },
      {
        heading: "The pipeline",
        points: [
          "Each candidate on a job moves through the stages: applied, screening, submitted, interview, offer, placed (or rejected or withdrawn; a reason is optional).",
          "Steps shows the stages as a funnel with the people waiting longest first, each with a button for the usual next step. Rejected, left of it, takes one off in one press, with Undo above the list; to keep a reason, choose Rejected under Move to. Board shows a column per stage: drag a line to move it.",
          "Click several people to email or move them together. Closed ones are listed below and can be reopened.",
          "Add someone to a job from their page (Add to job), from search results (+ Add to job), or under \"Possible candidates\" on the job.",
        ],
      },
      CLIENT_LINK_HELP,
      {
        heading: "Pipeline stages",
        needs: ["pipeline.templates:manage"],
        points: [
          "Settings › Pipeline stages changes the names and steps of your pipeline.",
          "Each stage falls under a category (1st, 2nd or Final Interview...), which reports count by and a candidate's stage shows. Owners, and roles given the right, rename, add and order the categories there.",
        ],
      },
      {
        heading: "Advertise it", needs: ["jobs:update"],
        points: [
          "Write the job ad on the job's page; every ad is also shown blind (without the client's name).",
          "Publish on careers page, on the ad, puts it up (its status takes it down). Each published ad has a link to post on job boards; applicants come straight into the job.",
          "On the job's Job ads, one link opens the job's own ad on your careers page and the globe opens the whole page; Jobs has a Careers page button too.",
        ],
      },
      CALL_AGAIN_HELP, // last, so the parts before keep their numbers
    ],
  },
  {
    id: "interviews-calendar",
    title: "Interviews and the calendar",
    summary: "Schedule interviews, give feedback, use the calendar and booking links.",
    words: "interview schedule book meeting calendar outlook teams zoom meet feedback reminder booking link calendly availability ics",
    needs: ["interviews:read", "calendars:use", "scheduling:use"],
    links: [{ label: "Calendar", href: "#/calendar" }, { label: "Your account", href: "#/account" }],
    sections: [
      {
        heading: "Schedule an interview",
        needs: ["interviews:schedule"],
        points: [
          "On the candidate's job choose Interview: the date and time, Teams, Google Meet, Zoom, in person or by phone, the interviewers and instructions.",
          "An interviewer already busy at that time shows as a clash; \"Schedule anyway\" overrides it.",
          "Interviewers get an email reminder the day before. The calendar icon on an interview (Add to calendar) gives an .ics file for Outlook, Google or Apple Calendar; the icons beside it edit the interview, email the candidate, and mark it done, did not come or cancelled.",
          "Changing an interview changes the candidate's Outlook invitation with it, its message too: press Send update. One saved without an invitation offers Send or Save without inviting. The interview says whether its invitation is in Outlook; if it is not, you see why, with Send again.",
        ],
      },
      {
        heading: "Feedback",
        needs: ["interviews:feedback"],
        points: [
          "After the interview each interviewer gives strong yes, yes, no or strong no with comments.",
          "You see your colleagues' feedback only after giving your own, so the first opinion does not steer the rest.",
          "The Dashboard's Today list shows your interviews of the next two weeks, the feedback you owe, and an interview with no feedback from the client.",
        ],
      },
      {
        heading: "The calendar",
        needs: ["calendars:use"],
        points: [
          "The calendar icon in the top bar opens it (day, week, month or agenda). Point at the icon and click Dock to keep it on the right while you work (Outlook's icon does the same for the mail); Open full calendar brings it back.",
          "Today opens a small calendar: pick any date to go to it (‹ › change the month), or Go to today.",
          "Connect your Microsoft calendar to see busy times when scheduling. Reminders you ask Bola for show here too; an all-day one is shown as free, so it takes none of your booking times.",
          "Every change you save on an invite goes to Outlook, also text and people added later, on a Teams meeting too. Should Outlook not have an invite as it is in HyPlug, the Calendar page says so at the top, with the reason: click it to see it, or press Send again. Send all sends them in one go.",
        ],
      },
      {
        heading: "Booking links",
        needs: ["scheduling:use"],
        points: [
          "Set your hours under Settings › Your account › Booking hours.",
          "In an email to a candidate, \"+ Booking link\" adds a link where they pick a time that suits them.",
        ],
      },
    ],
  },
  {
    id: "offers-placements",
    title: "Offers, placements and invoices",
    summary: "Keep the offered salary on record, record the placement and its fee, and send the invoice.",
    words: "offer remove withdraw approve approval placement placed fee invoice billing guarantee replacement retainer paid overdue po terms of business sst",
    needs: ["offers:read", "placements:read"],
    links: [{ label: "Placements", href: "#/placements" }, { label: "Invoicing", href: "#/invoicing" }],
    sections: [
      {
        heading: "Offers",
        needs: ["offers:read"],
        points: [
          "On a candidate's job (from submitted on), Make offer keeps the salary, start date, the day to answer by and other terms, as your agency's own record: HyPlug sends it to nobody. The pencil changes it; Remove offer, in the same form, takes away one entered on the wrong person.",
          "An offer needs nobody's approval. One that was already waiting for it can still be approved or sent back by owners, admins and hiring managers, from their Dashboard's Today list; changing it with the pencil ends the wait.",
          "An offer with an Answer by day shows in your Today list from 2 days before, until the candidate is placed, rejected or withdrawn. When they accept, press Record placement.",
        ],
      },
      {
        heading: "Placements",
        needs: ["placements:read"],
        points: [
          "At the offer stage, Record placement: the start date, guarantee period, the recruiter credited, the salary and the fee (a % of the yearly salary or a fixed amount).",
          "Recording the placement marks the candidate Placed, makes the salary agreed (or, without one, the salary offered) their current salary and clears their expected salary; a later screening call sets both again, an update call what is given on it.",
          "The fee starts from the client's terms of business (on the company's page) and can be changed for that placement.",
          "The Placements page shows starts, guarantees ending, invoices not sent and overdue, with the fees billed and paid.",
          "If someone leaves within the guarantee, mark it fell through: the client is owed a replacement until you mark it provided or refunded.",
        ],
      },
      {
        heading: "Invoices",
        needs: ["placements:read"],
        points: [
          "Settings › Invoicing holds your invoice template: your company's details, bank details, numbering, tax such as SST and the email that sends it.",
          "On the start date the invoice is numbered, made as a PDF and emailed to the client's contact. \"Send invoice now\" does it at once.",
          "Salaries and fees are seen only by roles allowed to see them.",
        ],
      },
    ],
  },
];
