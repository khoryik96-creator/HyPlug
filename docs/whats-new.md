# What's new

What changed in each version of HyPlug, newest first, in plain words for
recruiters. The app shows the entries a person has not seen yet in a small
panel after an update, and the whole list from **What's new** beside the
version number in the top bar. The build reads this file (web/whatsNew.ts),
so keep to its form.

Every VERSION gets an entry, written on the branch before it is merged
(AGENTS.md, "Review before merge"); a test fails when the VERSION file's
number is not the top one here.

- A heading with the version number alone, above the newest one.
- Under it one or two lines, each one line starting with "- ": what changed
  for recruiters, then, if useful, what to check. Plain words as HyPlug's
  screens say them: no code, file or internal names, no "fixed bug #12", and
  no ** marks (the app shows them as they are). At most 300 characters a line.
- A review that only fixes what the version before it brought in has a line
  too (what works better now), or merges into that version's entry when it
  reaches the shared version with it.

## 1.308.2

- Salary boxes on a call: a month's pay "reviewed annually" or "with quarterly targets" stays a month's. It was taken for a year's or a quarter's and divided. Where the words can mean either, HyPlug asks. Salaries saved before keep their figure: correct those on the profile.
- An ad that someone takes off the careers page while a colleague has its blind version written again now stays off. A salary of three digits beside a call's salary boxes is seen whole: its last digit was cut.

## 1.308.1

- Salary boxes on a call: pay joined with "&" is added up like with "+", a typed total is no longer counted twice, "guaranteed 14 months" counts as a bonus, and with two salaries in one box HyPlug asks which one counts. Salaries saved before stay as they are.
- Every page in the top bar stays in sight on smaller screens, More included. The words of a tick box stand beside it on a phone, and a formatted CV made before 8 am carries that day's date, not the day before's. When the AI finds nothing in your call notes, they stay and HyPlug says so.

## 1.308.0

- Press Job brief on a business development call, an update call or a client meeting that says what a job asks for, before or after you save it. The job's new Job brief tab lists those calls with the client: press Use for this job on the ones about it.
- Possible candidates, the AI check and the fit scores then go by what the client asked for on those calls too. Contact details, pay, fees and the names of people HyPlug knows are taken out first, and sensitive calls are left out. Ask Bola for a job's brief any time.

## 1.307.3

- Outlook Mail's search now lists the best matches first: your words in the subject, a name or an address, then together in the email's text, then other mentions. What you typed is highlighted, and the first results show at once.
- A subject pasted whole, with RE:, a plus or brackets, now finds its emails, old ones too. Put words in "double quotes" to find them only together.

## 1.307.2

- An allowance typed right against its figure, such as RM 1,500fixed allowance, is now counted in the fixed monthly salary. So are figures such as 8kbasic, 2months fixed bonus and a range such as 8,000-10,000 gross.
- Salaries saved before stay as they are. Where an allowance was left out, change the figure with Edit salary on the profile.

## 1.307.1

- A salary never stops a call from being saved. The figures are kept as they stand, and words with no figure in them, such as confidential or negotiable, go to Salary notes as you typed them.
- A call's notes read like its summary: each heading on its own line, its points as bullets below. The same goes for reference checks.

## 1.307.0

- Job ads show the ad as candidates see it, with its steps on top. Edit and Publish are menus now: the blind ad or the original. A new ad's blind version goes on your careers page by itself once the AI has written it; choose Keep it as a draft in the form to read it first.
- Jobs opens on Mine, and notes and activity on Calls, with All at the end. On a contact, Employment check finds them on LinkedIn by name: pick the right one, their link is kept, and HyPlug looks at once whether they still work there.

## 1.306.1

- WhatsApp templates have a new field, "Client, not named": it says what the job's ad says, such as "a leading Malaysian bank". A template you save from a message about a job uses it, so it never names the client. Job titles in WhatsApp messages leave the client's name out too.
- Ask Bola which files are kept with a contact, a job or a placement; a copy of a candidate's data lists those of their placements. An email in the docked Outlook is not lost when Outlook cannot be reached as the dock closes: your next new message starts with it. Only you see your unsent emails.

## 1.306.0

- WhatsApp about a job: on a candidate's Jobs tab, the green WhatsApp icon beside Email client types a first message about that job for you, without naming the client. Your own templates work there too. Read it, change what you like, then open it in WhatsApp.
- Blind job ads also hide the letters a client goes by, such as "XLO" for XLO Express. And Bola's ball starts slightly smaller; if you picked a size yourself in Settings › Bola, yours stays.

## 1.305.0

- Reply to a note: every note, call or meeting on a candidate, contact, company or job has a Reply line under it, and you can tag a colleague in it with @. Replies stay under the note they answer, and never count as a call or a contact.
- The bell tells whoever wrote the note, is tagged in it or replied before, once per note, and opens it at that reply. The switch for it is in Settings › Your account › Notifications.

## 1.304.1

- Pressing Cancel while choosing a file to attach no longer closes the email you are writing: in the Outlook windows, the emails you open from Today or the bell, and a pitch to a lead's company.

## 1.304.0

- A contact, a job and a placement can keep files now: a contact's Files tab, a job's Job details (Other files), and the paperclip on the Placements page. Drop a file in, view it or download it. A placement's files are shown only to those who see its salary and fee.
- The files JobAdder had on them come along with the JobAdder import. If you imported before, open Settings › JobAdder import and press Import again once: they are in the export HyPlug has already.

## 1.303.0

- The first CV of a new profile is now its main CV by itself: marked, first in the list and opened by default. Profiles with just one CV got theirs marked too. A newer CV does not take over: in its ⋯ menu, choose Make this the main CV.
- Someone added from LinkedIn starts with LinkedIn's PDF as their main CV: the first CV they send takes its place by itself. A CV that one of you chose as the main one always stays.

## 1.302.0

- CV editor: a double-click in the About Him / Her box no longer locks you out of it, also in CVs you made before. The box keeps its size while you type: for more room, pull the handle in the middle of its lower edge down.
- Emails you start from the docked Outlook open docked too. The table of candidates you put in an email remembers the column widths you drag, for the next one. In the Companies list, click a client's category to change it.

## 1.301.1

- Formatted CVs: numbered achievements and projects ("1. New warehouse") now stand at the normal bullet, with their points one step in under them and a hollow bullet. Before, the titles were the ones moved to the right.
- A CV you formatted before this version keeps its old bullets: format it again to get the new ones.

## 1.301.0

- Bola can look up anything in HyPlug you could open yourself: a client's contacts, a phone number, a candidate's expected salary, notes, offers, placements, fees, reports. Try "what is the highest rate we signed so far?" or "how many contacts do we have at" and a client.
- It follows your role: whoever may not see salaries or fees gets none. When you may and you ask for one, the figures now go to your agency's AI provider; people's phone numbers and emails never do, and they go as "Candidate 1".

## 1.300.0
- Ask Bola for a client's benefits and you get a short summary: a line for each, days and amounts first. Press "See the full list" under it, or type "show me the full list", for every detail.
- A client's name typed with an s ("northwinds benefits") is understood now, and one question can ask for a client's jobs and benefits together.

## 1.299.2

- HyPlug comes back by itself after its server restarts. Before, its pages could open while every sign-in answered "Unexpected response 502", until somebody restarted it.
- While HyPlug is not answering (during an update, say), its pages say so in plain words instead of showing an error number.

## 1.299.1

- Bola keeps clients of almost the same name apart (a Sdn Bhd and a Pte Ltd, say), asks which one you mean when it is not clear, and still knows what you asked once you say it.
- Benefits: what you are typing in the form stays when Bola finishes reading a document, waiting times no longer get lost in its short lines, and benefits by grade download as PDF again.

## 1.299.0

- Ask Bola what was signed with a client, or what they give: "what rate did we sign with Northwind?", "what are the benefits at Bluewater?", "annual leave at Bluewater". It shows what is saved at once, with a link to the client's page, and works with the AI off too.
- On a client's page or one of their jobs, "what is the rate?" is enough, and "and the benefits?" goes on from it. The AI never sees a client's rate: HyPlug shows it to you itself.

## 1.298.0

- Bola now writes a client's benefits in short: a line for each leave, cover or allowance, with its amounts, days, grades and conditions, without how to claim and legal wording. Every amount and number of days is checked against the document.
- To shorten benefits or terms you saved before, press the star beside the file under Documents (Read with Bola), check the form and Save. An old remark the file says nothing about can be cleared with one press.

## 1.297.0

- A client's terms of business and benefits are easier to read: the rate as a few clear figures, a line for each condition, leave or cover with its amounts and days in dark blue, and grades side by side. Very long lists fold behind Show all.
- Benefits downloaded as Word or PDF have a line for each item too, and a long one now goes on over the next page: before, its end was cut off in the PDF.

## 1.296.0

- Pick a colleague under Colleagues who joined on a client meeting or an internal interview, and they are told now: in their bell, and in the morning email if they have it on, with your name and who it was with. One click opens the meeting.
- They are told once, when you add them, not each time the notes change, and not of meetings saved before this update. The switch for notes that tag you, in Settings › Your account › Notifications, turns this off too.

## 1.295.2

- Searching LinkedIn for a contact: picking another person now replaces the whole name, a surname you typed first is no longer written twice, and job words after someone's name stay out of it. If HyPlug looked at the wrong firm, press Not this company? to choose the right one.
- You can search for another name right after picking someone, and closing the form stops the search. Pay said in Chinese as a round amount, such as 年薪百万 or 百来万, is now hidden from the AI like every other amount.

## 1.295.1

- The link to a job description you send on WhatsApp now opens for at least 90 days instead of 14, and for 90 more each time someone opens it. Links you already sent open again too, unless that job description or its job was deleted.
- A word or a full stop typed straight after that link no longer breaks it: that, too, made a new link say it had expired.

## 1.295.0

- Adding a contact? Choose the company, type the person's name in Search LinkedIn for the contact and press Search: the people LinkedIn finds there are now listed right in the form. Pick the right one and their name, title and LinkedIn link are filled in. It needs the LinkedIn companion.

## 1.294.1

- Recorded calls that change between English and Chinese keep every English sentence, and an amount said in them is written whole and once. Cantonese in a call set to EN is no longer missed, and hours, weekdays and months said in Chinese are written as they were meant.
- Rough amounts in Chinese, such as 十几万 or 几千, are now hidden from the AI as exact ones are, in notes, recorded calls and emails you speak.

## 1.294.0

- Recorded calls in Malay, Mandarin or Cantonese are written within seconds too, as English ones are. Set EN, BM or 中 beside the microphone in the Call notes to what is mostly spoken: words in the other languages are kept as they were said.
- English calls come back about a quarter sooner, and every update of HyPlug is now checked to read calls no slower than the one before. To check: record one short call in Malay or Chinese.

## 1.293.0

- A CV opened from a search shows the file as it looks, such as the PDF's own pages, with the words you searched for marked on it. Press a word to go to its next place. Stop marking takes the marks off and leaves the page as it was.
- A scan or a photo of a CV cannot be marked: HyPlug says so and offers its text with the words marked.

## 1.292.3

- Change an interview's message after inviting the candidate and they get it: press Send update. An interview saved without an invitation now offers Send and Save without inviting.
- Each interview says whether its invitation is in Outlook. "Send again" has an orange outline wherever people are still waiting for an invite.

## 1.292.2

- Invites: every change you save now reaches Outlook, also text and people added later, on Teams meetings too, and after Outlook touched the invite itself. If Outlook does not have an invite as it is here, the Calendar page says so at the top, with the reason and Send again.
- To check: open the Calendar page. Upcoming invites whose text or people never got to Outlook are listed there within a few minutes, and one press sends them. A change to an interview now also reaches the candidate when an earlier update to them had failed.

## 1.292.1

- Names in recorded calls, better still: someone called by first name alone does not get a surname nobody said, names with "&" or an "'s" of their own come out right, and two names said close together are both kept. If the program that reads calls stops, its backup takes over more reliably.

## 1.292.0

- Names in recorded calls come out as HyPlug spells them: the person you call, their employers, your client and its people, also with Malay words around them. The call page tells the reader who may be named; those names are kept nowhere.
- To check: record a short call on a candidate's page, say their name and one of their employers, and look at the words. A name HyPlug does not know for that call is still written as it sounds.

## 1.291.3

- Recorded calls: should the part of HyPlug that reads your calls ever stop, another part now takes over by itself within seconds. Words keep appearing as you speak, instead of about a minute later.

## 1.291.2

- Recorded calls are read within seconds again. Since 1.290.0 the new reader for calls did not start on the server, so each piece of a call waited about a minute for the slower one. To check: record a short call and watch the words follow a few seconds behind you.

## 1.291.1

- Notes of a recorded call are more dependable: a time or an amount said several times is understood as one and the same, and one number the AI is not sure of no longer costs you all the notes. That number shows as (?) instead: look it up in the Full call under the boxes.

## 1.291.0

- A call's notes now show in their boxes while the AI is still writing them: press Sort into the boxes, and the first lines come after about two seconds, in purple, the rest as they are written. You can type in any box meanwhile; your own words stay as they are.
- The boxes on every call page are now as high as what is in them, so nothing is hidden. To check: record a short call, press Sort into the boxes, and watch the lines come in.

## 1.290.1

- Recorded calls, made sturdier: if the reader of calls ever stops for a moment, the words waiting for it no longer get stuck: they come as soon as it is back. One damaged recording can no longer slow down CVs, Bola or other people's calls.
- For whoever looks after the server: an update now goes through after the database's password was changed, and it says so when the reader of calls did not start. Settings › System no longer calls that reader stopped when an update has only tried out a new one.

## 1.290.0

- Many people can record calls at the same moment. English calls now have a reader of their own that reads several at a time: your words come a few seconds after they are spoken, also with 20 or more people on the phone, and the last ones a few seconds after End.
- An update or a restart of the server during a call no longer costs any words: they come a little later. Malay and Chinese calls are still read more slowly. To check: record a short call and see the words come in as you speak.

## 1.289.2

- Behind the scenes: the ready-made parts HyPlug is built from are on their newest versions. Nothing looks different. For people who use a screen reader, a few buttons now say all that is written on them, such as your name at the top and a candidate's source.

## 1.289.1

- Behind the scenes: three of HyPlug's own checks no longer fail by chance, on a busy machine or in the first minute after midnight, so updates are not held up by them. Nothing changes on your screens.

## 1.289.0

- Contacts and Companies have a Details look. Press Details at the top: the list stays on the left, and beside it is everything on the one you press: open jobs and how far each is, people to call or email, last contact, notes and activity.
- A contact also shows candidates you could send them: those the AI found fitting for an open job at their company.

## 1.288.0

- Over Candidates, Contacts and Companies are now one-press views, each with how many it finds: Looking out, On a job now, Not spoken to in 90 days, With open jobs, Quiet for 60 days, Hiring but no job with us, and more. Search or filter, then press Save a view to keep your own.
- Your folders are behind the small folder button at the right above each list, and come out by themselves when you drag someone. Check the numbers on a few views against what you know, such as Quiet for 60 days.

## 1.287.0

- Candidates, Contacts and Companies have a new, clearer table: each row now says when you were last in touch, and call, WhatsApp and email are one press away at its end. Click anywhere on a row to choose it. Columns you had set yourself stay: press Columns and tick Last contact.
- Candidates show pay now and wanted with the raise; companies their open jobs or job ads out, people placed and your fee; contacts whether their company has open jobs. Check the fee and the open jobs of a few companies you know.

## 1.286.0

- JobAdder's job applications come over: people you bring in are on the jobs they were on, at the same step and dates as in JobAdder. Steps under Ended become Rejected or Withdrawn, with JobAdder's wording as the reason.
- People already in HyPlug are put on theirs by the next JobAdder import. Each person's JobAdder page lists every job they were on there. Check a few jobs against JobAdder.

## 1.285.1

- Bola's ball now starts as Silk light, at one and a half times the size. If you already picked a look or a size in Settings › Bola, yours stays as you chose it; to change it, pick another there.

## 1.285.0

- On Candidates, press CVs above the list to read each one's CV beside it, with the words you searched for marked. Their formatted CV, details, notes, activity and jobs are there too. Next, or the arrow keys, go to the next person; Table brings the usual list back.
- With CVs open, the search box also looks inside the CVs, not only at names and job titles. It takes the place of Full resume, and HyPlug remembers which one you chose. Try it: search a skill, such as SAP, and go through the CVs.

## 1.284.0

- Bringing someone in from JobAdder now fills in their work authorization (from Residential Status), their IT skills, and their salary. What the profile already has is never changed.
- People you brought in before get theirs with the next JobAdder import. A salary with no Currency in JobAdder counts as RM (Malaysia, or no country) or S$ (Singapore); from other countries it stays on their JobAdder page. Check a few of them.

## 1.283.2

- HyPlug now uses the newest safe versions of the parts it is built on, such as the virus check, the reading of CVs and the connection to its database. Nothing changes on your screens.

## 1.283.1

- One CV with a page that is very slow to draw no longer holds up everyone else's CVs and previews. HyPlug gives that page up after 40 seconds, reads the others and says which page is missing.

## 1.283.0

- Pitch your candidates to companies that are hiring: a lead's candidates now have a Pitch button. It opens an email already written, without their name, employer or pay, for you to read, change and send. New ads your people fit show on your Today list, your clients first.
- Or ask Bola "who can I pitch", their name and "to": it names the companies with an open ad they fit and gives a Write email button for each. HyPlug never writes to a company by itself, and no AI writes the email.

## 1.282.0

- Bola's ball is a bit larger, and you choose how large: move the slider under Bola's size in Settings › Bola, and the ball in the top bar changes as you slide. It is only for you: your colleagues' Bola stays as they chose it.

## 1.280.1

- JobAdder CVs: an older CV no longer takes the place of a newer one when the same file was attached in JobAdder twice, or when your team had already uploaded it to HyPlug.
- A CV read while its candidate was in the Bin now updates their profile once you restore them. Undoing a merge no longer overwrites work history you corrected since.

## 1.280.0

- JobAdder import: people you already brought into HyPlug now also get their new notes and CVs with each import. A newer CV on a full profile takes the place of their oldest one from JobAdder, which goes to the Bin; CVs your team added are never moved.
- Press Import again once to catch up those you brought in before. Settings › JobAdder import says under Runs what they were given.

## 1.279.0

- Bola has a new look: light pulses inside the ball, and a trail to match follows it. Pick yours in Settings › Bola: Northern lights (the one you start with), Silk light, Liquid colour, Pearl, or Classic, the ball from before. Only yours changes, never a colleague's.
- The one you pick flies once round the page to show its trail. To see it again, throw the ball, or ask Bola “how do I…”.

## 1.278.0

- Old candidates for new jobs: a job's Possible candidates has a tab Worth a call again, with people you already know (JobAdder's too) who fit it, are 2 years or more in the same role or marked Looking out, and nobody was in touch with for 6 months. It uses no AI allowance.
- For the jobs you own, they come up on your Today list and from Bola, a few at a time. Or ask Bola: "who is worth a call again for" and the job's title. Each row says when their CV is from: ask for a new one if it is old.

## 1.277.0

- LinkedIn reading now holds when LinkedIn redesigns a page: names, titles and companies are also found by what a redesign does not change (the links, the page's own title, the words you see). What it cannot tell for sure it leaves out.
- Update the companion to 1.27.0 to get this. A page that used to end in an error after 20 seconds is now often read in about 6. Adding a contact says when LinkedIn shows a current role HyPlug could not read, instead of "no current role".

## 1.276.0

- When many calls end at the same time, nobody's notes wait behind a colleague's any more: the AI starts on each call at once, and so it does on its summary, on Bola's answers and on the emails it writes for you.
- If HyPlug updates while your call is being sorted, or while a note or email you said aloud is being tidied, it now finishes by itself and you stay signed in. Longer notes can be saved too: a screening call's may hold 30,000 characters (10,000 before).

## 1.275.2

- Behind the scenes: HyPlug's updates no longer fail when GitHub is busy while the fonts for candidates' CVs are fetched. Nothing changes on your screens.

## 1.275.1

- Possible candidates: the reasons beside a ~ score are right more often. Excel is no longer seen in “excellent”, IT audit in any audit, nor .NET in “net profit”. HTML/CSS, payable/receivable and certified (for certification) are now recognised, and “SAP or Oracle” takes only one of them.
- Benefits and job facts in an ad (EPF, medical card, Full-time) no longer count as requirements, and a long ad's requirements are listed from all of it. This takes effect by itself within a few hours of the update.

## 1.275.0

- Possible candidates: the first time the AI reads a job, it now also lists what the job really asks for, such as month-end closing, SAP FICO or ACCA. Every CV is then compared with that list at no AI cost, so the order is closer to the AI's own.
- The list shows above the ~ scores under a job's Possible candidates, and the reasons say which of it a CV names. A job the AI has read before gets its list the next time the AI reads someone for it.

## 1.274.0

- Possible candidates now go by the whole job description: every line of it is compared with each CV, not only the first twelve, down to a single ACCA or SAP. The reasons beside a ~ score name the job's own lines, such as one the CV says little on.
- Once the AI has read a few people for a job, others like the good ones now keep their place in the list. All this takes effect by itself within a few hours of the update.

## 1.273.0
- Possible candidates now remember what the AI said about a person on other jobs, and what it has just read for this job counts at once, so the order is closer to the AI's own. It learns every night, still at no AI cost.
- People the usual search leaves out, such as someone with an unusual job title, are listed too when the AI would likely score them a fit. Look at the ~ scores under a job's Possible candidates.

## 1.272.1

- Terms of business read more surely: fee tables in thousands, pictures beside scanned pages and cropped pages come in right, a second fee keeps its own guarantee and payment time, and Check these says so when there is more than it lists.
- Possible candidates: the reasons beside a likely score are always true of the person, and Bola still tells you of every strong new match. JobAdder import: a company's file names show only to people who may read documents.

## 1.272.0

- Possible candidates now learn from the AI's scores and its reasons (never from your team's decisions): people the AI has not read yet show a likely score, like ~72, with why, and come in that order. It costs no AI use.
- It starts once the AI has given 100 scores on 8 jobs, and only while it beats the usual order. Owners see how good it is in Settings › AI provider.

## 1.271.2

- Terms of business are read from many more layouts: fee tables in scans, pictures and old Word files, small print in columns, monthly salaries, RM'000 and other countries' figures. "Above RM240,000" now fills in right.
- Check these now also tells you of a second fee for the same salary (kept in the remarks), salaries with no rate, a guarantee taken from a refund scale, and fees charged slice by slice, which the form cannot hold as they are.

## 1.271.1

- JobAdder import: Make live now says exactly what goes into HyPlug, and why any you ticked would stay. Client tags are stricter: former clients, "Signed terms? No" and files such as an NDA or a lease no longer make a Signed client.
- Find LinkedIn pages: one that could not be saved can be saved again, and a page a colleague chose meanwhile is kept. Before Make live, look once more at the categories under Companies in the Waiting list.

## 1.271.0

- JobAdder import: tick only the companies, contacts or jobs you want and make just those live. Companies bring their files and are tagged Signed or VIP client. In Settings › JobAdder import, press Import again once for the files.
- Find LinkedIn pages looks up companies without one and suggests theirs. Check each and Save: industry, size, website and place are filled in too.

## 1.270.1

- Bola beside a CV gives a long part back whole, uses your call notes when you ask, and finds clients such as "GHL Payment Services". "Yes, the terms" now reads them at once, into the company you said.
- Fixed: a terms form a colleague saved first can be opened again on theirs, and starter email templates an admin deleted stay deleted.

## 1.270.0
- Terms of business fill themselves in: drop the signed terms on the company's page, or give them to Bola. It reads the rates, guarantee, payment days and signing date into the form, each one marked, for you to check and save.
- Not sure of something, it says so under Check these. Try it with one of your own agreements and compare the figures.

## 1.269.0
- Email templates: you see your own and the company's, no longer your colleagues'. Save one while writing an email and it is yours alone.
- Admins make company templates in Settings › Email templates, for everyone or only for themselves. Check there that the templates you share are under Company templates.

## 1.268.0
- Bola does more. Say "dance". Ask it for help from its own tab while you edit a formatted CV. And ask "how do I…" for 70 more things: three ways to source, uploading benefits, industry tags, making calls, update calls, reference checks and more.
- Jobs have a Rejected button beside each candidate, with Undo. The AI assistant tab is gone: with a candidate or a job open, Bola has Catch me up and Gaps and red flags.

## 1.267.0
- Bola shows 36 more how-tos: filter, AI search, import from LinkedIn or a spreadsheet, edit or compare CVs, offers, interview feedback, booking links, who owns what, a job's stages, fees and more. Ask "how do I…".
- Fixed: with the Add job, Add company or Add contact form already open, Bola could press its button for you. Bola also stops at once now, waits for slow pages and manages better on a phone. If no tutorial quite fits, the AI answers.

## 1.266.0

- Ask Bola "how do I blind a CV?", "how do I send an email?" or "where is the audit log?" and it shows you: the ball flies over the page, sparkles behind it, to each button in turn. Say "show me around" for a tour.
- Bola opens pages, tabs and forms for you, but never presses Send, Save, Delete or Format: those stay yours. It works without the AI, and Escape stops it.

## 1.265.0

- Companies and Contacts: Columns (beside Possible duplicates) chooses which columns you see, and pressing a heading such as Name, Role, Status or Category sorts the whole list (press again for Z to A, a third time for newest first). Both are remembered.
- Rejecting or withdrawing a candidate in a job's pipeline no longer needs a reason: pick one only when you want to.

## 1.264.0

- When LinkedIn changes a page and the companion can no longer read it, HyPlug finds a fix by itself, tries it with your team's companions and keeps it only if reads work again. Owners and admins are told in the bell, can press Undo, and choose how far it goes in Settings › LinkedIn companion.
- Update the companion to 1.26.0 to get this. It also checks what it read first, so a company is never saved as "Overview", and reads company pages and Find HR's results even when LinkedIn redraws them. A fix changes only where it looks, never what it clicks or sends.

## 1.263.0

- Notes have no Kind to choose any more. A candidate's call opens with small tabs: Summary, Salary details and Full call (the whole call now sits under its call, not in a row of its own), and the Screening calls box above the notes is gone.
- Contacts show their initials in a circle of their role's colour (HR, Hiring manager), and companies in their category's (Signed client, Prospective client, Unknown), as candidates do by status.

## 1.262.0

- Owners and admins: Bring in everyone (Import, then The archive) brings everyone left in the JobAdder archive into HyPlug in the background, with their notes and newest four CVs, and no paid AI. Whoever is here already is joined; those who only share an email or phone go on Possible duplicates.
- Pause, go on or stop it at any time; it goes on by itself after a server update, and those not brought in are listed with why. What to check: do the Archive CV check first, and try 200 people before everyone.

## 1.261.17

- Industries take one line in every form now: press the box and pick from your favourites, or open an industry for its subindustries, or type (banking, f&b, packaging). Names are short, Banking instead of Financial Services / FSI – Banking; rest the mouse on one for the full name.
- What to check: edit a client. With several industries, press one's name for Make current, × takes it out. + Add on a candidate's Details opens the same list and stays open, so you can pick several; the star keeps one at the top for you.

## 1.261.16

- A job on a candidate's Jobs tab is much shorter: its buttons stand together beside "Move to…", and the offer is one line with its pencil and Record placement.
- To check: open somebody at Offer and somebody at an interview. Every button is still there and does what it did; forms open under the row they belong to.

## 1.261.15

- Double-click Bola's chat to fold it to its small bar at the bottom: on its top, or on any empty place in it. One click on the bar opens it again, with what you were typing still there. A double-click on a word still picks the word, so you can copy it.

## 1.261.12

- Press Save while a call is still being recorded and HyPlug does the rest: the recording ends, its last words are read, the call is saved and the profile opens. You no longer press End first. Enter in a box never ends a call.
- If nothing was heard, or the AI could not sort the notes when the full call is not kept, the page stays, says why, and tells you if saving now would leave the call out. What to check: record a short call, press Save once, and see it under Activity.

## 1.261.11

- In a call full of figures the AI now and then counted them itself and put amounts in the wrong place, such as a year where the salary belongs. It can no longer count them, and HyPlug checks that the amounts in its notes stand beside the words they were said with.
- When they do not, the AI is asked once more; failing that, the call is sorted roughly or your note stays as you said it. What to check: amounts said one after the other, such as salary and car allowance, before you save; and the amounts in notes of long calls made before this update.

## 1.261.10

- Short recorded calls no longer end up with rough notes, most of them under Other notes, because the AI's answer had one bracket too many. The same goes for CVs, scores, call summaries and searches written by the AI. An answer cut off half way is still never used.
- When the AI sorts your notes into the boxes, whatever it wrote that fits no box now goes to Other notes. Until now such a line could be left out without a word.

## 1.261.9

- Outlook: in the docked mail panel, the box behind an imported CV's green tick was cut off, with only the last word of the candidate's name to read. It now shows whole at any width, for the last file too and on a phone. So do Move to, More actions, the reactions and the names of the small buttons.
- Pressing anywhere else, or Escape, closes these boxes. What to check: dock your mail, open an email whose CV you imported and press the tick; the whole name shows, and pressing it opens the candidate.

## 1.261.8

- A client added without its LinkedIn page can now be found on LinkedIn: press Edit company and Find on LinkedIn is at the top, with its name in it. Pick the right one and its page goes in, with size, about, city, country and website where they are empty. Nothing you have is replaced.
- To check: open a client with no LinkedIn, press Edit company, then Find, pick it and Save. Nothing is kept until Save. A company that has its page keeps Update from LinkedIn. It needs the LinkedIn companion in your browser.

## 1.261.7

- An offer on a candidate's job is just the figure for your own reference: Mark as sent, Withdraw and Ask for approval are gone (one already waiting can still be approved). The pencil changes it, also on one marked as sent before. Entered on the wrong person? Press the pencil, then Remove offer.
- An offer with an Answer by day now comes up in Today from 2 days before without being marked as sent, and on the job's board. It goes once the candidate is placed, rejected or withdrawn on that job, or the job is filled or closed.

## 1.261.6

- Edit profile on a candidate is short now: name, contact details, work authorization, notice period, current title, company and location. Industries, specialization, source, IT skills, certifications and tags are changed on the Details tab, one press each, saved at once.
- On Details, + Add beside Tags takes a new tag or one used before, and Source is picked from your list. Press an industry's name to make it the current one; a dashed chip is their employer's industry, one press adds it. What to check: change a tag and the source of one candidate.

## 1.261.5

- Recorded English calls write towns in Singapore and Malaysia as they were said, such as Tampines, Yishun, Ang Mo Kio and Nilai, and no longer make a number out of a part of the name.
- A rude word that HyPlug only misheard no longer gets into the text. Where it cannot tell what was said instead, it writes "…" for you to fill in. What to check: the towns in your next few calls.

## 1.261.2

- Everything you wait for stays quick while a big JobAdder import runs, even with 100,000 CVs in line: the words of a recorded call, a CV you drop in, a question to Bola, emails and searches. Before, each of them slowed down as the line grew.

## 1.261.0

- English calls are read into words as you speak, even with several of you recording at once: the last words come seconds after End. Most Malay and Mandarin words in between stay as said; Cantonese is often misheard. BM and 中 calls can still take minutes. Check salaries and names in your first few.
- The red bar says how much of the call is still to be read ("About 3 minutes of the call left to read"). You can open other pages of HyPlug meanwhile, or press Save on a call page and it saves once the call is read.

## 1.260.1

- Connect + fill note could say LinkedIn was "still showing another person" on the right person's profile and never stop, for example after opening Contact info. It now goes by the profile itself, finds a Connect at the foot of the top card, and presses nothing when it is not sure who is showing.
- Update the LinkedIn companion to 1.25.4 for this (Settings › LinkedIn companion); from the Chrome Web Store it updates itself. When it is not sure, it says so: open the profile in a new tab and press Connect there.

## 1.260.0

- When you write an email, Line spacing sets 1.0 to 3.0 for a paragraph or the whole message and adds or removes the space before and after it, as in Outlook.
- Insert table puts in a table with the rows and columns you choose. Click in any table to add or delete rows and columns, colour cells and lines, or delete the table.

## 1.259.0

- Every row of your Today list has Done, also in Bola's Needs you now. It takes the row off your own list only, with Undo: an offer still waits for your approval, a candidate stays where they are. It is back only for something new, such as an interview moved or another candidate waiting 7 days.
- Done rows go to the new Archive, beside the filters: the last 30 days by day, with tasks ticked and lead follow-ups sent, and Put back. After 30 days they leave the Archive only: a task stays on its record. What to check: press Done on a few rows, then open Archive.

## 1.258.0

- Settings › JobAdder import, Waiting list: leave out what you do not want before Make live: one row, those you tick, or all that match a search. A company's contacts, jobs and placements stay out with it; HyPlug says how many first. Nothing is deleted: Undo, or Put back under Left out.
- Open a row and press Edit to correct what comes in: a name, email or phone, the company of a contact or job, a placement's missing start date. What JobAdder sent stays shown under it, and a newer upload keeps your changes.

## 1.257.0

- An update call with a candidate now has the screening call's notice period and salary, filled in with what the profile has. Change what you hear and save: only what you changed goes on the profile. Left as they were, or emptied, the profile stays as it is.
- The update call's Availability and notice box is gone: the notice buttons take its place. Update calls with a salary are listed with the screening calls on top of Activity, for those who see salaries.

## 1.256.0

- Give Bola a client's benefits any way you like: paste them, type them in one line, or drop a PDF, Word file or picture on it from any page. It asks once whether to put them into HyPlug and for which company, already chosen when it can tell.
- Nothing is read until you say yes, or saved until you press Save. No, just chat sends your message to Bola as usual. If two companies match, choose one, or search for another.

## 1.255.0

- On a screening call or an update call, a Job description tab now sits beside the CV. The jobs the candidate is on come first; search for any other by title or company. Switching keeps your notes and your place in the CV.
- On a phone or in a narrow window, a call's notes are under the CV again, not squeezed beside it.

## 1.254.15

- Bringing people, companies, contacts and jobs over from JobAdder uses no paid AI, however many: HyPlug's free rules read the CVs, and people still come up in every job's Possible candidates. You can read one person's CV again with the AI whenever you like.
- Archive CV check: owners and admins can have the AI read some of the CVs too, within a budget they choose. Import profiles asks first when very many CVs would take over a quarter of what is left of the month's AI. A CV you upload or open is read at once, even while thousands wait.

## 1.254.14

- HyPlug checks formatted CVs made before 1.254.5 once and takes out the candidate's phone, email, LinkedIn or messaging link. Your dashboard lists each, and the client links and emails it went out on. Do by hand those edited in Word, uploaded, made long ago or with a number that may not be a phone.
- An email to a client, from a contact's page too, now says before it goes when a CV attached to it shows the candidate's contact details, as a client link already does. You can still send it.

## 1.254.13

- A full Outlook calendar now syncs to its end, and one odd appointment (no minutes, or over 100 people) no longer stops it. A calendar on "Sync needs attention" is read again within a few minutes of the update. Press Reconnect only if the Calendar page asks for it.
- If Outlook cannot be read, the Calendar page now says in plain words what happened and what comes next. Connection details says when the calendar permission is approved.

## 1.254.12

- Every country can now be chosen, for example Saudi Arabia, Qatar or Kuwait: on a job ad, in Find HR, in Lead finder (+ Add a country) and in Job leads when you find ads on JobStreet. On the first three, the countries you starred come first.
- HyPlug also understands every country and nationality in new CVs, imports, job ads and company websites. JobStreet itself has sites in Malaysia, Singapore, Indonesia and the Philippines only: for another country, HyPlug looks there for jobs based in it.

## 1.254.11

- Several scanned CVs read, or CV previews made, at the same moment could stop the part of HyPlug that reads CVs and recorded calls until it started again. They now wait their turn, which takes a moment, and nothing stops.

## 1.254.10

- After you edit a formatted CV, its preview, its PDF and what a client sees on a link show the whole CV again, not only the summary. CVs already edited are put right on their own within a few hours of the update.
- If a preview still cannot be made right, HyPlug says so and shows the CV's text: download the Word file, which is always complete. Formatted CVs also leave out a phone number with an unusual label, such as "Mobile (SG):".

## 1.254.9

- HyPlug now remembers a company on LinkedIn once it has read its page, so Find HR, Job leads and contact checks start faster and keep working when LinkedIn redraws company pages. If a search finds nobody or stops, a button checks the company's LinkedIn page again.

## 1.254.8

- Ask Bola for business analysts and those whose job it is now come first. Heads, directors and C-level stay out of the top 10 and Save to folder: one line below opens them, with why. Ask for a Head of Finance and heads come first. Open in search shows the same people in the same order.
- Short forms and Malay titles count (BA, HRBP, sales exec, Eksekutif Jualan), and you can ask for two jobs at once: "accountants or finance managers". A search by meaning for "business analyst" also lists anyone far more senior or junior lower, and the Match column says so.

## 1.254.7

- A signature pasted from Outlook or Word now looks as it did there: fonts, sizes, colours, coloured lines, and the logo, icons and banner at their own size, each with its own link. If you added yours today and something came out plain, paste it once more and save.
- When a picture cannot come along with the paste, HyPlug says so: right-click it where you copied it, choose Copy image, and paste it on its own, or use Add a picture. Words you type while the signature is being saved now stay.

## 1.254.6

- Your email signature saves again, with its banner, logo and icons: paste it from Outlook or Word as it is, or use Add a picture (Settings › Your account › Email signature). Links on a pasted picture are kept.
- Click a picture in your signature to set what it opens when clicked, or to change its width. Then send yourself an email from Outlook Mail and click the banner to check it.

## 1.254.5

- A formatted CV no longer shows the candidate's phone, email or LinkedIn. Some CVs with these on one line near the top had them come out as the first job and as Last company. HyPlug now takes them out, reads the finished Word file once more, and does not save one that still shows any.
- Check formatted CVs made before this update before you send them: the first job, and Last position and Last company in the box at the top. Editing one on the page and saving it, or formatting the CV again, takes the details out.

## 1.254.4

- When LinkedIn is slow or does not answer while you add a company or contact, HyPlug says so within about 10 seconds and offers Fill it in by hand, which takes you to the first empty box. You can type while it looks: nothing you typed is lost or replaced.
- When Get PDF cannot save a LinkedIn profile, Add them by hand opens a short form with their link in it (and their name, when the link shows it). Someone already in HyPlug is named, with a link to open them. Drop their CV on their page later.

## 1.254.3

- Format a CV remembers how you like it: once you choose left or justified paragraphs and how the AI summary is written, HyPlug stops asking. The next CV says "As last time", with Change beside it, on any computer and for several CVs at once.
- The direction and tone box stays, as it is about one candidate. Blind, spelling and which CV are still asked each time. The first CV you format after this update asks once more, then it is kept.

## 1.254.2

- Bola reads a client's benefits in full: single and married amounts, each grade's own figures, dental and optical in their own row, from pasted text, tables in PDF and Word files, scans and pictures. A long write-up (up to 60,000 characters) is read in parts.
- What the text says but Bola did not place (an amount, a percentage, a number of days, a benefit) is listed under Check these, beside Not placed. Compare each with the form before you save, and every figure read from a scan or a picture.

## 1.254.1

- Find HR people and Job leads work again on LinkedIn's newer company pages, which they said "did not finish loading". Update the LinkedIn companion to 1.25.3 (Settings › LinkedIn companion); from the Chrome Web Store it updates itself. Problems now puts the latest LinkedIn problem first.
- Your Today list no longer shows "candidates waiting over 7 days" for each job: it was repeating the Open jobs box under it, where an amber ring still marks a stage in which someone has waited over 7 days.

## 1.254.0

- Settings › JobAdder import has a Waiting list: look through the companies, contacts, jobs and placements waiting to be made live, a tab each, with a search and 50 a page. Click a row to see everything JobAdder sent for it, never pay or fees.
- Contacts can be listed by bucket (Keep, Check, Moved on, Dead, Not sorted yet), each with why it landed there. Records that would stay in the archive say so, and why. After a Make live, contacts left behind can still be made live by ticking their bucket.

## 1.253.21

- Salaries said or typed in Swiss francs, yen, dirhams, won, Canadian dollars and about 50 more currencies are now read, by code, sign or name ("15,000 swiss francs"). If a word fits several, like "dollars", the call asks which one.
- The same currencies are in every currency menu, and are read in job descriptions, receipts and searches ("under 8,000 CHF").

## 1.253.20

- Your WhatsApp templates are now yours alone: colleagues no longer see them, and you no longer see theirs. Everyone can change and delete their own, in Settings › WhatsApp templates or from the WhatsApp window.
- If you used a template a colleague had saved, ask them for its words and save it as your own. Anyone with none starts with three.

## 1.253.19

- A client link can carry any of a candidate's CVs: made or edited in HyPlug, or uploaded, their own included. If the one you choose shows their email, phone or salary, it says so beside it before you send, and Look at it opens it.
- Hide their name shows the client a reference in place of the name with any CV, ticked for you when the CV does not show the name. If a CV is deleted or replaced later, only that candidate says it is no longer available; the rest of the link works.

## 1.253.18

- Save on any call saves it once: Save turns off and says what it is doing, then you are back at the top of the candidate's or contact's profile, which says the call is saved. The call page no longer comes back empty. If you moved to another page meanwhile, you stay there.
- If the connection drops or the page is reloaded while a call is being saved, press Save again: it is never saved twice.

## 1.253.17

- Emails in Outlook now look as they do in Outlook itself: their own fonts, colours, table lines and spacing, with no words broken inside a table (a wide one scrolls sideways). Replies and forwards keep that look for whoever gets them.
- Numbered lists keep their own numbers (3, 4, 5 stays so), a signature's small icons stay small, and lines pasted from a chat stay on their own lines, also in what a reply quotes.

## 1.253.16

- Every reminder you ask Bola for now goes on your calendar too, also one about a candidate, which keeps the time you said ("Thursday at 3pm"). All-day ones never make you look busy.
- If the calendar fails, the reminder stays and the card offers Add to calendar. Deleting the candidate's note, or the candidate for good, takes the reminder off the calendar, in Outlook too.

## 1.253.15

- Settings › AI provider refuses a key that cannot be the provider's (digits you made up, spaces, too short, another provider's key) as you save it, saying what its keys start with and where to copy one. A provider whose key was refused cannot be chosen until it works.
- A new key the provider refuses no longer switches the AI on: it goes back to what you had. A provider that was only busy stays, and works once it answers. When the key in use is refused, Bola and the other AI features say so plainly, with a link to Settings › AI provider.

## 1.253.12

- Recruiters can edit their own call notes again, with no endless loading, and Import CV from WhatsApp, LinkedIn, Outlook or Bola works for a role that can't see the company's dropdowns. If your role isn't allowed something, HyPlug now says which permission to ask an admin for.
- In Settings › Roles & access, Edit notes and Delete notes are now separate ticks, for your own notes and for anyone's. Roles keep what they could do; Delete now shows on your own notes too, so untick Delete notes for a role that shouldn't. Every group has a plain heading (Import CVs: CV imports).

## 1.253.8

- Publish on careers page is a button on a job ad's card again, for an ad that is not up yet. (It had moved into the ad's Draft label, where it was hard to find; it is still there too.)

## 1.253.1

- A company's Terms of business card is tidier: the two explanation lines under its title are gone, so it shows just the terms (or the + to add them) and the documents.

## 1.253.0

- A recorded call no longer loses parts when HyPlug is updated during it: each part is kept and sent again until it is read, and calls are read sooner after an update.
- If a part still cannot be read, "could not be written" counts it only once it was sent again at End, or the server said it can never be read.

## 1.252.3

- Bola reads a client's benefits better: each amount in full (single or married, a year, reimbursed), tiers in the remarks, an item with its own row filled only there (dental and optical), and covers such as hospitalisation and life cover kept under medical and insurance.
- A benefits document dropped under the company's Documents is now read too: the Benefits form opens filled in for you to check, and nothing is saved until you press Save.

## 1.252.2

- Adding or updating a company from LinkedIn works again on LinkedIn's newer About page: HyPlug reads the company's name, industry, size, website, headquarters and overview from it, instead of saying the page could not be read.
- Update the LinkedIn companion to 1.25.2 (Settings › LinkedIn companion); installed from the Chrome Web Store, it updates itself.

## 1.252.1

- Find HR reads the company's number from LinkedIn's newer People page layout, instead of saying the page did not finish loading. When a page shows no number HyPlug can read, it now says so plainly.
- Update the LinkedIn companion to 1.25.1 (Settings › LinkedIn companion); installed from the Chrome Web Store, it updates itself.

## 1.252.0

- Every new CV is now read by the AI against your closest open jobs, and each new job against its top possible candidates. Level and job function count first, so a Managing Director is no longer suggested for an analyst role. Strong fits come as match alerts.
- Check a job's Possible candidates: the AI's score and its line on level and function come first, and those under 40 fold under Not a fit. Owners can switch it off or set the most checks a day in Settings › AI provider (on, 200 a day).

## 1.251.0

- Ask Bola to find people, like "find data engineers with Snowflake" or "search for SAP FICO consultants in Penang": it searches your candidates and lists the top 10 with why, with Open in search to refine it on the Candidates page.
- Save to folder puts the top 10, 20 or all found (up to 50) in a new folder or one of yours, only when you press Save. Then "add Arif Rahman to that folder too" works. Without the AI, type "search" and the words.

## 1.250.0

- Send to HyPlug: make a code in Settings › JobAdder import and paste it into MigratorX, which sends only what HyPlug does not have yet. HyPlug imports it by itself and shows the progress there.
- Sort the JobAdder contacts and make companies, jobs and placements live from the same page, with the contacts you tick. A code can only send the export and stops after 30 days.

## 1.249.0

- Paste a client's benefits into Bola's chat and say "fill these benefits" (or drop their benefits PDF, Word file or screenshot on Bola on the company's page): Bola reads it into your benefits template and says how many items it found.
- Press Review and save to open the company's Benefits form filled in, with each change marked and what it said before. Check it and press Save: nothing is saved until you do. What fits no item is listed as Not placed.

## 1.248.0

- Editing an uploaded formatted CV in the Word-like editor now saves your changes in that CV itself, under its own name, instead of making a second "(edited)" copy.
- It opens even when the candidate already has the most formatted CVs. The version before your edit goes to the Bin, as for CVs HyPlug made; a CV the candidate sent you goes back among their own CVs, and the main CV stays the main CV.

## 1.247.1

- In Outlook Mail, Escape closes an attachment previewed beside an email even after you click into the PDF or into the message, and you are back at your mail. Scroll, zoom and select text in the PDF with the mouse as before.

## 1.247.0

- A meeting invitation in Outlook Mail now shows the meeting's time, place and organiser above the email, with Accept, Tentative and Decline, and Add a note for the organiser. After answering it says "You accepted", with Change response.
- Answering uses your Outlook calendar (connect it in Calendar with the same Microsoft account), and the meeting shows in HyPlug's calendar after it refreshes.

## 1.246.0

- Change the rows of a table in an email: click in a row of the candidates table (or a pasted one) and use Row above, Row below or Delete row at the end of the toolbar. New rows are empty and look like the others. Tab in the last cell adds a row, Tab moves from cell to cell, and Ctrl+Z undoes.

## 1.245.0

- While you edit a formatted CV, Call notes beside it now shows the AI summary of each recorded call (situation, what they want, notice, concerns, next steps), with the other calls or on its own under Call summary. The summary leaves salary out; the whole recorded call is not shown there.

## 1.244.0

- Bola learns from you: give any Bola or Owl answer a thumbs up or down, and after a thumbs down say what it should have said, such as "the notice period is in the CV" or "say it shorter". Your later questions like it are answered with that in mind.
- Agency owners see what Bola learned in Settings › Bola: Approve a correction to use it for everyone at your agency, or Delete it. Names and numbers are taken out first, and a correction can never make Bola export records or show what your role may not see.

## 1.243.0

- Bola replies faster when you ask by voice: it starts reading its answer aloud as soon as the first sentence is written, instead of waiting for the whole answer. You hear it about 3 seconds sooner, about half the wait before.
- Typed questions get the same: the answer appears sentence by sentence while Bola is still writing.

## 1.242.0

- Ask Bola how to do something in HyPlug, or what something on the screen is, such as "how do I add my email signature?" or "what is the Bola icon beside the name?". It answers in a few steps from HyPlug's Help, and tells you when your role can't do it. Owl answers these too.
- Help has new pages on Ask Bola, What's on the screen, What's new and Targets and forecast, and some menu paths in Help were corrected (Settings › Team › Invite someone, Settings › Problems).

## 1.241.0

- Bola remembers who you are talking about: after a drop or a question about someone, "her", "them", "which one" and "the one I dropped" follow on, also after a reload, on another page or in Owl. Try: drop a candidate, open another candidate, ask "her notice period?".
- Bola never exports: no CSV, spreadsheet, table or file, and at most 10 records in an answer; for more it points to Export on the list, if your role may. It also keeps more of the chat, asks two quick drops in turn and can say when you last called a candidate.

## 1.240.1

- Opening a CV in the Word editor that holds someone's unsaved changes now says whose they are, and closing it without a change no longer saves them in your name. A late save from an earlier edit no longer upsets the edit open now.
- A forecast typed before the placement's fee was recorded gives way to that fee. A second Update from LinkedIn after correcting the page no longer leaves the wrong page's country.

## 1.240.0

- Find HR people searches LinkedIn by the company's saved LinkedIn page, so a company LinkedIn names differently no longer stops it. After you press Find HR people the page always ends with results or a clear message. Update the LinkedIn companion to 1.24.0.
- Bola's ball steps aside from page labels and buttons, such as "Owner:". A company's city and country from LinkedIn now come together: no more "Based in Tampa, Malaysia".

## 1.239.0

- Reports shows each recruiter's candidates behind the forecast, month by month: the job and client, the stage (Final Interview, Offer, Placed), the fee it would bring and the forecast. Recruiters see their own.
- The forecast is worked out from the fee at the stage's weight; press Change to type your own, marked typed and kept until the candidate moves, and Reset to go back. Values stay hidden from roles that may not see fees.

## 1.238.0

- A formatted CV you uploaded as a Word file (.docx) now opens in the Word-like editor with ✎, as it is. Your upload stays as it was: your changes are saved beside it as a new formatted CV named "(edited)".
- A formatted CV that cannot open there (a PDF or an old .doc) now says why and what to do instead: save it as a .docx and upload that.

## 1.235.0

- Ask Bola "what's new on Bola?" or "what's new in HyPlug?": it answers from HyPlug's own What's new list, newest first, with each change's version.

## 1.234.0

- Ask Bola, typed or by voice, "remind me on Thursday at 3pm to talk about the Q1 plan" (or "in 3 days", "next week"): press Set reminder and it goes on your Today list for that day, with a placeholder on your calendar too.

## 1.233.0

- Bola nudges you when something on your Today list needs you now: follow-ups due and jobs with new possible candidates. A red dot on the ball and a short note under it; open the chat to see them, with Done and Tomorrow as on Today.
- Bola's chat answers are shorter still, a sentence or two or a few short points, and a long one shows folded with Show more, so there is nothing to scroll through.

## 1.232.0

- Bola can offer to do things for a candidate it talks about: add a note, set a reminder for a day, or move them to a stage on a job. Each comes as a card with one button, and nothing happens until you press it. Try "what should I do next with Dana?".

## 1.231.1

- Voice-to-text is faster: on this server the speech model reads each piece about a third sooner, and words show within half a second of being read (it was up to a second). Just as accurate.

## 1.231.0

- Search by meaning and possible candidates use a stronger model, still on this server: it ranks the right people first more often across IT, finance, sales, marketing, operations and HR. After the update everyone is read again in the background; until then a search shows how many are read.
- Someone whose best title is in another field is now at most a possible match. Suggested call outcomes pause until next week's learning; they come back by themselves.

## 1.230.0

- Drag a candidate, CV, job, company or contact onto Bola's ball (or into the open chat) with the small orb beside its name. A candidate or CV is summarised and matched to your open jobs; a job finds candidates; a company or contact gets its own question.
- On a computer only, not on a phone. Folder rows can be dropped too, one at a time. Bola reads only what you may see, and never salary, contact details or names.

## 1.229.2

- Find HR reads LinkedIn's new search results again (it stopped with "LinkedIn did not finish loading"); update the companion to 1.23.3 (Settings › LinkedIn companion).
- A suggested fix under LinkedIn changed a page is now offered only when it finds the right thing (a name, not the whole card around it). Dismiss the Find HR suggestion shown before this update.

## 1.229.1

- Find HR no longer stops with "The LinkedIn tab was changed or closed" when LinkedIn adds options to a company page or moves it to the company's own name, and it accepts the company filter as LinkedIn writes it (Berhad, capitals, a longer name).
- Update the companion to 1.23.2 (Settings › LinkedIn companion).

## 1.229.0

- In the calendar, click the lower half of an hour to start an appointment at half past. A new appointment offers 15, 30, 45 or 60 minutes in one click, and the next one starts with the length you picked last.

## 1.228.2

- Salary breakdowns write a bonus in months the same way: "3 months avg bonus" or "3 months variable bonus" reads "average 3 months of performance bonus" or "3 months of performance bonus", unless it is a 13th month, fixed or contractual bonus; "per month" now follows the monthly pay, never a bonus.
- In an email's candidate details, "Current breakdown" is now called "Current/Last Drawn Salary Breakdown".

## 1.228.1

- In an email, Ctrl+Z now undoes (and Ctrl+Y redoes) every change: typing, a table or field put in, a column resized, a template chosen. Putting the candidates' details in again adds a new table below the one already there.
- A table replied to or forwarded keeps its lines inside, so its columns are easy to see and resize. A formatted CV made with the salary can no longer be tagged as the candidate's own.

## 1.228.0

- On a candidate's CV and files, the ⋯ menu of a CV now has "Make this the main CV": it is marked Main CV, listed first and opened by default. "Tag as a formatted CV" moves a formatted CV uploaded as their own to Formatted (and back).

## 1.227.1

- A formatted CV you upload as a Word file now gets its PDF copy too, so you can attach it to an email as a PDF. A candidate's own Word CV can be sent as a PDF as well; an older Word CV gets its PDF made when you open the email.

## 1.227.0

- Formatted CVs now have a plain light purple About Him / Her box: the picture behind the summary is gone, so the points read cleanly on screen and in print. CVs formatted before keep the picture until they are formatted again.

## 1.226.1

- The contact clean-up is surer: contacts kept back and released later are put back on their jobs, a company website like "N/A" or a Facebook page no longer marks its staff as moved, and staff emailing from the country address of the company's website (maju.com.my for maju.com) count as current.

## 1.226.0

- Before the JobAdder contacts go live, each one can be scored and sorted into keep, check, moved or dead, with the reasons (active lately, an email that no longer works, a personal email, nothing for years). Only the ones worth keeping need go live; the others wait in the archive.

## 1.224.3

- Names are now always saved in normal capitals: "DANA LIM" is kept as "Dana Lim", whether typed, imported or read from a CV, for candidates and contacts. A/L, A/P, S/O and D/O stay as they are, and so do initials in a name otherwise in normal capitals ("CK Tan").
- Names saved in capitals before have been changed the same way; each change is in the audit log.

## 1.224.2

- On a candidate's page, "Last contact" now sits right under their status and its "since" date at the top, so you see where they stand and when they were last reached in one place.

## 1.224.1

- On a candidate's CVs and documents, the Review details button (the clipboard with a tick) no longer looks switched on all the time. It now looks like the buttons beside it, lights up while the review is open, and turns green when new details have just been read.
- A formatted CV for someone whose name has "D/O", "A/L", "A/P" or "S/O" in it now keeps the whole name in its file name (written "D-O"). Before, the file kept only what came after the slash. Rename a CV formatted before this to give it the full name.

## 1.224.0

- Bola now knows which job, company or contact page you have open. Ask "who is furthest along on this job?", "find candidates for this job" or "how are we doing with this client?" without typing the name. It reads only what you may see, and never salary, contact details or names.

## 1.223.0

- Bola can read its answers aloud: switch on the speaker in the chat's header (off at first, and remembered in that browser). It uses only your computer's own voice, stays silent while a call or the mic is recording, and stops when you ask again or press the mic.

## 1.222.0

- Every call (screening, update, business development, client meeting, reference check, internal interview) now has a Save at the top beside its title, so you can save right after you stop the recording without scrolling down. If the save fails, the page scrolls to the reason.

## 1.221.0

- Bola's ball can be thrown: drag it out of the top bar and let go, and it flies, bounces off the edges and rests where it stops; the chat then opens on that side. Double-click it where it rests to chat; drop it back on the top bar to put it home.

## 1.220.3

- Bola's chat answers are short now, as in a chat: the answer first, in a few sentences or points, about 100 words at most. Ask "in detail", "explain" or "tell me more" when you want more.

## 1.220.2

- A CV's "Lives in" is now only the town, state and country where the candidate lives, never a sentence or a line of their work history (such as a bullet point about a launch). A wrong one read before stays until you edit it.
- A name at the top of a CV is no longer read with the town written beside it ("Dana Lim Kuala Lumpur"), and "Lives in" no longer starts with the name. Names read wrongly before stay until you edit them.

## 1.220.1

- Imported CVs no longer put different people on one profile: details now come only from the CV, never from who sent it by email or WhatsApp (JobAdder sends every application from applications@jobadder.com, so later applicants were merged into the first).
- A match by email or LinkedIn under a clearly different name now makes a new candidate. To split a merged profile, use Undo merge in its history (within 30 days), then remove the JobAdder address from its email.

## 1.220.0

- Bola can now read a candidate for you: ask "is Dana Lim a fit for the DevOps Engineer job?", or "is this candidate any good?" with their page open, and it reads their profile, work history and CV (and the job you name) before answering.
- It reads only what you may see, with names, contact details and pay taken out, and up to three candidates a question. Earlier "Candidate 2" labels in the chat work too.

## 1.219.0

- Bola can now open records for you: say or type "open Dana Lim", "go to Northwind" or "buka the Senior Auditor job" and it goes straight to that candidate, job, company or contact, or lists the ones that match and asks which one.
- It searches HyPlug the way /find does, without the AI, so it works even with no AI set up. "Show me …" opens only a record with that exact name; anything else is asked as a question.

## 1.218.0

- Bola now tells you when someone new could fit one of your open or on-hold jobs: every hour it checks each job's possible candidates, and a strong or good match it has not seen before shows on your Today list as "Possible match", named, with See them to open the job.
- Only people added to HyPlug, or who sent a new CV, since the job was first checked count as new, so you are not told about everyone already there. Someone put on the job or marked not for it drops off the row.

## 1.217.0
- Bola can now find candidates for you: ask "find me candidates for the Finance Manager job" and it suggests the best people from your own database, with why each fits and any gaps.
- It uses the job's Possible candidates (not those already on the job), so add them from there. Check: ask Bola to find candidates for one of your open jobs.

## 1.216.0
- Bola now knows what you did for each client: every job (open, filled or closed), the fill rate, placements and how many days jobs took to fill. Ask "what jobs did we work on for Northwind?" or "which client fills fastest?".
- Name a client and Bola goes through its jobs one by one: how many candidates were added, sent, interviewed, offered and placed. Check: ask Bola about one of your clients.

## 1.215.1
- A recorded screening call is no longer cut down to a few words: each box gets full notes with every detail the person gave (companies, team size, reasons, other offers, conditions), and a short "yes" is kept with what it answered.
- The call's Summary keeps the specifics too, still as bullet points. Check: sort your next recorded call into its boxes.

## 1.215.0
- Bola now reads your HyPlug like a personal assistant: your Today list, your open jobs and who is at which stage, and their clients. Ask "where is Dana at?" or "what should I chase today?" in the chat.
- The AI never sees candidates' names: it reads them as Candidate 1, Candidate 2… and Bola shows you the real names. Check: ask Bola about one of your jobs.

## 1.214.0
- Bola's chat can be minimised: press the down arrow at its top and it folds into a small bar at the bottom, like a LinkedIn chat. Click the bar to open it again; if an answer comes in meanwhile, the bar says "New answer".
- Bola's message box no longer has grey placeholder text.

## 1.213.1
- The search box in the top bar is empty now, without the grey placeholder text. Click it, or press Ctrl+K, to search names, phones, companies and jobs as before.

## 1.213.0
- Meet Bola, the upgrade of Owl: the small colourful orb in the top bar, between Search and Outlook. Double-click it to chat; the arrow moves the chat between the bottom right and bottom left. Double-click again, or ✕, to make it a ball.
- Ask Bola anything, type /find and a name, email or phone to search HyPlug, or press the mic and just say it. It is the same chat as Owl in the LinkedIn companion.

## 1.212.2
- Sorting a screening call's notes now puts everything about salary (pay, allowances, bonus, increments, offers, benefits) in Salary notes, as "CS: …" and "ES: …" lines. The current salary breakdown and the expected salary are left for you to fill in.

## 1.212.1
- Add contact and Add company now open with the LinkedIn search bar at the top: on Add contact, type the name there and press Enter or Search. Paste a LinkedIn link and the form fills itself in, with no button to click.
- Editing a company or contact with a LinkedIn link: Update from LinkedIn refreshes its details (a contact's job title; a company's size, website and about). Names stay, and nothing is kept until you Save.

## 1.212.0
- Adding or editing a contact at a company not in HyPlug yet: type its name in the Company box and choose "+ Add company". Add company opens over the contact form, filled in with that name; once it is saved, the contact is at the new company and what you typed stays.

## 1.211.1
- Refresh on Outlook Mail now always checks Outlook for new mail, also right after the mail opened or after another Refresh: it spins while checking and stops when the new mail is in. It checks the folder you are looking at too, such as Junk Email or your own folders.

## 1.211.0
- Adding a contact? Type their name and click Search LinkedIn beside the LinkedIn profile box: LinkedIn's people search for them opens in a new tab. Paste their profile's link back, then Fill in from LinkedIn. A contact with no LinkedIn link shows the same search on their card.

## 1.209.1
- With two job ads open, Download and Edit now act on the one you opened last, not always the top one, and the Download menu names the ad. After a choice in a menu, or Escape in the Stages panel, the keyboard stays on the button you came from.

## 1.209.0
- The Job ads panel has fewer buttons: Download and Edit for the open ad, then Links (careers page, job feeds) and New ad. Click an ad's status (Published, Draft or Closed) to publish, unpublish or close it, and pick Blind, Original or Both to choose what you read.

## 1.208.4

- When you reply in an Outlook thread, the files you attach now show right under the subject, above your message, so you no longer scroll past the whole earlier conversation to see or remove them.

## 1.208.3

- A job's Stages panel now closes when you click anywhere outside it or press Escape. While you are editing the stages it stays open, so a stray click never loses your changes.
- Tidier lists: the search bars on Candidates, Contacts and Companies no longer show grey example text, and the "make a folder, then drag rows onto it" line beside the folders is gone.

## 1.208.2
- The header shading of a salary table HyPlug puts in an email now stays when the email is saved or sent, and a table pasted into an Outlook draft no longer brings in words that were hidden where it was copied from.

## 1.208.1
- A table pasted into an Outlook draft now stays a table: copy the salary table from an earlier email (in HyPlug or Outlook) and paste it into a new one, and its rows, lines and bold come with it. Pictures, hidden text and other styles are still left out.

## 1.208.0
- Mail search now finds what Outlook finds: a word in an email's text, the name of someone you emailed, part of an address, even in mail older than HyPlug's copy, which then opens as usual.
- If Outlook does not answer, HyPlug searches its own copy and a note says so. Try it: search a word from an email you sent from HyPlug.

## 1.207.1
- The JobAdder archive says "Already in HyPlug" by the email, phone and name taken from someone's CV too, as bringing them in does; ticking more than 200 people says how many to untick; clearing the archive never removes someone brought in meanwhile.
- Find HR no longer takes a company LinkedIn only suggests for the chosen one, and "LinkedIn changed …" gets its page sample on more pages (a long text no longer lost it). Update the companion to 1.23.1 (Settings › LinkedIn companion).

## 1.207.0
- When LinkedIn changes a page the companion reads, owners and admins see "LinkedIn changed …" in Settings › LinkedIn companion and on Problems. Suggest a fix asks your AI where to look now, checked on a private sample of the page (no names or numbers): Apply or Dismiss, and Undo.
- When nothing safe can fix it, it says so: Copy page sample and send it to whoever looks after HyPlug. Check: update the companion to 1.23.0 (it updates itself) so failed reads send a sample.

## 1.206.1
- Import CV and Create job are back under files sent in LinkedIn messages: LinkedIn now shows a file as a Download button, and the companion presses it for you and takes the file (nothing is saved to your Downloads).
- Find HR works again: LinkedIn now shows the chosen company as a label, and the companion stopped with "did not show the company filter". Update HyPlug, then the companion to 1.22.1 (Settings › LinkedIn companion).

## 1.206.0
- Owners and admins can read the JobAdder archive's CVs before bringing people in (Import › Archive CV check). Names like "Resume" or an email are replaced by the name on the CV, short names made full, and empty job titles and employers filled. JobAdder's name still finds them.
- A name that doesn't match the CV is never changed on its own: check those first under "names that don't match their CV", and Accept or Skip. Any fix can be undone while the person is still in the archive.

## 1.205.0
- The JobAdder archive has its own list (open it from the From JobAdder box): each person says if they are in HyPlug already, with a link, or a possible match, and if JobAdder kept them twice. Filter by those, tick people, or bring in all matching (up to 200) in one go.
- Bringing in someone JobAdder kept twice brings both records in as one candidate, with the notes and files of each. The summary of a bulk bring-in says who was made, who joined a candidate and who was refused, and why.

## 1.204.1
- A current bonus of "1-2 months" is left out only when nothing calls it guaranteed or fixed, and a salary said with it is asked about, never dropped. "Rs. 25000 - Rs. 30000" reads as a range. A job opened from a mention in the bell shows its Notes & activity again.
- The record you are on keeps its tab when many open behind it, and reopens on a tab a bell link opened. Add company from a job shows More details open when a field there is mandatory or stopped the save. An old unsaved call no longer brings back how it ended.

## 1.204.0
- The open records under the top bar are tidier: each kind is one soft coloured group with its icon and count, and every record is a white chip. All the marks stay: the one on screen, picked, new, finished (green) and a call going on (red). A Find HR search going on shows orange, then green.
- A company you leave while Find HR searches comes back on Find HR, and each record reopens on the tab you last had open. A record opened again from a list or search moves to the left of its group and glows blue.

## 1.203.0
- A full call now has a Summary under it: short points on the person's situation, what they want, notice, concerns and next steps, written by the AI without the salary talk. Calls saved before have a Summarize button; with no AI provider set up it says so.

## 1.202.0
- On a job, Client links is now a tab beside AI assistant, with the number of links on it. Client link for N on the pipeline opens that tab with the link started, and a client's answer in the bell opens it too.

## 1.201.0
- Add job: a company not in HyPlug yet is added from the Company box (+ Add company). It searches LinkedIn for the name at once: pick the right one and its details fill in. Once saved it is chosen, and what you typed in the job stays.
- Under the Hiring contact list, + Add contact: add someone at the chosen company and they become the job's hiring contact. A company's country is now chosen from a list.

## 1.200.2
- Call notes, screening calls and business development calls no longer ask "How did it end?". Calls saved with an outcome before keep its tag on the timeline.

## 1.200.1
- Expected salary written with the currency on both sides, such as "RM25,000 - RM30,000" or "SGD 8000 to SGD 9000", now reads as that range instead of asking you to enter one amount. Two different currencies ("RM 25k - SGD 30k") are still left for you to check.
- A current salary with a bonus given as a range, such as "RM 29,500 + 1-2 months bonuses", now reads the RM 29,500 and leaves the bonus out as performance-based, with a note, instead of asking for one figure.

## 1.200.0
- The LinkedIn companion from the Chrome Web Store now connects to HyPlug by itself: once Chrome updates it (to 1.22.0) and you allow hyplug.co when it asks, no more Connect this HyPlug. Disconnect in its popup still turns it off.

## 1.199.2
- The Dashboard on the top bar is now a small house icon, leaving more room for the other pages. Hover it to see its name; on a phone the menu still says Dashboard beside the house.
- Old Word CVs: a footnote at the end is no longer taken for the person's name, and a place in capitals keeps short words such as WP. Add company: the warning that another company has that LinkedIn page stays when you pick quickly.

## 1.199.1
- A CV in an old Word (.doc) file with the name in its page header now gets that name, not the file's name ("… Resume"). An address on one line without commas ("No 12 Jalan … 50450 Kuala Lumpur") gives the town, and a town in capitals reads as "Kuala Lumpur".

## 1.199.0
- Add company has a Find on LinkedIn box beside the LinkedIn page: type a name such as Meta (it starts with the Name), pick the right one from what LinkedIn shows, and its page, name, website, size, city and country fill in. It needs the HyPlug LinkedIn companion; without it, paste the page.
- HyPlug now warns before adding a company whose LinkedIn page another company in HyPlug already has, and offers to open that one instead.

## 1.198.0
- Companies and Contacts: type, category, role, status, owner and "Not touched in a year" now sit in one Filters panel, opened by the funnel button in the search box. The button shows how many filters are on, and each one shows under the bar to remove with its ×.
- Candidates: Owner has moved into the Filters panel and counts on its button. On all three lists, Possible duplicates is now a small link at the end of the folders row, so it no longer runs off the search bar.

## 1.197.3
- The dashboard's Open jobs panel has its own "Showing" choice: you, recruiters or the whole team. Leads is on the top bar (not under More), beside a shorter search box. A record opened again from under "+7" in the open tabs comes back to the left.
- On a job ad, the Blind / As written / Side by side choice is three icons beside Rewrite with AI, and the Word and PDF downloads sit beside Publish at the top of the card.

## 1.197.2
- Finding a company's HR contacts on LinkedIn works again: LinkedIn changed how its search shows the chosen company, and the companion stopped with "LinkedIn did not show the company filter". Update the companion (Settings › LinkedIn companion) after HyPlug is updated.

## 1.197.1
- The dashboard no longer has the four numbers at the top (open jobs, in progress, moved this week, placed in 30 days), and the Today list shows five rows at a time: scroll inside it for the rest.

## 1.197.0
- CVs are read better: names (with s/o, d/o, anak or a Chinese name in brackets), the location as town, state and country (Malaysia or Singapore added when the CV leaves it out), and each job's title and company, LinkedIn profile PDFs included.
- CVs already in HyPlug are read again with the new rules when you next review their details.

## 1.196.6
- A button that opens a panel, such as Stages above a job's candidates, now stays lit while its panel is open, so you can see it is the one to click again to close it.
- On a phone, the Stages panel fits the screen, and a long name in the open-records strip ends in "…" instead of running under Select all.

## 1.196.5
- On a candidate's page, Move to… and each job's stage now follow that job's own stage template, as on the job (Shortlisted, Sent to client and the like), for every job. Stage history, client links and client emails name the job's own stages too, and record moves such as Screening to Shortlisted.

## 1.196.4
- The Today list on the dashboard shows only your own work: your tasks and reminders, notes that tag you, your interviews, the links you sent, and the applicants, offers, follow-ups and emails to approve on your own jobs and leads. Someone else's work no longer shows on yours.

## 1.196.3
- Record call opens the share window again every time: pick the call's tab and tick Also share tab audio, so the other person is recorded too. A tab shared without its sound is said at once. A Call sound device is used only when you choose it.
- After End, Record call is there again: a second recording is added after the first in the call notes.

## 1.196.2
- Outlook mail no longer gets HyPlug slowed down by Microsoft: HyPlug keeps to Microsoft's limit of requests at a time for each mailbox, waits when asked, and tries a change again once. If Outlook is still busy it says so plainly and that nothing was changed.

## 1.196.1
- CVs that set out each job as Position, Duration and the company's address now get the company and job title right, and Read again no longer puts a wrong job at the top of the work history. Check: press Read again on a CV that was read wrong.
- Merging duplicates and undoing a merge lose nothing; a call's outcome and Call back day stay through a reload; notes brought in from JobAdder keep their own date, marked From JobAdder, and never count as today's work; On Hold jobs stay on hold.

## 1.196.0
- Your JobAdder history can be brought in: people as a read-only archive (under candidate search, From JobAdder · last active and the year, with Bring into HyPlug to add or join them), and their companies, contacts, jobs and placements with fees, marked From JobAdder.
- Reports and a client's all-time billing include JobAdder placements; on Placements they are read-only and show Invoiced in JobAdder. Salaries and fees from JobAdder show only to roles that see them.

## 1.195.0
- Calls end in one tap: Interested, Not now, Not interested, Call back, No answer or Voicemail, shown on the timeline (optional). Call back offers a day to be reminded. Once HyPlug has learned from enough calls it suggests one: tap it to choose it.
- With the AI off or its limit used, call notes said aloud are still sorted into the boxes, roughly and free: each sentence as said, in the box nearest in meaning. Check each box before saving.

## 1.194.0
- The CV reader learns from the corrections people make, in every company on this server: it picks the candidate's own name, email, phone, location, nationality, country of residence and work pass more often, always among what the CV says.
- Check: Settings › System, under CV readings corrected, says whether CVs are read with what it learned and how many AI double-checks it saved.

## 1.192.1
- On the candidates list, each column you can sort has a clear up-and-down mark (the sorted one lit) and a hand over its name, as Name has: click to sort, again to flip.
- The Updated column sorts too: the most recently updated first, then the longest untouched first.

## 1.192.0
- One duplicate check everywhere a candidate comes in: the same email or LinkedIn joins them; the same phone with another name goes to Candidates › Possible duplicates, side by side with what matches, to Merge or mark Not the same person.
- A merge can now be undone for 30 days: Undo merge on the kept candidate's history, or Settings › Merged candidates.

## 1.191.0
- One Today list on the dashboard, best first, in place of Needs you today, Your tasks, Offers to approve, Lead follow-ups and My upcoming interviews. Each row has a button to act on it, and Done or Later. The Open jobs table stays.
- /date now works when you edit a saved note, as when you write one: pick the day and Save sets the reminder.

## 1.190.0
- What's new: after an update, a small panel like this one lists what changed since you last looked. The What's new link beside the version number at the top opens the whole list.
- Check: Got it closes the panel, and it stays closed on your other computers until the next update.

## 1.189.0
- Catch me up, in place of Summary, in the assistant on a candidate's or job's page: where things stand, who we wait on, risks and the next step, from the last 90 days. Sensitive notes, salaries, phones, emails and names never go to the AI.

## 1.188.0
- Add to a job in one click: tick candidates and press Add to a job. AI search can start from a job, and a job lead has Create job from this lead.

## 1.187.0
- The LinkedIn companion keeps working after it updates: no more pressing F5 on LinkedIn, WhatsApp Web or HyPlug tabs. Owners and admins can turn its actions off for the company.

## 1.186.0
- A candidate's page now shows, under the name, the jobs they are on (stage and days in it) and their last contact.

## 1.185.0
- Settings › System › Problems (owners and admins): the errors people hit in HyPlug, grouped, with Copy for the helper. Personal details are taken out before anything is kept.

## 1.184.0
- Shortlist links: a client can ask a question before answering, and change their answer within 30 minutes. The page shows your name, email and phone.

## 1.183.0
- Reading a CV again never undoes a value you set: the candidate's Details shows "CV says X · you set Y" with Keep mine or Use the CV's.

## 1.182.3
- A job's board keeps two buttons for the candidates you tick: Email client about them, and Client link. Email each candidate separately is still on the Candidates and Contacts lists.

## 1.182.2
- Fixes after a review: an email always opens, even while Outlook is still syncing; a careers page job that has closed no longer names the browser tab; a new careers page address shows in Settings at once.

## 1.182.1
- Fixes after a review: links shared from an old careers page address still reach your company; only people who got an email can see and add its reactions; deleting a job lead also takes its copies on other sites out, and out of every folder.

## 1.182.0
- React to emails as in Outlook: 👍 ❤️ 🎉 😆 😮 😢 in HyPlug's Outlook reading pane, and see who at your company reacted. Click yours again to take it back.
- Reactions made in Outlook itself do not show here: Microsoft does not share them with other apps.

## 1.181.0
- Delete the job leads you saved, from the lead's panel (owners and admins can delete any). The careers page's browser tab says Careers and your company's name, and owners can change its address in Settings › General.

## 1.180.1
- Fixes after a review: adding a company from a lead whose name has a symbol (such as ®) works again, and the morning search says when the month's searches are used up instead of failing.

## 1.180.0
- Lead follow-ups that run themselves: marking a lead contacted sets a follow-up four days later, with a drafted note on Leads › Today and the dashboard to change, email or copy. Sent sets the next one, up to three.

## 1.179.0
- Leads › Today: each morning, the 10 freshest leads nobody has looked at, best first, each saying why now. Mark each To contact or Not for us.
- Turn on the morning search to look on JobStreet for your open jobs' titles every day.

## 1.178.1
- Pulling a client's LinkedIn job ads works however the company's LinkedIn page was saved, so "Add the company's LinkedIn page in HyPlug first" no longer shows when it is already there.

## 1.178.0
- The LinkedIn companion's side panel has pages: Profile, Connect and Owl as tabs under the header, with Owl's chat filling the panel. It opens on the page you used last.
