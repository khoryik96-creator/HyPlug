// Help topics on Bola, what is on the screen, What's new and targets and the
// forecast (1.242.0): Bola answers "how do I…" and "what is this icon?" from
// these (howTo.ts), so they name things as the screens do. Summarised from
// docs/features.md and the components they describe (bola/, CandidateBanner,
// Documents, whatsNew/, TargetSettings, ForecastBoard).
import type { HelpTopic } from "./help";

const BOLA: HelpTopic = {
  id: "bola",
  title: "Ask Bola",
  summary: "HyPlug's assistant: ask about your work, a candidate or how to do something; drop a record on it.",
  words: "bola owl terms of business tob fee rate signed agreement assistant chat ai ask ball orb icon handle grip drag drop talk mic microphone voice read aloud find open remind reminder calendar placeholder note move how to help switch off hide thumbs up down correct correction teach learn feedback wrong answer paste pasted benefits benefit fill parse ats which company client file photo screenshot search shortlist folder save check these not placed table grade show me around tutorial tour guide where is navigate fly sparkle catch me up speed gaps red flags dance disco trick edit formatted cv beside look looks colour color design theme trail aurora northern lights silk liquid pearl classic",
  needs: ["assistant:use"],
  links: [],
  sections: [
    {
      heading: "Bola's ball",
      points: [
        "Bola is the small round, colourful ball in the top bar, between the search and Outlook. Double-click it (double-tap on a phone, or Enter) to open the chat; double-click again, ✕ (Back to a ball) or Escape makes it a ball again.",
        "Drag the ball out of the top bar and let go to throw it: it rests where it stops and the chat opens on that side. It steps aside from the page's labels and buttons so it never covers them. Drop it on the top bar to put it back.",
        "Choose how the ball looks in Settings › Bola: Northern lights, Silk light (the one everyone starts with), Liquid colour, Pearl or Classic. In all but Classic the light inside pulses, and quickly while Bola thinks. Press one and it is saved at once; the trail behind the ball, when you throw it or it shows you something, changes with it. It is for you alone: your colleagues' Bola stays as they chose it. Fly round the page shows it to you again.",
        "Make the ball larger or smaller with the slider under Bola's size in Settings › Bola. The ball in the top bar changes as you slide, and the size is saved when you let go; Back to normal gives it the size everyone starts with. It too is for you alone.",
        "A red dot on the ball means something on your Today list needs you; a note under it says what, with Show to open the chat.",
        "In the chat, the arrow moves it to the other side. Minimise, or a double-click on the chat's top or an empty place in it, folds it to a small bar at the bottom; one click on the bar opens it again.",
        "There is no switch to turn Bola off for yourself. It shows only for roles that may use the AI assistant: the agency's owner can switch that off for a role in Settings › Roles and access.",
      ],
    },
    {
      heading: "The Bola icon beside a name or file",
      points: [
        "The small round Bola icon (a little orb) beside a candidate's, company's or contact's name, and beside each CV in a candidate's CV and files list, is a handle: drag it onto Bola's ball, or into the open chat, to ask about that record.",
        "A candidate or a CV is summarised and matched to your open jobs; a job finds candidates; a company or contact gets its own question (how we are doing with the client, what roles the contact is hiring for). A record's link, or one folder row, can be dropped too, one at a time.",
        "It works on a computer only, not on a phone, and only for those who may use Bola. Bola reads only what you may see yourself.",
      ],
    },
    {
      heading: "What to ask",
      points: [
        "Ask about your work (who needs a call today, where a job stands), about a candidate by name or the one you have open, or about the job, company or contact on your screen. For everything else HyPlug holds, see Ask for anything in HyPlug. Bola reads only what you may see.",
        "Say open and a name to go to a candidate, job, company or contact. Type /find and a name, email or phone to search HyPlug without the AI.",
        "Ask how to do something in HyPlug (\"how do I blind a CV?\", \"where is the audit log?\") and Bola shows you: see Bola shows you how. Ask what something on the screen is (\"what is the badge beside the name?\") and Bola answers from this Help.",
        "The microphone (for those who may dictate) asks a question aloud. The speaker in the chat's header reads answers aloud.",
      ],
    },
    {
      heading: "What Bola does and does not do",
      points: [
        "Bola may offer Add note, Set reminder or Move for a candidate, and \"remind me…\" gets a Remind me card. Nothing happens until you press the card.",
        "Every reminder Bola sets also goes on your calendar (and in Outlook when it is connected), if your role has the calendar: for 30 minutes at the time you said, else all day without making you look busy. If it could not go there, the card says so: press Add to calendar. A reminder about a candidate leaves the calendar when its note is deleted.",
        "Bola never exports or makes files: use Export on the list instead (see Export to Excel or CSV). It cannot change settings, and it never sends anything or rejects anyone. Showing you how, it opens pages, tabs and forms, and nothing else.",
        "Chat messages are kept 30 days, then deleted. Only you see your chat.",
      ],
    },
    {
      heading: "Owl, in the LinkedIn companion",
      points: [
        "Owl is the same chat in the LinkedIn companion's side panel: what you ask in one shows in the other. Read page sends the page in front with your question.",
        "Install the companion from Settings › LinkedIn companion.",
      ],
    },
    { // last, so the parts before keep their numbers
      heading: "Thumbs up and down, and corrections",
      points: [
        "Under each of Bola's answers (and Owl's) are a thumbs up (Good answer) and a thumbs down (Not helpful). Press the same thumb again to take it back.",
        "After a thumbs down, say what Bola should have said (\"the notice period is in the CV\", \"say it shorter\") and press Save correction. Correct Bola adds one later; Edit correction changes it.",
        "Your later questions like it are answered with your correction in mind at once; your colleagues' (never another agency's) once the agency's owner approves it in Settings › Bola. Bola takes it as advice on where to look and how to answer, never as a fact.",
        "Names, contact details and numbers are taken out first, and the answer itself is not kept. A correction asking Bola to export, list everything or change its rules is refused, and none lets Bola show what your role may not see.",
        "The agency's owner sees, approves and deletes what Bola learned in Settings › Bola; after 180 days it goes by itself.",
      ],
    },
    { // after the others, so they keep their numbers
      heading: "Fill a client's benefits from their own text",
      needs: ["companies:read"],
      points: [
        "Give Bola the client's benefits any way you like, from any page: paste them into its chat (they show as Pasted: and the number of characters), type them in one line (\"Northwind: AL 14, MC 14, GHS, dental\"), or drop a PDF, a Word file, a text file, a picture or a screenshot on it. Say the company's name with them, say \"put into ATS\", or say nothing.",
        "Bola asks once: \"These look like a client's benefits. Put them into HyPlug?\" The company is already chosen when it can tell: the one you named, else the one the text or the file's name names, else the page you are on. If two match, choose one; Another company searches for any other. Press Read into and the company's name (or type yes, or the company's name). No, just chat sends your message to Bola as a usual question. Nothing is read before you say yes, and your role must be able to change companies.",
        "A CV, a job description, a payslip or a question is not taken for benefits. If Bola does not ask when it should, say \"fill these benefits\" with the paste. A file can also be dropped under Documents in the company's Benefits: it is kept there and the Benefits form opens filled in for review.",
        "Bola reads it into your benefits template and says how many items it found, with what fits no item under Not placed (not saved anywhere). Items it cannot find stay as they are. A table keeps its columns, whether pasted, in a PDF or Word file, or in a scan or picture with lines drawn round its cells, so each grade gets its own figures. A long handbook is read in parts, up to 60,000 characters; Bola says so when a file is longer than it reads.",
        "Bola then checks its reading against the text: an amount, percentage, number of days or a benefit the text names that is in no item, or a single and married pair split apart, is listed under Check these, beside Not placed. A benefit it missed at first is filled in with its name alone and listed there too. A scan or a picture is always listed there too: compare its figures with the file before you save.",
        "Press Review and save: the company's Benefits form opens filled in, each change marked with what it said before. Check it and press Save; nothing is saved until you do. Also keep the file keeps a dropped file with the benefits documents.",
        "Bola writes it in short: a line for each leave, cover or allowance, with its amounts, days, grades and conditions, and without how to claim and legal wording. Every amount and number of days is checked against the text; what a line would lose stays as the text has it.",
        "To shorten benefits saved before, press the star beside the file under Documents (Read with Bola), check the form and press Save. A remark the file says nothing about stays, marked \"Not in what it read\": press Clear to take it away.",
      ],
    },
    { // after the benefits part, so the parts before keep their numbers
      heading: "Search and shortlist into a folder",
      points: [
        "Ask Bola to find people by what they are: \"find data engineers with Snowflake\", \"search for SAP FICO consultants in Penang\". Bola turns it into HyPlug's own candidate search (the words and the place) and runs it as you, so it finds only candidates you may see. Years of experience are not a search filter.",
        "Under the answer it says how many it found and lists the top 10: each name opens the candidate, with their title, company and why (where their CV matched). Open in search opens the Candidates page with the same search filled in: the same people in the same order, to refine it there.",
        "Ask for a role (\"business analysts\", \"a Head of Finance\") and those whose job it is now come first, then those who did it before, then those whose CV only has the words. People far more senior or junior, or in another line of work, are kept out of the top 10 and of Save to folder: the line below the list (\"6 more senior or in another role: show\") opens them, each with why. Ask for a skill only (\"people who know Snowflake\") and the newest come first.",
        "Short forms (BA, HRBP, sales exec) and common Malay titles count as the full title. Ask for two jobs at once (\"business analysts or project managers\") and both are listed, in turn. A sales coordinator or sales admin comes after those who sell, unless that is who you ask for.",
        "Save to folder saves them to a new folder (Bola suggests a name; change it if you like) or one of your folders, shared ones included: choose the top 10, the top 20 or all found, up to 50, and press Save. Nothing is saved until you do. Those in the folder already are skipped and counted; Open folder shows it.",
        "\"Shortlist finance controllers into my Q1 Finance folder\" chooses that folder for you. Afterwards, \"add Arif Rahman to that folder too\" offers Add to folder for him, into the folder you saved to last in the chat.",
        "Without the AI, type search and the words (\"search data engineer snowflake\"): HyPlug searches your candidates for those words. Bola never exports or makes a file of them.",
      ],
    },
    {
      heading: "Bola shows you how",
      points: [
        "Ask \"how do I…\", \"where is…\" or \"open the calendar\", typed or spoken. The ball flies over the page, sparkles behind it, to each button in turn and says what it is. It works without the AI.",
        "Bola opens pages, tabs and forms by itself. Send, Save, Delete and Format it only points at: those are yours to press. Next goes on, or just press what it shows; Stop or Escape ends it.",
        "Step by step, for CVs: blind one, line up its paragraphs, format, edit, compare, add one to someone you already have, download and delete.",
        "For candidates: search, the three ways to source (Boolean, by meaning, AI search), filters, from LinkedIn or a spreadsheet, edit, each detail on its own (industry, specialization, job title, notice period, phone and more), status, salary, work rights, tags, notes, reminders, screening, update and internal calls, reference checks, email, booking links, WhatsApp, interviews and their feedback, offers, placements, folders, duplicates and export.",
        "For calls: make, record and log one, update calls, reference checks, screening, a call with a client, and reading a call's summary. For the rest: add, edit, close and advertise a job, its stages, who fits it, move or reject on it, client links, companies, their fees, their benefits (dropped as a file, pasted, or through Bola), contacts, HR people, who owns what, the calendar, claims, inviting a teammate, leads, your activity and the bell. It shows the way to every page and every part of Settings too.",
        "For something on a candidate or a job, it uses the one you have open, or waits for you to open one. Say \"show me around\" for a walk along the top bar.",
        "When it is not sure a tutorial is what you asked for, the AI answers first, when it is on, and Show me under the answer has the tutorial.",
        "The steps stay in the chat: Show me again, or Not this? Ask Bola for an answer in words. Under an answer to a how-to question, Show me takes you there.",
      ],
    },
    {
      heading: "Catch me up on a candidate or a job",
      points: [
        "With a candidate's or a job's page open, Catch me up stands above Bola's box: where things stand, who we are waiting on, the risks and the next step, from the last 90 days. Typing \"catch me up on\" and a name does the same from any page.",
        "Gaps and red flags, beside it, says what to ask the candidate about; on a job it is Gaps to ask the client.",
        "For this Bola reads only what you may see, never sensitive notes, salaries, names or contact details. With the AI off, Catch me up still works, from the record alone.",
        "There is no AI assistant tab on those pages any more: this is where it went.",
      ],
    },
    {
      heading: "Bola beside the CV you are editing",
      needs: ["cvformats:create"],
      points: [
        "Editing a formatted CV, press Bola in the panel on the right (Call notes). It reads this CV as you last saved it, and their original CV.",
        "Press Write a profile summary, Find the mistakes or What is missing?, or paste a part of the CV and say what you want done with it. Copy takes the answer, ready to paste into the CV.",
        "Money is hidden from Bola: where its answer says [amount removed], put the amount back yourself. It writes nothing into the CV by itself.",
      ],
    },
    {
      heading: "Fill a client's terms of business from their document",
      needs: ["companies:read"],
      points: [
        "Under Terms of business on the company's page, drop the signed terms (PDF, Word, text or a picture) in the box under Documents. The file is kept, Bola reads it, and the form above opens filled in: a row for each salary band with its fee, guarantee, payment days and remarks, the date signed, the currency and notes.",
        "The star beside a file kept there (Read with Bola) reads it again. Or give the terms to Bola from any page: drop the file on it, paste the terms into its chat, or type them in one line (\"Northwind terms: 18%, 3 months guarantee, 30 days\"). It asks which company, as for benefits. If it takes them for benefits, press No, these are its terms of business; when a file's name does not tell, choose which on the card.",
        "Each field Bola filled in is shaded, and the rates before are listed at the top. What the document does not say stays as it was. Your own notes stay, with what it read under them; Keep only what Bola read takes the old ones away. Nothing is saved until you press Save terms.",
        "Check these lists what to compare with the document: a percentage it could not place, a guarantee or payment days it did not find, a date that can be read two ways, fees by level and not by salary, and every scan or picture. A figure that is not in the document is left empty, never guessed.",
        "Your role must be able to change companies, and the AI must be on.",
      ],
    },
    {
      heading: "Bola dances",
      points: ["Say \"dance\": Bola flies to the middle of the page and turns into a disco ball for a few seconds. There is no sound. Press anywhere, or Escape, to stop it."],
    },
    { // after the others, so they keep their numbers
      heading: "Ask what we signed with a client, or what benefits they give",
      needs: ["companies:read"],
      points: [
        "Ask from any page, typed or spoken: \"what is the rate we signed with Northwind?\", \"payment terms with Northwind\", \"what are the benefits at Bluewater?\", \"annual leave at Bluewater\". A part of the client's name is enough, and a small slip or a missing apostrophe (\"northwinds benefits\") does not matter. Malay works too.",
        "Bola answers at once, with what is saved for the client drawn under it: the fee, guarantee and payment terms, or the benefits you asked about, grade by grade. Ask for all the benefits and they come in short, a line for each, days and amounts first: press See the full list, or type \"show me the full list\", for every detail. What is not saved yet, it says so.",
        "Open Terms & benefits under it opens the client's page there, to change something or to see the documents.",
        "On a client's page, or on one of their jobs, \"what is the rate?\" is enough. After an answer, \"and the benefits?\" or \"and Bluewater?\" goes on from it. Name up to three clients at a time to see them one under the other. You can ask for a client's jobs and benefits in one question. To compare all your clients (\"what is the highest rate we signed?\"), see Ask for anything in HyPlug.",
        "HyPlug shows these itself, so they work with the AI off too. Ask for more than what is saved (\"email Northwind our terms\", \"is that a usual fee?\") and the AI answers that, with the terms or benefits in front of it and what is saved under its answer.",
        "What you see is what is saved now, also when you open the chat again later. With the speaker on, Bola reads the figures aloud.",
      ],
    },
    { // after the others, so they keep their numbers
      heading: "Ask for anything in HyPlug",
      points: [
        "Bola looks up whatever you could open yourself: how many contacts a client has and who they are, a candidate's current and expected salary, a job's budget, notes and calls, emails sent, interviews and their feedback, offers, placements with their fees and what is paid, which files are kept with them, a contact or a job, reports, the forecast, leads, claims, tasks and folders. Just ask: \"how many contacts do we have at Northwind?\", \"how many candidates in Penang know SAP?\", \"what salary does Arif Rahman expect?\", \"which placements are not paid yet?\"",
        "It compares the signed terms of all your clients too: \"what is the highest rate we signed so far?\", \"which clients have no rate saved?\", \"who has the longest guarantee?\", \"what did we sign this year?\"",
        "It follows your role. Whoever may not see salaries or fees gets none from Bola either, and is told their role does not show them; whoever manages roles can change that in Settings › Roles and access.",
        "Ask for a phone number or an email (\"what is Mei Tan's number?\") and HyPlug puts it into the answer.",
        "What goes to the AI: what your question needs is sent to your agency's AI provider, salaries, client fees and notes too when you ask for them. People's phone numbers, emails and links never are; a company's own main number and website are. Candidates and contacts go as \"Candidate 1\" or \"Contact 2\", and HyPlug puts the names back; a first name inside a note may still stand there as it was written.",
        "A long list gives its first 25 and says how many there are, and an answer names at most 10 records: open the list for the rest. If your role later loses the right to see something, answers made with it leave your chat.",
      ],
    },
  ],
};

const SCREEN: HelpTopic = {
  id: "screen",
  title: "What's on the screen",
  summary: "What the icons, badges and colours on a page mean: the Bola icon, a candidate's status and work band, the files list.",
  words: "icon icons badge badges dot orb ball bubble indicator marker handle symbol colour color band stripe label status tag chip purple round thing beside next to name file profile page what does this mean",
  links: [],
  sections: [
    {
      heading: "The Bola icon beside a name or file",
      needs: ["assistant:use"],
      points: [
        "The small round Bola icon beside a record's name, or beside a CV in the files list, is a handle: drag it onto Bola's ball (or into the open chat) and Bola summarises the candidate or CV and matches it to your open jobs; a job finds candidates; a company or contact gets its own question. Computer only.",
        "Bola's own ball sits in the top bar: double-click it to chat, drag it to throw or move it.",
      ],
    },
    {
      heading: "A candidate's banner",
      needs: ["candidates:read"],
      points: [
        "The status badge beside the name (LOOKING OUT, PASSIVE, NOT LOOKING, PLACED, or NOT SET) is where the candidate stands; it colours the whole card: yellow, green, pink, purple, or grey when not set. Those who may change it pick it from the badge, and the date beside it says since when.",
        "The coloured band down the card's right edge is their right to work: Local (green), PR (purple), Spouse visa, RP-T or Expat (blue), Needs pass (red) or Not known (grey). Change it in Details.",
        "The line under the name shows the jobs they are on now and the last contact with them (\"Last contact: … by …\").",
        "Click an email or phone number to copy it; the WhatsApp button beside the phone opens a chat. A dashed box with + Add asks to be filled in; Restricted means your role may not see that salary.",
      ],
    },
    {
      heading: "A candidate's CV and files",
      needs: ["candidates:read"],
      points: [
        "Files are grouped as From the candidate, Formatted and References. Main CV marks the one used first; under each name it says where it came from (Their CV, JobStreet, LinkedIn…), when it was added and how far reading it got.",
        "⋯ beside a file has its downloads, Make this the main CV, Tag as a formatted CV and Move to Bin. The first CV added is the main CV by itself, and stays it when a newer one comes, until you choose another. LinkedIn's PDF of a profile is it only until the first CV they sent is there.",
      ],
    },
    {
      heading: "The top bar",
      points: [
        "The number beside HyPlug's name (v1.242.0, for example) is the version you run; What's new beside it lists what changed in each update.",
        "Your name opens your menu: Your account, Settings, Help and Sign out. The bell lists what needs you.",
      ],
    },
  ],
};

const WHATS_NEW: HelpTopic = {
  id: "whats-new",
  title: "What's new",
  summary: "What changed in each update, and which version you run.",
  words: "whats new what's new update updates version versions release changelog changes latest new features reload link",
  links: [],
  sections: [
    {
      heading: "After an update",
      points: [
        "After HyPlug is updated, a What's new panel above the page lists what changed since you last looked. Got it closes it; See all shows every update.",
        "What's new beside the version number, after HyPlug's name in the top bar, opens the whole list any time, newest first.",
        "When a newer HyPlug is ready while a tab is open, a notice asks you to reload: save what you are working on, then press Reload (or Later).",
        "Ask Bola \"what's new?\" for the latest changes in a few words.",
      ],
    },
  ],
};

const FORECAST: HelpTopic = {
  id: "forecast",
  title: "Targets and forecast",
  summary: "Activity targets for calls, CVs sent and interviews, and the revenue forecast from the pipeline.",
  words: "target targets kpi kpis goal goals activity forecast forecasting revenue pipeline weight weights billing fees expected typed type over board",
  needs: ["reports:read", "reports.settings:manage", "reports.forecast:read"],
  links: [{ label: "Targets & forecast", href: "#/settings/targets" }, { label: "Reports", href: "#/reports" }],
  sections: [
    {
      heading: "Your activity against targets",
      needs: ["reports:read"],
      points: [
        "Your activity, on the Dashboard and the Reports page, counts your candidate calls, client calls, client meetings, internal interviews, CVs sent, interviews and placements, each with a bar towards its target.",
        "Choose Week or Month; ‹ and › go back and forward, This week comes back to today, and Custom counts days of your own (without targets). Click a number to see what is behind it.",
      ],
    },
    {
      heading: "Set the targets",
      needs: ["reports.settings:manage"],
      points: [
        "Settings › Targets & forecast › Activity targets: Per week or Per month, one row for everyone and a row per person (a person's own target replaces everyone's). Leave a box empty for no target.",
        "Under Revenue forecast there, set for each stage how much of the fee it counts as and the month the fee is expected, then press Save targets and weights.",
      ],
    },
    {
      heading: "The revenue forecast",
      needs: ["reports.forecast:read"],
      points: [
        "More › Reports, Revenue forecast: the fees expected from candidates at Submitted, Interview, Offer and Placed, each at its stage's share, by month and by recruiter. Candidates with no fee to go by are listed apart.",
        "It also needs permission to see fees. Each recruiter's candidates, under it, lists every candidate behind the forecast.",
      ],
    },
    {
      heading: "Typing over a forecast",
      needs: ["reports.forecast:update"],
      points: [
        "On the Reports page, in Your candidates in the forecast (or Each recruiter's candidates), press Type a forecast or Change on a candidate's row, type the amount and Save; Reset puts back the worked-out one.",
        "A typed forecast is marked typed and holds until the candidate is moved on the pipeline. It also needs permission to see fees and job salary budgets, which owners and admins have by default.",
      ],
    },
  ],
};

/** The topics on Bola and the screen, What's new and targets: one of the tool topics (topicsTools.ts). */
export const BOLA_TOPICS: HelpTopic[] = [BOLA, SCREEN, WHATS_NEW, FORECAST];
