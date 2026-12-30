// Help topics on clients, communication and the tools around the work:
// companies and contacts, email, WhatsApp, folders, duplicates,
// notifications, exports, reports, AI, automations, claims and leads.
// Summarised from docs/features.md; keep them short and in the screens' words.
import type { HelpTopic } from "./help";
import { CLAIMS_TOPIC } from "./topicsClaims";
import { EXPORTS_TOPIC } from "./topicsExports";
import { LEADS_TOPIC } from "./topicsLeads";
import { VIEWS_TOPIC } from "./topicsViews";

export const TOOL_TOPICS: HelpTopic[] = [
  {
    id: "companies-contacts",
    title: "Companies and contacts",
    summary: "Your clients and the people there: add them, fill them in from the website, verify emails.",
    words: "client clients company companies contact contacts hiring manager hr email verifier verify website autofill terms of business find hr business development bd call update call client meeting details beside the list meeting record who joined attendees colleagues joined edit call edit meeting owner owners whose mine filter former left",
    needs: ["companies:read", "contacts:read"],
    links: [{ label: "Companies", href: "#/companies" }, { label: "Contacts", href: "#/contacts" }],
    sections: [
      {
        heading: "Companies",
        needs: ["companies:read"],
        points: [
          "Companies › Add company. Find on LinkedIn fills it in with the LinkedIn companion; when LinkedIn is slow or finds nothing, Fill it in by hand takes you to the first empty box. A company added without its LinkedIn page has Find on LinkedIn too, in Edit company: it fills only the empty boxes. \"Fill in from website\" on its page reads its website for the details.",
          "Industries (Add company, or the pencil on its page): press the box and pick from your favourites, press an industry for its subindustries, or type part of a name. With several, press one's name for Make current; × takes it out.",
          "A company's page has its contacts, jobs, terms of business (fee rates by salary), benefits and documents. Drop the signed terms under Terms of business, or give them to Bola, and the form opens filled in for you to check.",
          "Each company's row shows its open jobs (or, with none, how many job ads it has out), how many you have placed there, your fee and the last contact; its buttons open its contacts or a new job. Each contact's shows their company's open jobs, their role, and how to reach them: call, WhatsApp or email from the row. Last contact turns amber after 60 days.",
          "Columns (a small icon over the list) picks which columns the Companies and Contacts lists show, and in which order. Press a column's heading, such as Name, Role or Category, to sort the whole list by it; press again for Z to A, and a third time for newest first. Both are remembered in this browser.",
          "In the Companies list, each company's initials are in a circle of its category's colour (Signed client, Prospective client, Unknown…); in Contacts, each contact's in their role's (HR, Hiring manager…). Click a company's category on its row to pick another: it is saved at once.",
          "Each company has an owner: whoever added it, shown under Companies on its page and changeable there by anyone who may edit it (or Nobody).",
          "Owner in the Companies search bar shows only the companies of the people you tick: Me, teammates, No owner or Former teammates (someone who has left keeps what they owned until it is given to someone else). It works with every other filter and the export.",
        ],
      },
      {
        heading: "The details beside the list",
        points: [
          "Table | Details, at the top of Contacts and Companies, picks how the list is shown, and is remembered in this browser. With Details, press a name and everything on it opens beside the list. Previous and Next, or the arrow keys, go through them.",
          "A contact shows their company, its open jobs and how far each is, whether their email works, and their numbers, with Email, WhatsApp and Call at the top. Candidates you could send them names those the AI's check of an open job found fitting; opening a contact starts no new check.",
          "A company shows its open jobs and how many candidates are in process, how many you have placed there, your fee, the last contact and the people there, with Create job and Find HR at the top.",
          "Notes and Activity are tabs on the right, and the box to write a note is always under them. Press the round initials in the list to choose people for an email or a folder.",
        ],
      },
      {
        heading: "Contacts",
        needs: ["contacts:read"],
        points: [
          "Contacts › Add contact, or add one from the company's page. Choose the company, type their name in Search LinkedIn for the contact and press Search: the people LinkedIn finds there are listed in the form, and the one you pick fills in the name, title and link (this needs the LinkedIn companion; without it the search opens in a new tab). Another firm of that name? Not this company? lets you choose. Not in the list? Search all of LinkedIn is under it. You can also paste their LinkedIn link. When LinkedIn cannot show them, Fill it in by hand: nothing you typed is lost.",
          "Verify email checks whether an address would receive mail; a contact who left the company is flagged.",
          "Each contact has an owner too, whoever added them, changeable on their page; Owner in the Contacts search bar filters by one or more owners.",
          "A contact's page has Emails: write to them with your templates and see what was sent.",
          "The briefcase, phone and meeting icons on a contact's page open a Business development call, an Update call and a Client meeting: speak or record it (Record call): its words go into Call notes, the other boxes stay yours to type in, and Sort into the boxes puts them in its sections when you ask. Each is saved on the contact; the calls count as Client calls in the activity report and a meeting as a Client meeting. The sections are in Settings › Dropdowns & categories.",
          "A Client meeting (and a candidate's Internal interview) has Colleagues who joined: pick the colleagues from your team who were there (not the client's people, who go under Who attended), up to ten. Each is told in their bell once you save it, and it counts on their dashboard and in reports as it does on yours, so no one keys it in again; a team's total counts it once. The saved note says which colleagues joined; whoever wrote it, or an owner or admin, can change it there.",
          "Edit (the pencil on a saved call or meeting in Notes and activity) opens it in its sections, with the colleagues who joined, to change what was written: its date and kind stay, so the dashboard's counts do not change.",
        ],
      },
    ],
  },
  {
    id: "emails",
    title: "Emails and templates",
    summary: "Connect your mailbox, write emails from any record, and use templates with fields.",
    words: "email mail outlook gmail microsoft google smtp connect mailbox send template templates fields signature bulk mass mailshot client ai write reply forward table row column insert add delete line spacing paragraph space meeting invitation invite accept decline tentative",
    needs: ["emails:send"],
    links: [
      { label: "Email connection", href: "#/email-connection" },
      { label: "Email templates", href: "#/email-templates" },
      { label: "Outlook Mail", href: "#/outlook" },
    ],
    sections: [
      {
        heading: "Connect your email",
        points: [
          "Settings › Email connection: sign in with Microsoft (Outlook) or Google, or enter your mail server's details. Emails then go from your own address.",
          "Your signature is under Settings › Your account.",
        ],
      },
      {
        heading: "Write an email",
        points: [
          "\"Email candidate\" on a candidate's page, \"Write email\" on a contact's page, or tick several on a list and choose Email each separately: each person gets their own copy.",
          "\"Email client\" sends a client one or more candidates with the details you choose and their CVs attached.",
          "Insert field puts a field such as [First name] where the cursor is; it is filled in for each person.",
          "Line spacing (the lines with an up and down arrow) sets 1.0 to 3.0 for the paragraph you are in, or for all you selected, and adds or removes the space before and after it. Select everything first for the whole message.",
          "Insert table (the grid icon): point at the size you want or type the columns and rows (up to 12 by 50), and tick whether the first row is a heading. The table goes where the cursor is, as wide as the email.",
          "Click in any table in the email (yours, the candidates table, or one you pasted) and its tools show: add a row above or below, a column left or right, delete the row, the column or the table, and colour cells or lines. Tab moves from cell to cell, and in the last cell adds a row. Drag a column's right edge to change its width: the next candidates table you insert has the widths you set. Ctrl+Z undoes each step.",
          "With the AI set up, ✦ AI writes a draft, improves yours or answers their email.",
        ],
      },
      {
        heading: "Templates",
        points: [
          "Settings › Email templates holds the company's templates, which everyone sees, and your own, which only you see. Both are ready in every email window, with fields filled in for the person you write to.",
          "Writing an email? The + beside Template keeps it as your own template. Admins add company templates in Settings, and choose Everyone in the company or Only me.",
          "Outlook Mail (the envelope icon) shows your mailbox inside HyPlug. Docked on the right, an email you start from it opens in the same place; drag its left edge for more room. Close the dock while writing and the email is kept in Drafts.",
          "In Outlook Mail, Forward opens the draft at once, as in Outlook: choose who it goes to, and cut or change any part of the forwarded email below.",
          "A meeting invitation in Outlook Mail shows the meeting's time, place and organiser above the email, with Accept, Tentative and Decline (Add a note sends the organiser a few words). Change response answers again. Answering uses your Outlook calendar: connect it in Calendar with the same Microsoft account.",
        ],
      },
    ],
  },
  {
    id: "whatsapp",
    title: "WhatsApp",
    summary: "Message a candidate or contact on WhatsApp, from a template.",
    words: "whatsapp chat message text phone mobile wa me template private jd job description link expired",
    needs: ["emails:send"],
    links: [{ label: "WhatsApp templates", href: "#/whatsapp-templates" }],
    sections: [
      {
        heading: "Send a WhatsApp message",
        points: [
          "The green chat button beside a candidate's phone or a contact's mobile opens a message: blank or from a template, filled in with their name and the job.",
          "\"JD link\" puts in a link to the job's description: your ad on the careers page, or a private link to the original JD (it may name the client). The private link opens for at least 90 days, and for 90 more each time it is opened; it ends sooner if you delete that JD or its job.",
          "\"Open in WhatsApp\" opens your own WhatsApp with the message typed in, and keeps it on their timeline as a WhatsApp note.",
          "HyPlug sends nothing itself, so no WhatsApp Business account is needed. Salary is never filled in.",
          "Settings › WhatsApp templates holds your own templates (three to start with). Only you see and use them; colleagues have theirs.",
        ],
      },
      {
        heading: "Your own WhatsApp templates",
        needs: ["emails.templates:create"],
        points: ["Add, change and delete them in Settings › WhatsApp templates, or under Templates in the message window. Save as template there keeps what you wrote for any candidate or contact: this person's name and job become fields."],
      },
    ],
  },
  VIEWS_TOPIC,
  {
    id: "folders",
    title: "Folders",
    summary: "Group candidates, companies or contacts in folders and share them.",
    words: "folder folders group list shortlist share tabs collection",
    needs: ["folders:use"],
    links: [{ label: "Candidates", href: "#/candidates" }, { label: "Companies", href: "#/companies" }, { label: "Contacts", href: "#/contacts" }],
    sections: [
      {
        heading: "Use folders",
        points: [
          "The folder button above the Candidates, Companies and Contacts lists, on the right, shows your folders; press it again to put them away. \"+ New folder\" makes one.",
          "Choose rows (a click anywhere on them, Shift+click, Ctrl+A), then Add to folder; or drag a row by its name: your folders come in sight, so that you can drop it on one.",
          "Search and filters still work inside a folder. Deleting a folder never deletes the records in it.",
          "Share a folder with anyone in your agency; they can add and remove records, only you rename, share or delete it.",
        ],
      },
    ],
  },
  {
    id: "duplicates",
    title: "Duplicates and merging",
    summary: "Spot the same person or company twice and merge them into one.",
    words: "duplicate duplicates double twice same merge combine dedupe dedup similar undo unmerge not the same person",
    needs: ["candidates:read", "companies:read", "contacts:read"],
    links: [{ label: "Duplicate companies", href: "#/companies/duplicates" }, { label: "Duplicate contacts", href: "#/contacts/duplicates" }],
    sections: [
      {
        heading: "Candidates",
        needs: ["candidates:read"],
        points: [
          "Two candidates cannot have the same email: adding one names the candidate who has it.",
          "A candidate's page warns about others with the same phone (or alternate phone) or a very similar name.",
          "Merge moves the duplicate's CVs, jobs and notes into the one you keep and fills its empty fields.",
          "\"Possible duplicates\" over the Candidates list (for those who may merge) lists every pair with the same phone, email or LinkedIn profile, or a name alike, side by side. \"Not the same person\" takes a pair off the list for good.",
          "A merge can be undone for 30 days: \"Undo merge\" on the kept candidate's history, or Settings › Merged candidates. The duplicate comes back with their own CVs, notes, jobs and links, unless something changed since. After 30 days they are deleted for good.",
        ],
      },
      {
        heading: "Companies and contacts",
        needs: ["companies:read", "contacts:read"],
        points: [
          "A company's or contact's page warns about possible duplicates (the same website, LinkedIn page or mobile, or a name much alike).",
          "\"Possible duplicates\" over the Companies and Contacts lists shows every group across the agency.",
          "\"Merge into this one\" keeps one record and moves the other's contacts, jobs, emails, notes and documents to it.",
        ],
      },
    ],
  },
  {
    id: "notifications",
    title: "Notifications: the bell and the morning email",
    summary: "What needs you today, in the top bar and by email at 8:00.",
    words: "notification notifications bell alert alerts reminder morning email digest new applicants tasks due profile created job created upload mention mentioned tag tagged @ at sign note teammate",
    needs: ["notifications:read"],
    links: [{ label: "Your account", href: "#/account" }],
    sections: [
      {
        heading: "The bell",
        points: [
          "The bell in the top bar lists what needs you: new applicants on your jobs, tasks due today or overdue and your interviews today and tomorrow.",
          "It also says when a CV you uploaded (any way) became a profile, and when a job you made from a job description is created.",
          "Tag a teammate in a note by typing @ and picking their name (on a candidate, contact, company or job): they get \"X mentioned you in a note on Y\", which opens that note. Only teammates who can see the record are offered; with Sensitive ticked, only those who may read sensitive notes.",
          "Picked under Colleagues who joined on a client meeting or an internal interview, a colleague gets \"X tagged you on a client meeting with Y\", which opens it. Replies to your notes, and to notes you replied to or are tagged in, are told as well (see Notes and replies).",
          "A red number shows what is new since you last opened it. Each item opens the candidate.",
        ],
      },
      {
        heading: "The morning email",
        points: [
          "At 8:00 you get the same list by email, only on mornings when there is something. A note that tags you, one with replies, or a meeting you are tagged on, is named there, but its words stay in HyPlug.",
          "Settings › Your account › Notifications has a switch for each kind and for the morning email.",
        ],
      },
    ],
  },
  EXPORTS_TOPIC,
  {
    id: "reports",
    title: "Dashboard and reports",
    summary: "This week's numbers, who waits too long, conversion, sources, placements and time to fill.",
    words: "report reports dashboard numbers kpi conversion sources time to fill placements per recruiter stats statistics market map activity calls candidate calls client calls client meetings internal interviews cvs sent list",
    needs: ["pipeline:read", "reports:read"],
    links: [{ label: "Dashboard", href: "#/" }, { label: "Reports", href: "#/reports" }],
    sections: [
      {
        heading: "The Dashboard",
        needs: ["pipeline:read"],
        points: [
          "The Today list (five rows at a time: scroll inside it for the rest) and your open jobs with how many are at each stage.",
          "Today: your own agenda and work, best first, in one list: offers to be answered within 2 days, on your jobs or that you made, the client's answers on your shortlist links, new applicants on your jobs, your interviews, emails waiting for your approval, a client or candidates gone quiet, notes that tag you, your tasks and the follow-ups of the leads you follow up. A teammate's work is on their list, not yours. Filter it by Candidates, Clients, Approvals or Tasks.",
          "Each row has one main button (Call copies their number, Tell and Send chaser open the email with a message drafted, the others open the record) and may have Later (later today, tomorrow or next week), Stop (no more chasers for it) or Not a fit. Nothing is sent until you send it from the email.",
          "Done is on every row: it takes the row off your own list only (an email still waits for your approval, a candidate stays where they are) but ticks a task off and counts a lead's follow-up as sent. The row is back only if something new happens to it. Done today lists what you did, and Archive, beside the filters, the last 30 days by day; Put back returns a row.",
          "Drag a block by its handle to put it where you want it; \"Reset order\" puts them back. Click a number in the open jobs to open that job at that stage.",
          "Click a number in Your activity (candidate and client calls, client meetings, internal interviews, CVs sent, interviews, placements) to see what is behind it, right under it: who, which job, when and how. Click it again to close.",
        ],
      },
      {
        heading: "Reports",
        needs: ["reports:read"],
        points: [
          "More › Reports, for the last 90 days, this year, last year or your own dates.",
          "Pipeline conversion, applications and placements by source, placements and fees per recruiter, and time to fill; in Performance, click any number to see what is behind it, right under the table (click again or press Escape to close).",
        ],
      },
    ],
  },
  {
    id: "ai",
    title: "AI features and the AI provider",
    summary: "The assistant, CV vs job match, AI search and formatted CVs, and how to switch the AI on.",
    words: "ai artificial intelligence assistant chatgpt openai claude deepseek qwen provider api key match score fit possible candidates cv auto check not a fit seniority level learn learning machine likely score",
    links: [{ label: "AI provider", href: "#/ai-provider" }],
    sections: [
      {
        heading: "What the AI does",
        points: [
          "Bola is the AI assistant: with a candidate or a job open, ask it about them, or anything else (a skill, a company, what to ask). Catch me up and Gaps and red flags are above its box (see Ask Bola).",
          "Answers never say which AI wrote them: the provider is named only in Settings › AI provider.",
          "Each candidate on a job gets a fit score with reasons quoting the job and the CV.",
          "AI search ranks candidates against a JD, and \"Make formatted CV\" lays a CV out in your template.",
          "Names, contact details and salaries are never sent to the AI, but for one thing: ask Bola for a salary, a client's fee or a note, and what your role may see of it goes to the AI to answer you (see Ask Bola).",
        ],
      },
      {
        heading: "New CVs checked against open jobs",
        needs: ["matching:read"],
        points: [
          "Each new profile (and each newer CV of theirs) is read by the AI against its closest open jobs, and each new or changed job against its top possible candidates.",
          "Under the job's Possible candidates the AI's score and one line on level and job function come first; those it scored under 40 fold away under Not a fit, with its reason.",
          "Strong fits (70 or more) come as match alerts from Bola. Without the AI, someone two or more levels away or in another job function is moved down the list.",
          "Owners choose it in Settings › AI provider (Checking new CVs), with the most checks a day. Each pair is checked once, until the CV or the job changes.",
          "HyPlug learns from the AI's scores and reasons every night, and remembers what the AI said about each person on other jobs: candidates the AI has not read yet show a likely score (~72, in a dashed circle) with why, and come in that order. It costs no AI use, and learns only from the AI, never from what your team decides.",
          "The likely score goes by the whole job description, line by line, not only the title, and by the job's key requirements (month-end closing, ACCA). The AI lists those when it first reads the job, and they show above the likely scores. The reasons say which of them the CV names, or a line it says little on.",
          "What the AI reads for a job reorders the rest of its list at once: those like the ones it praised come next. People the usual search leaves out (an unusual job title, say) are listed too when the AI would likely score them a fit.",
          "It starts once the AI has given 100 scores on 8 jobs, and only while it beats the usual order. Settings › AI provider says how good it is (Learning from the AI's scores).",
        ],
      },
      {
        heading: "Switch it on",
        needs: ["aiproviders:manage"],
        points: [
          "Settings › AI provider: choose DeepSeek, Claude, ChatGPT or Qwen and paste its API key. The key is checked straight away.",
          "A key is copied from the provider's own site: DeepSeek, ChatGPT and Qwen keys start with sk-, Claude keys with sk-ant-. Anything else (digits you made up, say) is refused when you save.",
          "A provider whose latest check failed cannot be chosen, and one switched on by itself goes back to what you had when its key is refused. While the key in use is refused, Bola and the other AI features say so, with a link here.",
          "The provider was only busy? Press Check again in a minute. The model is wrong? Change it and press Save. With no AI in use, a provider whose check passes is switched on, unless you chose Off.",
          "Each company has a monthly AI allowance.",
        ],
      },
      {
        heading: "Who switches it on",
        points: ["Only owners and admins choose the AI provider; ask one if the AI features are off."],
      },
    ],
  },
  {
    id: "automations",
    title: "Automations",
    summary: "Emails and tasks that happen by themselves: when something happens, then do this.",
    words: "automation automations rule rules workflow automatic reminder task follow up check in",
    needs: ["automations:read"],
    links: [{ label: "Automations", href: "#/automations" }],
    sections: [
      {
        heading: "When, if, then",
        points: [
          "Settings › Automations: WHEN something happens (a candidate applies, moves stage, an interview is booked, a placement starts), IF it is a given client, THEN email someone or give the recruiter a task.",
          "Seven ready-made ones start switched off: switch on the ones you want.",
          "An automation sends on its own or asks first: its emails wait under To approve.",
          "Tasks show in the Dashboard's Today list.",
        ],
      },
    ],
  },
  CLAIMS_TOPIC,
  LEADS_TOPIC,
];
