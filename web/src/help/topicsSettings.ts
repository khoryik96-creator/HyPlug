// Help topics on Settings: your own account, the team, roles and access, and
// the agency's setup. Summarised from docs/features.md and access-control.md.
import type { HelpTopic } from "./help";

export const SETTINGS_TOPICS: HelpTopic[] = [
  {
    id: "your-account",
    title: "Your account",
    summary: "Your password, two-step sign-in, signature, notifications and favourites.",
    words: "account profile password two step 2fa authenticator sign in login signature email signature settings favourites my dropdowns preferences",
    links: [{ label: "Your account", href: "#/account" }, { label: "My dropdowns", href: "#/my-dropdowns" }],
    sections: [
      {
        heading: "Your account",
        points: [
          "Click your name in the top bar, then Your account (on a phone: Menu, then your name). Settings, Help and Sign out are there too.",
          "Change your password there, and set up two-step sign-in: a code from an authenticator app after your password, with ten recovery codes.",
          "Forgot your password? \"Forgot your password?\" on the sign-in page emails you a link.",
          "Settings › Your account › Email signature: paste your signature from Outlook or Word with its pictures and links, or write it and use Add a picture for a banner or logo, then Save signature. Click a picture to give it a link (what it opens when clicked) or change its width. The signature is added to the emails you write in Outlook Mail (new messages, replies and forwards); delete it from any one email as you write it.",
        ],
      },
      {
        heading: "Your own choices",
        points: [
          "Star your favourite skills, industries and countries (☆ in a dropdown, or Settings › My dropdowns): they come first for you only.",
          "Choose the candidate list's columns with Columns; click a column's name to sort by it (again to flip), or drag its heading to move it. Drag the Dashboard's blocks too. Only you see your choices.",
        ],
      },
    ],
  },
  {
    id: "team-roles",
    title: "Settings, team and roles",
    summary: "Invite your team, choose what each role may see and do, and set up the agency.",
    words: "settings team invite user users staff role roles access permission permissions admin owner recruiter sourcer viewer salary visible mandatory fields dropdowns bin backup privacy pdpa audit log history who changed teammate colleague linkedin companion fix trial",
    links: [
      { label: "Team", href: "#/team" },
      { label: "Roles and access", href: "#/access" },
      { label: "General", href: "#/settings" },
      { label: "Data protection", href: "#/privacy" },
    ],
    sections: [
      {
        heading: "Roles",
        points: [
          "Everyone has a role: owner, admin, recruiter, sourcer, hiring manager or viewer.",
          "Owners and admins run the agency's settings; recruiters work candidates, jobs and clients and see salaries; sourcers find and add candidates without salaries; viewers only look.",
          "Salaries, fees and offers are hidden from roles without salary access, by the database itself.",
        ],
      },
      {
        heading: "Invite your team",
        needs: ["identity.team:manage"],
        points: [
          "Settings › Team › Invite someone: their name, email and role. They get an email to choose a password.",
          "Change someone's role, put them in a team, or deactivate them when they leave (their records stay).",
        ],
      },
      {
        heading: "Roles and access",
        needs: ["identity.roles:manage"],
        points: [
          "Settings › Roles and access: what each role may do, and which candidates it sees (all, its team's or its own).",
          "You can require two-step sign-in for everyone.",
        ],
      },
      {
        heading: "Set up the agency",
        needs: ["settings:manage"],
        points: [
          "General: your agency's name (used in CV file names) and which fields must be filled in.",
          "Dropdowns & categories: sources, notice periods, company categories, contact roles and more. Industries has the industry list.",
          "Salary: who sees salary in emails, and how a package becomes the monthly salary.",
          "System shows background work (emails, CV reading) and what failed, with Try again.",
        ],
      },
      {
        heading: "Problems people hit",
        needs: ["problems:read"],
        points: [
          "Settings › Problems lists the errors people hit in HyPlug, those new since this version first, with how often and how many people.",
          "Copy for the helper copies them as plain text for whoever fixes HyPlug. Emails, phone numbers, amounts and salaries are taken out before anything is kept.",
        ],
      },
      {
        heading: "Audit log",
        needs: ["auditlog:read"],
        points: [
          "Settings › Audit log: every change in the company, newest first, with who made it, in two tabs, Changes and Salary views (who was shown a salary). Filter by who, what and dates; a row opens to show what changed; Download Excel gives what the filters find.",
        ],
      },
      {
        heading: "Deleted records",
        needs: ["bin:manage"],
        points: ["A deleted candidate, company or contact goes to Settings › Bin for 30 days, where it can be restored; then it is deleted for good."],
      },
      {
        heading: "Data protection (PDPA)",
        needs: ["privacy:manage"],
        points: [
          "Each candidate's page has Data protection: consent given or withdrawn, and requests about their data. Withdrawn consent means do not contact.",
          "Settings › Data protection shows what needs deciding. HyPlug never deletes anything by itself.",
        ],
      },
      {
        heading: "Backups",
        needs: ["settings.backups:manage"],
        points: ["Settings › Backups: the nightly backup, \"make one now\" and downloads."],
      },
      { // last, so the parts before keep their numbers (Bola's how-to asks name parts by number)
        heading: "What Bola learned",
        needs: ["assistant.lessons:manage"],
        points: [
          "Settings › Bola lists what Bola learned from your agency's thumbs up and down and corrections, newest first, exactly as kept: what was asked, and the correction if there is one.",
          "A correction helps its giver's own questions at once; press Approve to let Bola use it for everyone at your agency. Delete one and Bola stops using it; after 180 days it goes by itself.",
          "Names, contact details and numbers were taken out before anything was kept, and the answers themselves are not kept.",
        ],
      },
      { // after "What Bola learned", so the parts before keep their numbers
        heading: "JobAdder import",
        needs: ["jobadder.transfer:manage"],
        points: [
          "Settings › JobAdder import: Make a code, then paste it with the address shown into MigratorX's Send to HyPlug. MigratorX sends only what HyPlug does not have yet, and HyPlug imports it by itself; its progress shows under Runs.",
          "Make it live, to bring in everything at once: press Sort contacts first, tick the contacts to bring (Keep and Check to start with), then Make everything live. A code can only send the export, works 30 days and can be revoked.",
          "To bring in only some: in the Waiting list, tick the ones you want (or press Make live on one row) and press Make live. HyPlug first says what goes with them, a contact's company or a job's contact, and which would stay in the archive and why, and asks whether to bring all that waits with a company too. Everything else goes on waiting.",
          "Waiting list: before Make live, look through the companies, contacts, jobs and placements waiting, a tab each. List the contacts of one bucket to see why each landed there, and click a row to see every field JobAdder sent (never pay or fees). One that would stay in the archive (no company, no job, no start date, its company or job left out, or in HyPlug's Bin) says so.",
          "To correct a record before it goes live, click its row in the Waiting list and press Edit: a wrong name, email or phone, the company of a contact or job, a placement's missing start date. What JobAdder sent stays under each field you change, with Back to JobAdder's, and a newer export keeps your changes.",
          "To keep some out, press Leave out on a row, or tick rows (or Select all that match, for a whole bucket or search) and press Leave out. HyPlug first says what stays behind with them: a company's contacts, jobs and placements stay in the archive too, and Make it live says how many. Nothing is deleted: press Undo right after, or open Left out on that tab and press Put back.",
          "Bringing people over uses no paid AI: HyPlug's free rules read their CVs, and jobs made live are not checked by the AI. Open a person and press Read it again to have the AI read one CV. To have it read some of the archive's CVs first, open Import › Archive CV check and tick Have the paid AI read some of them too: it says about what that takes and stops there.",
          "Contacts whose bucket you did not tick stay in the Waiting list after Make live, and so does what you put back later: bring them in the same way. What is new in an upload after the first Make live goes live by itself.",
        ],
      },
      {
        heading: "JobAdder companies: files, client tags and LinkedIn pages",
        needs: ["jobadder.transfer:manage"],
        points: [
          "A company comes in with its files from JobAdder: its signed terms go under Terms of business on its page, a benefits brochure under Benefits, anything else under Other files. If you sent the export before this came (1.271.0), press Import again once: the files are in the export HyPlug has already.",
          "It is tagged Signed client, VIP client or Prospective client by itself, from its status and client fields in JobAdder, or because signed terms are among its files. One marked inactive or a former client, or with Signed terms answered No, is not tagged Signed client. Settings › JobAdder import, Waiting list, Companies shows the category each will get: list one category, or click a row and press Edit to choose another. \"Active\" alone tags nobody.",
          "Companies without a LinkedIn page: press No LinkedIn page to list them, then Find LinkedIn pages. Your browser looks each one up by its name with the HyPlug LinkedIn companion, up to 25 at a go. One of the very same name is chosen for you; for the others, pick the right one or none. Nothing is saved until Save; one that could not be saved stays there, so press Save again.",
          "Save puts the page on the company and fills in what JobAdder left empty from it: industry, size, website, city, country and about. Make live brings it all into HyPlug. For one company, its Edit form has Find on LinkedIn too.",
          "A company HyPlug has already (the same website, LinkedIn page or name) is not made twice: only its empty fields are filled in, and JobAdder's files are added. What you typed there is never replaced.",
        ],
      },
      {
        heading: "JobAdder files of contacts, jobs and placements",
        needs: ["jobadder.transfer:manage"],
        points: [
          "The files JobAdder has on a contact, a job or a placement come in with them: under Files on the contact's page, under Job details, Other files on the job's, and behind the paperclip on the Placements page. Each says From JobAdder, with its type and date there. The Waiting list says how many come with each.",
          "If you imported before this came (1.304.0), press Import again once: the files are in the export HyPlug has already, and those in HyPlug already get theirs.",
          "Each file comes once: one you delete in HyPlug is not brought back by a later import. A placement's files are seen only by those who see its salary and fee.",
        ],
      },
      {
        heading: "Bring in everyone from the JobAdder archive",
        needs: ["jobadder.bring_all:manage"],
        points: [
          "Owners and admins: open Import, then The archive, and press Bring in everyone. It brings everyone left in the archive into HyPlug in one go; HyPlug first says how many, how long it takes and how much room it needs, and asks. Cancel starts nothing.",
          "Before you press it, finish Import › Archive CV check: people come in with the details JobAdder has, and the check cannot fix them afterwards. There is no undo for all of them at once, so try Bring in all matching (up to 200) first and look at a few of them.",
          "Anyone already in HyPlug (same email, LinkedIn profile or phone, and the same name) is joined to their candidate; the rest become new candidates, owned by whoever pressed the button. With the email or phone of someone with another name they are a new candidate too, and both are on Possible duplicates. Nobody is emailed and no paid AI is used.",
          "People in the Bin are not brought in: restore them first. A candidate brings their newest four CVs; the older ones stay on their JobAdder page, which their CV tab opens.",
          "It cannot start while JobAdder data is being imported, and it waits for an import that starts meanwhile: people come in before their notes and CVs.",
          "It runs in the background, also after you close the page or HyPlug is updated, and the page shows every owner and admin how far it is. Pause takes a break and Go on carries on; if another owner or admin presses Go on, the new candidates from then on are theirs. Stop ends it: those brought in stay.",
          "When it is done, the bell tells whoever started it, and the page lists who was not brought in and why. Put that right and press Bring in everyone again: only those still in the archive are tried.",
          "Everyone's CVs are read after they come in, which takes longer than bringing them in. Until a CV is read, search finds that person by name and details, not by the words in the CV.",
        ],
      },
      { // after them, so the parts before keep their numbers
        heading: "LinkedIn companion",
        needs: ["companion.actions:manage"],
        points: [
          "Settings › LinkedIn companion shows how its LinkedIn reads went in the last 7 days: Worked and Failed, with how many of those that worked only Coped with a changed page or were Unsure. You can also turn an action, like Connect + note, off for everyone.",
          "When LinkedIn changes a page: choose Try a fix by itself, Only suggest a fix, or Do nothing until I ask. Tried by itself, a fix is kept only if the read works again, and taken back if not; you are told in the bell either way.",
          "Each fix shows how it was checked. During a trial press Keep it now or Stop; one that waits for you has Apply and Dismiss; one in use has Undo. HyPlug does not try one you said no to again by itself for a month. A fix only changes where the companion looks, never what it clicks or sends.",
          "Fixes are tried by companions from version 1.26.0: ask your team to update theirs on the same page.",
        ],
      },
      { // last, so the parts before keep their numbers
        heading: "New JobAdder notes and CVs of people already in HyPlug",
        needs: ["jobadder.transfer:manage"],
        points: [
          "People you brought into HyPlug already get what is new of them with each import: new notes, dated as written in JobAdder, and new CVs. A newer CV updates the profile once it is read, as one you upload does; what your team filled in itself stays. What someone changes in JobAdder's own fields (a phone, a job title), or in a note copied before, is not copied.",
          "JobAdder's Residential Status, IT Skills and Currency fill in the profile when someone is brought in: the work authorization, the IT skills, and the salary with its currency. Only what the profile lacks is filled in. A salary with no Currency in JobAdder counts as ringgit for someone in Malaysia or with no country, and as Singapore dollars for someone in Singapore; for anyone else it stays on their JobAdder page. People brought in before get theirs once, with the next import.",
          "A profile keeps four CVs of their own, and eight files in all. When it is full, a newer CV from JobAdder takes the place of their oldest one from JobAdder, which goes to the Bin; a CV your team added, or one it chose as the main CV, is never moved.",
          "Settings › JobAdder import says under Runs what they were given. A CV with no room, or of a kind HyPlug does not take, stays on their JobAdder page. Someone in the Bin gets theirs with the first import after they are restored.",
          "What comes for someone you merged into another goes to the one you kept. While that merge can be undone (30 days), such a CV does not change the profile by itself: open it and press Review details to use it sooner. Undo the merge, and it goes back with them; a CV that went to the Bin to make room comes back too.",
        ],
      },
      {
        heading: "The jobs people were on in JobAdder",
        needs: ["jobadder.transfer:manage"],
        points: [
          "JobAdder's job applications come over with an import: someone you bring into HyPlug is put on the jobs they were on, at the same step and with JobAdder's dates, as long as the job is live here. People already in HyPlug are put on theirs by the next import. If you sent the export before this came (1.286.0), press Import again once on Settings › JobAdder import.",
          "A job with no stages of its own and no one on it yet gets JobAdder's steps: Applied, Sourced, A Possibility, Left message to call, Internal Interview, Resume Submitted, Client Interview 1, Client Interview 2/3/4, Final Interview, Reference Checking, Offered, Placed PERM and Placed CONTRACT. They are kept as the stage template JobAdder.",
          "JobAdder's steps under Ended close them: Withdrew application is Withdrawn, and To Be Rejected, Offer Rejected and every Unsuccessful is Rejected, with JobAdder's wording as the reason.",
          "While people still work in JobAdder, each import moves someone on as they have moved there, until someone moves them in HyPlug: from then on HyPlug's step counts. Until then no reminder is sent about them, they are not shown as waiting too long, and the AI does not score them by itself. Someone taken off a job in HyPlug is not put back.",
          "A person's JobAdder page lists every job they were on, also those that are not live here, under Jobs they were on. A placement made in JobAdder shows on that job too, so there is none to record again.",
        ],
      },
    ],
  },
];
