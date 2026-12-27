# HyPlug LinkedIn Companion

A browser extension (Chrome, Edge and other Chromium browsers, version 116+)
that lets HyPlug check on LinkedIn whether contacts still work at their
company, fill a new company in from its LinkedIn page, and bring LinkedIn
jobs into Job leads (1.17.0). It reads LinkedIn **in the recruiter's own browser, with their own
LinkedIn sign-in**: HyPlug's server never reads LinkedIn.

## Install and connect

1. In HyPlug, **Settings › LinkedIn companion › Download the companion**
   (a zip of this folder, built with the web app) and unzip it. Open the
   browser's Extensions page, turn on **Developer mode** and choose **Load
   unpacked**: the unzipped folder (or this folder, from a checkout).
2. Sign in to LinkedIn in that browser.
3. Open HyPlug, click the companion's toolbar icon and **Connect this
   HyPlug**. The browser asks to allow that one address; the companion
   then answers only that HyPlug (and LinkedIn), nowhere else. From 1.10.3
   it first checks the address is a HyPlug (it serves this companion's
   `/linkedin-companion.json`, `hyplugcheck.js`): any other site (claude.ai,
   a search, a mail site) is refused and the access just allowed is taken
   back. Addresses connected before are checked when the popup opens, and one
   that is not a HyPlug is marked, beside its **Disconnect**.

## Beside the page (from 1.14.0)

Like Kano's DOCK, the companion opens in Chrome's own side panel: the popup's
**Dock** (or Chrome's side panel menu). Chrome narrows the
page to make room, so nothing is covered, and the panel stays beside every tab
in that window; Chrome's settings choose its side (Settings › Appearance ›
Side panel), an extension cannot. Only the side panel: no floating widget is
drawn in pages (no content scripts on every site).

- `panel.html`, `panel.css`, `panel.js`: the panel, any width up to 700 pixels (no minimum: checked from 280).
  It shows whether this browser's HyPlug is connected, open and signed in
  (**Open HyPlug in a tab** or **Show HyPlug**), and the LinkedIn profile in
  the window's tab in front (the name from its tab title, the profile's own
  address), following the tab chosen, loaded or closed. **Undock** closes it.
  Signed in counts as soon as one HyPlug tab says so (a silent one, signed
  out or frozen, holds nothing up); a HyPlug tab in another window going
  somewhere, and a re-check every 30 seconds while the panel is seen, keep
  that current. The tab is only ever the panel's own window's: if Chrome
  never says which window that is, the panel says so. LinkedIn changes the
  address before the title when one profile leads to another, so the title
  is no name until it has changed after the address did.
- `dock.js` (popup and panel): Chrome opens a side panel only from a click,
  and only when `sidePanel.open({windowId})` is the first thing the click
  does, so the window id is looked up when the page loads and `open()` is
  called synchronously in the click; a failure says why (Chrome before 116,
  an unknown window, Chrome's own reason). Undock uses `sidePanel.close` on
  Chrome 141+, else the panel closes itself (`window.close()`); switching the
  panel off would close it in every window.
- `sidepanel.js` (loaded by `worker.js`): points the panel at `panel.html`
  on every start (`sidePanel.setOptions`), and answers only the companion's
  own panel: a message with no tab, from exactly
  `chrome-extension://<its id>/panel.html` (Kano's check). A page, a frame, a
  content script, the popup or another extension is refused, and
  `panel.html` is not web-accessible, so no site can frame it. Its actions:
  `panelState` (the HyPlug and the tab in front; a signed-in HyPlug answers
  `importReady` at once, so it waits 1.5 seconds at most) and `openHyPlug`.
  It reads no page and sends nothing anywhere.
- The `sidePanel` permission shows no warning when installed, so the Chrome
  Web Store's companion updates by itself once Google has reviewed it. The
  self-update refuses any wider `permissions`, so a companion loaded from a
  folder is updated to 1.14.0 by hand once (download, replace the folder's
  contents, ↻), as HyPlug's companion page says.
- Add to HyPlug (1.15.0): `panelimport.js` (the panel's side) and
  `sidepanelimport.js` (the worker's, loaded by `worker.js`). On a person's
  profile in the window's tab in front, one click: `importProfile` names the
  profile the panel shows (`url`); a tab changed since is refused (*The tab
  changed: check the profile, then try again.*), so the person added is the
  one the recruiter chose. It answers at once (`{started, id}`), and the
  run goes on in the worker: the HyPlug tab used last that answers
  `importReady` is asked `importCheck` (`from: 'linkedin'`, `linkedinUrl`;
  may this person import CVs, is the profile in HyPlug already, across the
  whole company: then nothing is saved), then LinkedIn's PDF is saved by
  `profilePdf` unchanged (its own background tab in that HyPlug tab's group,
  under the one-read lock, with an operation id the worker makes), and handed
  to that tab as `{step: 'import', what: 'cv', from: 'linkedin', linkedinUrl,
  file}`. HyPlug imports it (Source LinkedIn, the link kept, the server
  skipping a profile it has) and answers once read; only its words reach the
  panel, and a link only into that HyPlug. The panel asks `importStatus`
  every second until the run ends, then reads its outcome (`last`, by id);
  no one message waits on HyPlug's read (Chrome ends an event after about 5
  minutes), and the worker keeps itself awake while it runs, the panel open
  or not. A panel opened again while one runs follows it the same way.
  `importStop` stops it at once while HyPlug is asked or the PDF is saved,
  and answers `stopping: false` once the file is with HyPlug (the panel then
  shows the step again, not *Stopping…*). **Open** shows the candidate in a
  new tab beside HyPlug's tab (`openHyPlug` with a page of the connected
  HyPlug), so nothing unsaved in HyPlug's own tab is lost. The bridge waits
  30 seconds for `importCheck` (HyPlug asks its server,
  `GET /v1/cv-imports/linkedin-check`). No new permission.
  `test/importprofile.test.mjs`: the steps, refusals (not a profile, a tab
  changed, no HyPlug tab, signed out, a role without imports, already
  there), Stop in each step, the lock, a panel opened again mid-run, and the
  panel's states.
- `test/panel.test.mjs` (with `test/page.mjs`, a small fake page): the
  panel set on start, the refusals, the states shown, the popup opening it
  inside a click (a fake Chrome that refuses `open()` outside one), and
  Undock on Chrome 141+ and before.

## From the Chrome Web Store

From 1.10.0 the companion can also be installed from the Chrome Web Store, as
**HyPlug Companion for LinkedIn** (unlisted: only people with the link find
it). Every HyPlug build packages it (`linkedin-companion-store.zip`,
web/companionStore.ts): the same files at the zip's root, the store's name and
icons (`extension/store`), without the self-update below. Chrome updates a
store install itself: its popup has no update link, `openUpdater` refuses,
and `bridge.js` tells HyPlug (`store: true`) so its companion page offers no
update. The icons stay outside this folder: the self-update writes only text
files. The store takes a description of 132 characters at most (a test keeps
to it). With both installed (the store's and one from a folder), each
`bridge.js` marks the page (`data-hyplug-companions` on `<html>`, the DOM
every extension shares) and the one from a folder stays silent where the
store's runs (from 1.10.1); HyPlug's companion page says to remove it. HyPlug
says itself when a call a shortcut asked for starts (`callStarted`), so REC
shows however long the microphone prompt took. How to publish it:
docs/playbooks/chrome-web-store.md.

**1.27.0: a second way to read every page, that a redesign does not reach.**
Today's readers and their recipes find a place by LinkedIn's markup (tags,
classes, ids, keys). The second way (`lasting.js`, `lastingcards.js`,
`lastingcompany.js`, `lastingpeople.js`, `lastingwork.js`, `lastingjobs.js`)
goes only by what LinkedIn cannot redraw away: its addresses (`/in/…`,
`/company/…`, `/jobs/view/…`, the company's number in a people or jobs link),
the page's title, the words a person sees, line by line, and what stands
together; accessible names are one more sign, never the only one. It is right
or it gives nothing:

- Whose page it is needs two signs that agree: the address, and the title's
  name drawn on the page (or, with a title that says nothing, a name with the
  address's words and a second sign). The page's own links to another company
  or person: it is still the last one's page, and nothing is read.
- A company's number, which HyPlug keeps for good: its own links only (nearer to
  its name than to any other company, never under "Pages people also viewed"),
  all naming the same one, and one of them must speak for the company: "work
  here" under its name, as many people as the page counts elsewhere, or first in
  its own members card. A size alone may be the group's it is part of, and a card
  that names a rival in plain words has such links too: refused without a second.
- A result is the largest part of the page with one person, company or job;
  its name must agree with its link's or its address's. Suggestions, adverts,
  the site's bar, chat, dialogs, hidden text and mutual connections are never
  results, nor LinkedIn's own words a name, title or place. Of two lines that
  could be the headline, company or place, none is guessed. A list still
  filling (grey bars) is waited for.
- Someone's roles are known by their dates; every role must be settled, or none
  is told. One they hold now that could not be settled, or at a company with no
  page of its own, is told (`roles_unread`), so Add contact never says "no
  current role" of it.
- A job ad's title and company are the page title's own, and something on the
  page must hold its number (the last ad can stay drawn under a new address).
- Save to PDF: only a More in the profile's own top part is pressed, and never a
  "Save to PDF" that was on the page before its menu opened (a document's in a
  post, another person's in a window).
- A person's address can be LinkedIn's number for them (`/in/ACoAAB…`), a company's
  its number (`/company/12345/`): the page's own links have the readable one. The
  first is read where the page was loaded at it, the second as LinkedIn sends it on.

`secondway.js` says when it is asked. Today's readers gave nothing for 10
polls: both are asked from then on, and its answer is taken once it was the
same 3 polls running on a page that stopped growing (about 6 seconds after the
page loads; today's readers gave up after 15 to 20). HyPlug is told the read
was rescued, with the page's sample, and shows it as Coped. Today's readers
gave an answer that passes their own checks: it goes out unchanged after one
look, some hundredths of a second; the second way never replaces it, nor adds to
or takes from a list. Where the two differ HyPlug only hears of it (doubted).
One thing stops an answer: the page names another company, job ad or person, by
two strong signs, 3 looks running; then neither is taken, and it says so. It is
never asked where LinkedIn's filter bar offers the company without having
chosen it. It opens, scrolls and presses nothing, so a job search it rescues
gives the jobs drawn on that page and no next one. What it cannot read: a job
result with no link of its own (LinkedIn's newer list numbers some by a key
alone), dates in a language other than English (the labels of an About page are
read in Malay too), and a company whose every link is for a group of pages.

**1.26.0: reads heal themselves better when LinkedIn changes a page.** Some
places are now found by small recipes, not one selector ("the paragraph saying
Industry, then the first paragraph of the part after it": `findrecipe.js`,
`linkedinplaces.js`): a company's About page (its name, facts and overview), its
People page's heading, a profile's Experience heading, and each Find HR card's
first line, profile link, name, title and place. Each recipe is tried in order,
and what it finds must be the right kind of thing (`findcheck.js`: a name is one
line of words, never a whole card; "Overview" is never a company's name), so a
generic last recipe can still read a page LinkedIn redrew (once the page gave it
the same 3 times running, so never a part LinkedIn drew before the one looked
for), and HyPlug is told the read was rescued. HyPlug can serve fixes for single
places, as selectors or recipes (its answer's `heal` block: checked here, never
run as code, and never for what is pressed, scrolled, typed in or sent, which
stays the companion's own: `PINNED`). A place tries HyPlug's trial fix, then its
applied one, then the companion's own, and a find that is not the right kind is
passed over for the next. A read that failed, or gave something wrong, with a
fix is read again in the same tab without any (`pagefallback.js`: company,
people and profile reads, job searches and job ads; the fix is then left out for
24 hours). A trial fix that fails 3 reads in a row is dropped for 6 hours. What
a read gave is checked too (`readchecks.js`): a read that relied on a fix or a
generic recipe and does not look right gives nothing and counts as failed; one
that used only the companion's own is kept, counted as doubted. To a HyPlug with
healing, the companion tells rescued and doubted reads, up to 4 page samples
(with which node each place found; never of a page read with a fix that is only
being tried: the next fix is checked on them), and how each fix did (a page that
did not need one says nothing of it: LinkedIn often changes a page for some
people first); to an older one, exactly what it told before. A page sample now
names no company (`/company/*`), marks what is not drawn (`hidden`), and keeps
the About page's labels only for a HyPlug that takes them (`samplewords.json`
`words2`).

**1.25.4: Connect + note never takes the right person for the last one.** The
worker took a tab's title for the last person's until it changed again after
the address did. It often never does: LinkedIn may set the title first, a
section of the profile (Contact info, `/details/…`) opened and closed counted
as a new address, and a member number (`/in/ACoA…`) becomes the person's own
address with the title as it was. Then the panel said only "LinkedIn profile"
and Connect refused for ever, F5 or not. Now:

- `sidepanel.js` keeps, per tab, whose address it is (any section of a profile
  is that person), when the address changed, and what the title was before
  (in `storage.session`, so a stopped worker does not forget). A title that
  came with the address or just before it is the next person's; one from
  before is named when the address has the name's words, or after 5 seconds if
  it is not the last person's. Job ads the same.
- `connect/page.js` (`whose`) goes by the page. The top card's own links to
  this address (contact info, a section, an invitation, the link around its
  heading; never a plain link, which may be a mutual connection's) mean go
  ahead, unless the name on the page is not the one a new title gives, or is
  the last person's (a card half redrawn: waited for, then refused); one to
  another person means refuse. With neither, the name must be on the page and
  agree with the title, and the address's words, a page loaded at this address
  or the time since the address changed must bear it out; the last person's
  name at an address without it is refused, however long it stays, and so is
  the next person of the same name without such a link. A page loaded at this
  address counts only while the address has not changed since (a page still
  being received when the next person is clicked is the last one's).
- The last person is a person: after a search, a post or a job ad there is
  none, as its title often says the very name clicked there. So someone found
  by searching their name is not taken for the last person, nor is someone
  left and come back to at once (Home by mistake, LinkedIn's own invitation).
- The name is read from a heading on screen (a hidden h1 is none), else from
  the heading or text in the page that is the name the title gives, also with
  more behind it ("Dana Lim | PMP"; the note has only the name). It must head
  the page: after a plain link to a person (a suggestion's or a search
  result's photo) or below the last person's name it is not the profile's own.
- The top card stops where other people's cards begin, when LinkedIn draws one
  section round the page. So the Connect in its strip "Connect if you know
  each other" is found, named or not. An unnamed Connect whose nearest block
  links only to other people is never pressed, whatever other buttons it has,
  nor one named like this person beside a link to somebody else of that name.
  At a member number, whose page never links to it, the contact info says
  which address is this person's.

**1.25.3: Find HR and Job leads read LinkedIn's newer company pages.** Those
pages have no h1: the company's name is an h2 in the top card (`componentkey`
"pages.topCard.<number>"), and one section around it holds the whole page.
`readHRCompany` waited for an h1 it would never see, so Find HR said "LinkedIn
did not finish loading" on a page that had loaded. It now takes that heading
when there is no h1 (never one in the side column; in 1.26.0 a place read by
recipe, `company.heading`) and the top card alone as the header, so the number
still comes only from the company's own links. When every such link is for the
company with its related pages, the one its top card is numbered as is the
company; that number is never used on its own, as LinkedIn does not say what it
numbers. A People page with its members card drawn and no name where the reader
looks is `changed`: it is said as a page LinkedIn changed, after
`DEADLINES.noNumber`, not as one that did not load (`test/hrcompany.test.mjs`,
`test/worker.test.mjs`).

**1.25.2: a company's details are read from LinkedIn's newer About page.**
That page names the company in its top card's heading, not a page heading, and
lists each fact as a label paragraph ("Industry", "Company size", "Website",
"Headquarters") with its value in the part right after it, not as a list of
terms, so `readAbout` waited for a page it would never see and HyPlug said the
page could not be read. It now also reads those (`company.js`: the top card's
heading, each label's first value paragraph, "Overview"'s first paragraph),
never from the side column or navigation; the older layout reads as before.

**1.25.1: Find HR reads the company's number from LinkedIn's newer People
page.** That page can show the company's size as words, not a link, and its
"N associated members" in a card of its own below the header, so the header's
one number was in an HTTP-valued connections link nothing corroborated, and
Find HR stopped with "LinkedIn did not finish loading the company's People
page" on a page that had loaded. When the header's own evidence names no one
number, `readHRCompany` now also takes the header's connections link (network
`["F"]`, LinkedIn's company-page origin; only read, never followed) and, below
the header, a link that is the page's own count ("477 associated members",
"See all 1,234 employees") where nothing around it, up to the part holding the
header, links to another company, showcase page or school; never the side
column (affiliated pages, "People also viewed", "People also use") or
navigation, and every number found must agree. A group of pages is still said
as a group. A page drawn to its members card with no number (`no_number`; with
numbers that disagree, `conflict` too) says so plainly once it has stayed so
for 15 seconds (`DEADLINES.noNumber`), instead of waiting out its reads and
blaming loading or sign-in; People highlights, drawn first, are not enough. A
sign-in wall still says sign in (`test/hrcompany.test.mjs`,
`test/worker.test.mjs`).

**1.25.0: thumbs up and down in Owl (HyPlug 1.244.0).** Each of Owl's
answers has a thumbs up and a thumbs down, as Bola's have in HyPlug; after a
thumbs down a short correction may be typed (300 characters: "No, the notice
period is in the CV", "Say it shorter"). The panel asks `owlRate` (an answer
id, `up`, `down` or `none` to take it back, the correction), and the worker
hands it to the signed-in HyPlug tab (`sideowl.js`; a malformed answer id is
refused there), which keeps it for the agency, cleaned (names, contact
details, amounts and percentages taken out), and shows what it kept. Bola
learns from it: a later question close in meaning is answered with it in
mind, in this agency only.

**1.24.0: Find HR searches by the company's LinkedIn page, and always
answers.** Find HR already searched by the company's number, read from the
LinkedIn page saved in HyPlug (`currentCompany=["…"]`), and the country's
(`geoUrn=["…"]`), but it also wanted LinkedIn's filter bar to name the
company: a run stopped with "LinkedIn did not show the company filter as …"
whenever the bar wrote the company another way or did not draw it. The reader
is now given those numbers (`readHRSearch(company, country, keywords,
{company_id, geo_id})`) and takes the search's own address holding exactly
each one as the filter (`hrAddressHas`); the bar's names are needed only by
an older HyPlug that sends no numbers. An address with another number, more
than one, or none is no evidence, and the company in the bar as a value
offered but not chosen still stops the run: LinkedIn did not apply it,
whatever the address says. A company whose People page links only to
the people of several pages together now says so, not "did not finish
loading". `companyId` and `peoplePage` answer within 80 seconds (`DEADLINES`,
measured on the clock), under HyPlug's own 90: a tab or a step in Chrome that
never finishes stops the read with a message, closes the tab the read opened
and frees the companion (`test/hrsearch.test.mjs`, `test/worker.test.mjs`).

**1.23.3: Find HR reads LinkedIn's new results.** Since 19 December 2026
LinkedIn draws each people search result as one link to the profile around
the whole card, the name a "link" span in its first line ("Ana Example •
2nd"): `readHRSearch` found no link in that line and read nobody ("LinkedIn
did not finish loading"). It now takes the link around the line and the name
from the span, never the card's words (`hrCardPerson`), even with a fix
applied that points `hr.cardName` at the card-wide link. The last page's
hidden Next arrow (`…-next-button-hidden`) is no next page. When the company
filter is not chosen, the message says what the bar showed not as chosen, or
that no filter bar was found (`hrBarWords`). A page sample also holds the
places the read looked for outside `<main>` (Find HR's filter bar is above
it now), first, and never an id holding a LinkedIn member's id
("SearchResultsACoAA…", which opens their profile): it is left out, and a
key's is `~` (`test/hrsearch.test.mjs`, `test/pagesample.test.mjs`,
`test/worker.test.mjs`).

**1.23.2: Find HR on pages LinkedIn re-addresses or names its own way.**
A tab the companion opened stopped every read with "The LinkedIn tab was
changed or closed" when LinkedIn added options to a company page's address
as it loaded (`/people/?viewAsMember=true`, `#…`), or sent it on to the same
page under the company's own name (a page saved as `/company/12345/` or under
an old name). A company page now counts as the same whatever options or
tracking its address gains (`companyKey`, `samePage`); one moved to another
name before anyone looked at the tab is kept as the page it is now, and its
reader checks that page (`movedCompany`, `companyOfTab`). Another of the
company's pages, another company or a profile still stops the read. Find
HR's company filter counts the company as the pill writes it: no capitals,
punctuation, "Current company:" or legal ending (Sdn Bhd, Berhad, Ltd), a
longer or shorter name, or one cut short with "…" (`hrCompanyChosen`);
another company's name still stops it, and the message says what the filter
bar showed instead (`test/worker.test.mjs`, `test/hrsearch.test.mjs`).

**1.23.1: an offered filter is not a chosen one.** 1.22.1 took every
`<label>` in Find HR's filter bar for a chosen value, so the label of a box
LinkedIn offers but nobody ticked (a company suggested in the bar) counted as
the company filter. A label now counts only when its box or radio, if it has
one, is ticked (`hrChosen`, `peopleCountrySelected`; `test/hrsearch.test.mjs`).
A page sample is kept again where 1.23.0's was refused by the server: a long
text is cut between words, never inside one (part of a word is no word the
server takes), and a frame with no address has no `src`
(`test/pagesample.test.mjs`).

**1.22.1: Import CV under LinkedIn's file button.** Since December 2026
LinkedIn draws a file sent in messages as a Download button with no link, so
`linkedinmessages.js` found nothing to put Import CV and Create job under. It
now also takes that button (`messages.fileButton`): a click asks the worker to
get ready to catch the download (`linkedinMessageCatch`,
`linkedinmessagesimport.js`), and only once it is ready presses LinkedIn's
button and asks what was caught (`linkedinMessageCaught`); the worker stops the download and takes it off the
Downloads list (nothing saved) and hands back its address. A file on LinkedIn
is fetched by the worker with the recruiter's sign-in, as before; the page's
own copy (blob:) is read by the page and sent as it is, kept readable for a
minute by `whatsappkeep.js`, now also put into LinkedIn's page world by the
manifest. No new permission (`downloads` was there for WhatsApp).
Find HR's people search also reads a chosen filter LinkedIn draws as a
`<label>` for a hidden control (no button around it): `hrChosen` and
`peopleCountrySelected` take labels too; the bar's own names never count, and
another company still stops the read (`test/hrsearch.test.mjs`).

**1.22.0: connected by itself.** The store's package comes with its HyPlug's
address (`extension/store/home.json`, https://hyplug.co): the build writes it
into `home.js` (`HOME`) and adds it to `host_permissions`, so no prompt asks
for it. Each time its worker starts (after an install or update, and Chrome starting), the worker
(`home.js`) connects it as **Connect this HyPlug** would: only if the address
answers as a HyPlug (`hyplugcheck.js`), once (its bridge registered, the
address kept), and the bridge put into its tabs already open. **Disconnect**
in the popup keeps it off until **Connect this HyPlug** there again. The
download from a folder has no address (`HOME` empty) and still connects by
hand. Chrome asks a store user once, at the update to 1.22.0, to allow the
new address.

## Update

From 1.4.0 the companion updates itself from the HyPlug it is connected
to: **Settings › LinkedIn companion › Update the companion** (shown when the
HyPlug has a newer one), or **Check for an update** under its icon, opens
its update page (`update.html`). The first time, choose the folder it was
loaded from and allow editing it; the browser remembers that folder. The page
fetches `/linkedin-companion.json` from the connected HyPlug (its version
and files, built with the web app like the zip), writes them into the folder
(manifest last) and reloads the companion: no download, no extensions page.
It only writes files; the browser runs them after it loads the folder again,
as when updating by hand. It accepts only this companion (its manifest name)
at the version it states, with the companion's own kinds of file, and only an
update that asks for no more access than the running one (one that does is
installed by hand, so the browser shows what it asks for). The folder must be
the copy the browser runs (its version is the running one); a write that fails
puts the old files back.

On a company's contacts, **Check employment on LinkedIn** then checks each
contact with a LinkedIn profile (the company needs its LinkedIn page set).
A company's **Find HR** tab reads pages of a LinkedIn people search at that
company (one page per background tab, filtered to the country chosen; the
filters LinkedIn shows must name the company and the country) and, for the
people chosen, their joining dates. On a new contact, their profile's link
in the form is read by itself for their name (profile page) and current roles
(Experience page); editing one, **Update from LinkedIn** reads them again.
Adding a company with its LinkedIn page reads that page's About tab by itself
(editing one, **Update from LinkedIn**): the name, industry, company size, website, headquarters and
overview (what is already typed stays; the AI later picks the closest of the
agency's industries).
On the Leads page, **Find HR** for a lead whose company is not in HyPlug
yet (from 1.6.0) runs a LinkedIn companies search for the company's name and
lists up to five companies it shows, each with its own LinkedIn page
(`linkedin.com/company/…`), its name and the line under it; links to anything
else (a school, a showcase page, a person) are left out.
In the import box, a pasted profile link becomes LinkedIn's own PDF of the
profile (from 1.8.0): the companion opens the profile in a background tab,
opens its **More** menu and clicks **Save to PDF** once (`pdf.js`; from 1.10.3, as Kano does it: More found by its label alone and inside web components, a post's menu never taken, each of the profile's More buttons tried in turn, pressed with the pointer's press and release; once clicked, LinkedIn's download is taken whatever its address says, still checked to be a PDF, and a failure says what LinkedIn did), then takes
the PDF LinkedIn hands the browser (`profilepdf.js`): the download is stopped
and taken off the Downloads list, and the file fetched with the recruiter's
LinkedIn sign-in, only from `www.linkedin.com` or `*.licdn.com` (or a
`blob:` the LinkedIn page made, read in its own tab), only if it is a PDF of
10 MB or less. It goes only to the HyPlug page that asked. This needs the
`downloads` permission and LinkedIn's file host (`*.licdn.com`), so 1.8.0 is
loaded by hand once (the self-update refuses an update that asks for more).

Recording a call into HyPlug (from 1.9.0, `callshortcuts.js`), with a
candidate's notes or call open in HyPlug: **Ctrl+Shift+8** on the call's tab
(WhatsApp Web) gets that tab's sound for the HyPlug page with
`tabCapture.getMediaStreamId` (Chrome allows it only for the tab the shortcut
was pressed on), with no share window; **Ctrl+Shift+9** (a global shortcut:
it works with the WhatsApp app in front) brings the HyPlug tab forward and
opens Chrome's share window for the screen and its sound
(`desktopCapture.chooseDesktopMedia`). Either one again ends the call. The
HyPlug page does the recording, with the microphone, as its **Record call**
does: the companion asks it through `bridge.js` which page has a call open,
and records and sends nothing itself. The toolbar icon says **REC** while a
call it started is recorded, or **!** with the reason it could not start. The
keys can be changed at `chrome://extensions/shortcuts`. This needs the
`tabCapture` and `desktopCapture` permissions, so 1.9.0 is loaded by hand once.
Every HyPlug tab is asked at once; the page is given two minutes to start
recording (it may first ask for the microphone). The icon stops saying REC
when the HyPlug tab recording the call is closed (from 1.9.1). The PDF of a
profile is taken only from a download about that profile (its referrer), not
from another LinkedIn tab saving someone else's PDF meanwhile.

## What it does, and does not

- For each contact HyPlug asks about, it opens their LinkedIn Experience
  page in a background tab, reads the dates of their time at the company's
  exact LinkedIn page (by its link and LinkedIn's number for the company), and
  closes the tab, unless you looked at it (then it is yours and stays open).
- Like CV Studio, the HyPlug tab and the LinkedIn tabs it opens are kept
  together in a purple "HyPlug" tab group (in that window only).
- One read at a time, bounded (about 50 seconds at most), stoppable. It stops
  at a sign-in, check or restriction page; it never tries to get past one.
  The company read follows CV Studio's access rules (its reader's issue()):
  a checkpoint, sign-in or challenge address, a captcha the recruiter can
  see (not an invisible one), a blocking heading such as "Security
  verification", or a restriction notice within one sentence stops it, with
  the reason; a page that names itself as another company is never read.
- No AI, no LinkedIn messages, no browsing of its own; it sends the dates only
  back to the HyPlug page that asked (and, from 1.21.0, counts of how its reads
  went: see Kept working when LinkedIn changes).
- The dates are what the profile shows, not proof: a hidden or collapsed role
  is "unclear", never "left".

## Connect + note (from 1.16.0)

Kano's LI feature, in full, in the side panel: on a person's profile in the
window's tab in front, **Connect + fill note** presses that person's Connect
and fills the note. It is the one thing the companion does on LinkedIn for
the recruiter, and only on their click. LinkedIn may still restrict an
account that sends many invitations, however they are sent; the panel says so
while a limit is looser than its default.

- The panel's layout (1.16.1): the profile in front, its card holding a
  compact **Add to HyPlug** (soft purple, a + icon, 32 pixels) under the
  LinkedIn address and in line with the name, with its Stop, progress,
  result and errors under it; not on a profile, the card says so and has no
  button (a run already going still shows how it goes there). Below it the
  Connect card, always shown: no tabs (1.16.0's Add | Connect tabs and
  `paneltabs.js` are gone; a folder install updated from 1.16.0 keeps an unused
  `paneltabs.js`, as the self-update never deletes files, and an update drops the
  tab it remembered). The panel has no minimum width, so a scroll bar
  or a zoom never cuts it off on the right. The header
  shows the logo, HyPlug and its version over a state line: a green dot and
  *Connected* while HyPlug is connected and signed in (the address only in
  its tooltip and for screen readers), or the dot and a short word
  (*Signed out*, *HyPlug not open*, *Not connected*) otherwise, with what to
  do in the hint below it; Open HyPlug and Undock are icons at the right.
  A result is said once (LinkedIn's stop for the day only in its own box). Only the {name} · {fullname} · {last} hint is
  written out; Auto-send and Back to the defaults explain themselves in a
  tooltip, and the rest (status, warnings, results) shows only when there is
  something to say.

- The note: a box that counts against its limit as you type (300 by default,
  any whole number from 1, at most 3000, kept; an emptied field, 0 or words
  are refused, never a 1-character note; typing stops at it, and a longer
  saved note says only the first part goes in). Saved notes (save, choose, delete after
  asking; one per name in any case, sorted; the choice remembered; a draft
  never overwritten by another window's save; Save and Delete wait for a
  save in flight; the panel looks again when focused or shown): {name} or {first}, {fullname} or {full}, and {last}
  come from the profile's name (its heading, else the tab title).
- **Auto-send** is off: the recruiter presses Send on LinkedIn. Turned on,
  the companion presses Send once, only when the invitation it opened has
  exactly one, after checking the person's name and the note once more; never
  twice, and "not confirmed" when LinkedIn leaves it open.
- The page side (`connect/dom.js`, `find.js`, `note.js`, `send.js`,
  `page.js`), Kano's `kanoLiPageConnectWithNote` in small files: injected by
  the worker with `executeScript` (the files, then one call) into the
  panel's window's ACTIVE tab, only on a person's profile:
  `www.linkedin.com/in/<them>` and any section of it (`/details/…`,
  `/overlay/…`); another LinkedIn host (`linkedin.com`, `uk.linkedin.com`)
  is said to need www.linkedin.com, the only host the companion may act on; a
  member-id address (`/in/ACoA…`) is given 3 seconds to become the person's
  own. Recruiter and Sales Navigator pages are said to be unsupported. Connect is
  found in the top card or under the profile's More (also LinkedIn's
  server-driven "More", inside shadow roots, as a bare `div` by its
  `componentkey`, in French, Spanish, German, Italian, Portuguese, Korean,
  Japanese, Indonesian and Russian wording), never in the suggestion rail,
  the site's own menus, a feed post, a carousel or a "People you may know"
  card, and never an "Invite <someone else> to connect" (its first and last
  name both this person's, titles such as Dr. and PhD aside). A Connect
  counts when its label names this person (in full or by first name), in the
  top card (the heading's section, or its nearest block with Message, Follow
  or More), in an open menu, or as the one Connect a press of this profile's
  More brought on screen (LinkedIn's server-driven menu is a plain popover).
  Each control hears ONE click sequence (a Next never skips a
  step). The run acts only on the profile that was checked: the worker looks
  at the tab again just before the run, and the page checks its address
  before every press ('moved' if LinkedIn went to another page; after
  Connect, LinkedIn's `/preload/custom-invite/?vanityName=<them>` is still
  this profile). LinkedIn changes the address, the title and the page one
  after the other, so before Connect the top card must be this person's
  (1.25.4, above); otherwise nothing is pressed ('profile-mismatch', with what
  was seen, never a name, under Details). "Add a note" is pressed before any note box is taken
  (LinkedIn keeps a hidden one ready), the box must be really on screen (a
  hit-test), and the note must read back exactly. A chat already open is
  never touched.
- LinkedIn's own stop signs: a dialog saying the weekly invitation limit is
  reached, that it wants the person's email, that it cannot send, or a
  security check ends the run showing LinkedIn's words. The weekly limit and
  the security check stop Connect for the rest of the day (**Carry on
  anyway** after asking); the email and cannot-send ones are about that one
  person, who is remembered and not tried again, and the next profile goes
  ahead. Nothing in those dialogs is clicked. A warning inside a working
  invitation ("You're close to the weekly invitation limit") is no stop
  sign. "No free personalised notes left" ends only that run.
- Limits the recruiter sets (`connect/limits.js`), any whole number, NO
  maximum (the owner: "let me have the option to change the number"):
  invitations a day (20 by default), in the last 7 days (80), seconds
  between two (60, plus a random extra of up to half). **Back to the
  defaults**; a note while one is looser than its default (only a note: the
  companion uses the number). Counted: each run that pressed Connect. Each
  run is entered as counted before it reaches the page, in the same step as
  the limits' check (two clicks at once never both pass), and dropped only
  when the page's answer shows nothing was pressed; with no answer (the tab
  reloaded mid-run) it stays counted. A run whose answer says to try again
  (Connect pressed, but no note box, the note did not go in, the invitation
  did not open, Stop, the page moved or went wrong) may be tried again for
  that person the same day, with no gap: the retry takes its place, so it is
  counted once.
- Remembered (`chrome.storage.local`, this browser only, written only by the
  worker, one change at a time): the settings, the saved notes, and for each
  invitation opened the profile's address, the time and what happened (never
  the note), so no one is invited twice; Pending on LinkedIn is remembered
  too. **Clear history** forgets the addresses and keeps the counts.
- **Stop** ends a run at its next step (never after Send was pressed), and
  holds when pressed before the page's part began (nothing pressed). One
  run at a time, the slot taken before anything is awaited; no list of profiles, no queue, no alarms, nothing while the
  panel is closed. No new permission (scripting, storage and LinkedIn were
  there), so a companion from a folder updates by itself.
- `connect/worker.js` (the worker's actions, from `panel.html` only),
  `connect/templates.js` (saved notes), `connect/panel.js`,
  `connect/panellimits.js`, `connect/panel.css` (the panel's section).
- Tests: `test/connectpage.test.mjs`, `test/connectsafety.test.mjs` and
  `test/connectguard.test.mjs` and `test/connectwhose.test.mjs` run the page side in Chromium against mock
  LinkedIn pages (Kano's matrix and cases, the stop signs, a tab that moved,
  someone else's Invite, one click per control, another person's top card
  still showing); `test/connectworker.test.mjs`, `test/connectrace.test.mjs`,
  `test/connecttemplates.test.mjs`, `test/connectpanel.test.mjs` and
  `test/connectsync.test.mjs` (Kano's live sync of saved notes across open
  panels) the worker and panel with a fake browser.

## LinkedIn jobs (from 1.17.0)

The owner's "job leads are meant to crawl leads from linkedin": CV Studio's
Job leads search, for HyPlug's **Leads › Job leads**, and one ad per click
from the side panel ("One ad per click", "Save only the ones I pick").

- **Find on LinkedIn** (`jobsearch.js`, loaded by `worker.js`; the HyPlug
  page drives it, as CV Studio's job-search-walk.js): HyPlug sends job
  keywords, a location, maybe one company (LinkedIn's number for it, `f_C`)
  and how many pages (3 by default, 15 at most). The companion opens that
  LinkedIn job search in a background tab of the recruiter's own browser,
  in the HyPlug tab group, and is bound to it: each read checks the tab is
  still that search (same keywords, location, company and filters, CV
  Studio's `jobSearchKey`), not a sign-in or check page, and within its caps
  (the pages asked for, 8 scrolls a page, 10 minutes); the binding survives
  the worker restarting (`chrome.storage.session`). It reads only the
  results list (company, title, place, posted day or "2 days ago", the short
  summary), scrolls it and clicks Next; HyPlug shows the jobs as a list to
  pick from and saves only those picked. The tab stays open afterwards (it
  is the recruiter's). **Use a search already open** lists the LinkedIn job
  searches open in tabs (`jobSearchTabs`) and reads the one chosen. Stop
  ends it at the next step. One run at a time, shared with every other read
  (`current`). A run HyPlug left without ending it (its page reloaded or
  closed mid-run) is ended before any other read starts: its HyPlug tab
  closed, no read for 90 seconds, or past its 10 minutes (`expire`). The
  location LinkedIn shows must be the one typed or start with it and a
  comma ("Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia").
- **Read ad** on a lead from LinkedIn (`jobAdRead`): reads the description of
  that ad where the recruiter has it open in a tab; it opens nothing. Beside
  a search, the results card alone (the ad's pane not drawn yet) is waited
  for and never taken as the ad's text.
- **Save this job ad** (`sidepaneljob.js`, `paneljob.js`): on a LinkedIn job
  ad (`/jobs/view/<number>`, or a search with that job picked) in the
  window's tab in front, the panel shows the role and company and one
  button. The click reads that ad (still the one shown, checked again just
  before sending) and hands it to the signed-in HyPlug tab, which saves it
  with the recruiter's own sign-in (`POST /v1/job-leads/capture`). The panel
  says **Saved to Leads** or **Already in Leads** with the job and company
  HyPlug saved, and **Open in HyPlug** (the lead's panel). Moving from one
  ad to the next, the panel shows the new ad's number until its tab title
  changes, never the last ad's title. Only a posted day LinkedIn gives is
  sent ("3 days ago" is not). The button is off while saving, so one click is one
  save; an older HyPlug, a signed-out one or a role that cannot save leads
  is said plainly.
- No new permissions: the same LinkedIn host access, tabs, tab groups and
  side panel as 1.16.

**1.17.1:** LinkedIn keeps loading job cards into the list while it is read; a list that grew is read again before scrolling or paging (three tries, costing no page or scroll) instead of stopping as a changed search. A search is the same while its keywords (whatever their case and spacing), filters and sort are: LinkedIn tidying the address as it opens, or adding its place code and distance later, no longer stops it. A real change is named in the message (the setting, e.g. keywords or sortBy; never its value).

**1.21.1:** Find HR's people search reads LinkedIn's filter bar as it is drawn since December 2026: a chosen filter is a green pill named after its value ("Veremark ▾", "Malaysia ▾"), not a ticked box, so every search stopped with "LinkedIn did not show the company filter". A pill, a pill whose label says "… filter is currently applied", or a ticked box (as before) counts; the bar's own names ("People", "Current companies", "Actively hiring", "1st"…) never do, and another company or none still stops the read (`readHRSearch`, `test/hrsearch.test.mjs`). No new permission.

**1.21.0:** No reload after an update. When the companion is installed, updated or reloaded, the worker (`opentabs.js`, at its start and on Chrome's onInstalled, once per loaded companion: Chrome empties `storage.session` each time) puts this version's page scripts into every tab already open on LinkedIn (the manifest's `linkedinmessages.js`), WhatsApp Web while it is on (`whatsappsetup.js`'s scripts, in their order and worlds) and a connected HyPlug, that exact address (`bridge.js`), in the top frame, as Chrome would on a load; a discarded tab loads them itself when opened. Each of those scripts runs once per page as this companion (a copy still connected is never doubled), marks what it adds (`data-hyplug-copy`) and the page (its newest copy), and takes the older copy's place: that copy's buttons, bar and alerts (and those of a companion before 1.21.0, unmarked) are replaced, and the copy Chrome cut off (its `chrome.runtime` gone) hears that a newer copy is here (a `hyplug-companion-copy` event on the page) and clears itself away: its buttons, style, watching of the page and listeners; a cut-off bridge stays silent. Only where no new copy came (it could not be put in) does a click still say "Reload WhatsApp (press F5)", "Reload this LinkedIn page" or "Refresh this page". `whatsappkeep.js`, put in again, keeps a file's address once. No new permission: only the access the companion already has.

**1.20.1:** A company's LinkedIn page in whatever form HyPlug saved it (no last slash, a country's own LinkedIn such as my.linkedin.com, an /about/ or /people/ after it, a ?trk=, a character such as ® encoded or not) is opened as LinkedIn names it, never refused as "Add the company's LinkedIn page in HyPlug first".

**1.20.0:** The side panel's three parts are pages, as tabs under the header (the owner's choice A of three previews): **Profile** (the tab in front: Add to HyPlug, Save this job ad), **Connect** (Connect + note, with the person it acts on at its top) and **Owl** (its chat filling the panel, the box to ask at its foot). The page used last opens next time; the arrow keys move between the tabs; a file dragged over the panel opens Owl, which takes it. The description is back within the Chrome Web Store's 132 characters.

**1.19.1:** Review of 1.19.0: Import CV and Create job come back under a file when LinkedIn draws its message again (with what it became), LinkedIn tabs open before an install or update get them without a reload, a file whose address leaves LinkedIn is refused, and a file's conversation on the messaging page is its own thread's; the worker stays awake while HyPlug reads a CV from Owl or a LinkedIn message (it can take minutes); a file dropped on Owl while another is sent stays.

**1.19.0:** Owl takes files and voice: a CV or job description dropped on it (or picked with the paperclip) shows as a card, **Add as candidate** imports it into the open HyPlug (as a CV from WhatsApp is) and **Create job** opens HyPlug's Add job filled in from it; the **microphone** records a question, which HyPlug's speech reader (Whisper) writes out, and Owl asks it (the first time, a tab of the companion's own asks Chrome for the microphone: micallow.html). In **LinkedIn messages** (the messaging page and the chat boxes), **Import CV** and **Create job** under each CV or job description sent, as on WhatsApp Web: the file is fetched from LinkedIn with the recruiter's sign-in (LinkedIn's own sites only) and handed to HyPlug (source LinkedIn). No new permission: LinkedIn's page script is declared in the manifest, on the LinkedIn access the companion already has.

**1.18.3:** Connect + note finds LinkedIn's "Add a note" when it is a link (or any element) rather than a button, in an invitation drawn as one box that itself says "Add a note to your invitation?", and clicks that control, never the box.

**1.18.2:** Find HR reads LinkedIn's company search in its newer layout (the company links in the results, whatever the cards look like), so "LinkedIn did not finish loading" no longer shows when the results are there.

**1.18.1:** Owl's Read page never reads HyPlug's own pages (a record there reaches the AI only by HyPlug's own rules, in its AI assistant); with the AI not set up, /find still works and a question says so.

**1.18.0:** Owl, brought over from Kano: the recruiter's own chat with their agency's AI, in the side panel below Connect + note. It asks through the open HyPlug tab (signed in), with HyPlug's AI provider and monthly allowance, and the chat is kept in HyPlug (the same in every panel and on every computer). **Read page** (on at first, remembered) sends the page in front with each question: the text selected (more than a few words), else the page's main text, up to 12,000 characters, and on a LinkedIn profile its person's name; HyPlug takes the name, emails, links, phone numbers and amounts out before the AI sees it. It reads LinkedIn (and sites the companion was given); elsewhere it says so and answers without the page. **/find** a name, email or phone searches HyPlug's candidates, jobs, companies and contacts (no AI; names alike for typos); /find alone finds the name selected on the page, else the LinkedIn profile's person. Enter asks, Shift+Enter is a new line. Answers are drawn as paragraphs and points, never as HTML.

**1.17.3:** Connect + note pressed Connect, but LinkedIn's "Add a note" no longer answered: LinkedIn now draws its invitation in a shadow root (or a frame of its own) and hears clicks and typing above it, where the companion's pressed events never arrived. Each press is now one composed click, as a real one is (pointer events as pointer events, at the button's centre), the note's typing is composed too, frames of the page are looked in, and an "Add a note" still shown after a press is pressed once more with the browser's own click.

**1.17.2:** A WhatsApp tab left open while the companion was updated or reloaded is cut off from it by Chrome. Import CV (and the picked-photos bar) there now says "The HyPlug companion was updated. Reload WhatsApp (press F5), then try again." instead of "Cannot read properties of undefined (reading 'sendMessage')", and WhatsApp is not asked for the file first.

## Kept working when LinkedIn changes (from 1.21.0)

- **Page locations.** Where things are on LinkedIn's pages (the CSS
  selectors every reader uses: `reader.js`, `company.js`, `roles.js`,
  `pdf.js`, `linkedinmessages.js`) is one table, `linkedinfind.js`, with
  the companion's own values built in (its `VERSION`). HyPlug serves the same
  table from your own server (`GET /v1/companion/page-locations`, the file
  `backend/internal/modules/companion/pagelocations.json`, shipped with the
  server). When LinkedIn changes a page, fix the selectors in that file,
  raise its `version` above the companion's, and update the server: every
  companion uses it within the hour, with no new companion and no Chrome Web
  Store review. A test checks the two tables stay the same until then.
- `pagelocations.js` asks through the open HyPlug tab (with its sign-in: the
  companion holds none) when the worker starts and about hourly, and keeps
  the last answer in `chrome.storage.local`. A table is used only when it is
  newer than the companion's own and passes every check (known places, 1 to
  12 selectors of at most 300 characters, no markup, no `{`, `;`, `\`,
  `url(` or `javascript:`); in a page, a selector the browser cannot read is
  dropped. On any error the companion's own are used. Nothing in it is run.
  Each time `linkedinfind.js` is put into a LinkedIn tab (by the manifest,
  the open-tabs pass or a reader) it reads the kept answer itself.
- **A read LinkedIn redraws** half-way (the script could not run, or the page
  changed under it) is read again, twice at most, then said to have failed.
- **How the reads went.** Each read counts as worked or failed (by read:
  profile, experience, company page, people search, job search, job ad...,
  and companion version). HyPlug is told with the hourly ask and soon after a
  failure. A failed read also sends a private **page sample** (companion 1.23.0, HyPlug 1.207.0,
  `pagesample.js`, put into the tab only then): the page's elements (up to
  1500, 80 KB) with their roles, aria-*, componentkey, data-test* and class
  names, links reduced to the kind of page ("/in/*"), and only LinkedIn's own
  words (People, Current companies, Connect, Next, Present...) and the values
  HyPlug asked the read for (as {{company}}, {{country}}, {{keywords}});
  every other word becomes its shape ("Aa·3"), so never a name, title,
  message, email, phone number or profile address. With it go the page
  locations the read looked for. HyPlug's server checks it again before
  keeping it (the same words: `samplewords.json`, a test keeps them equal).
  Owners and admins see the last 7 days in **Settings › LinkedIn companion**
  ("LinkedIn changed the people search", Copy page sample, Suggest a fix),
  and the server's alert email says when a read keeps failing.
- **A suggested fix.** An owner or admin may ask HyPlug's AI for new
  selectors for the places the sample shows are gone; each is checked
  against the sample (how many it finds there before and after) and applied
  only when they say so. An applied fix is served to every companion of the
  agency with the page locations (a version above the server's file), within
  the hour, and can be undone.
- **Off switches.** An owner or admin may turn an action off for everyone in
  the agency (Connect + note, Add to HyPlug, Import CV / Create job on
  WhatsApp Web and in LinkedIn messages, Save this job ad). The side panel
  disables it and the worker refuses it with "Turned off by your HyPlug admin
  for now."; before a click an answer older than 5 minutes is asked again,
  waited for 2 seconds at most (an older HyPlug never answers), then the last
  answer is used.
- **Put on a job.** Add to HyPlug's **Put on a job** lists HyPlug's open jobs
  (asked through its tab, so only those the recruiter may see); HyPlug puts
  the person on the job chosen with the recruiter's own permissions.

## Files

- `reader.js`: CV Studio's LinkedIn reader (v24.6.585) (`readHRJoined`,
  `readHRCompany`): what is read and how dates are judged. HyPlug's few
  changes are marked in it: "30+ days ago", a profile's name from its tab
  title, and `readJobPick` marking a read of the results card alone
  (`from_card`, the ad beside it not drawn yet) so its summary is never saved
  as the ad's text.
- `pdf.js`: on a profile, its own More menu opened and Save to PDF clicked,
  once; never on another profile, nor at a sign-in or check page.
- `callshortcuts.js`: the two shortcuts that record a call into HyPlug
  (loaded by `worker.js`); `bridge.js` passes its questions to the page.
- `profilepdf.js`: the PDF LinkedIn hands the browser after that click,
  caught, checked and sent back (loaded by `worker.js`).
- `roles.js`: HyPlug's own small reader (in the same style): when a
  contact's time at the company ended, the roles shown as current at other
  companies, with each company's LinkedIn page: where they work now.
- `company.js`: HyPlug's reader of a company's About page and of a
  companies search (same style), with CV Studio's access rules.
- `worker.js`: the background worker: who may ask (connected HyPlug pages
  only), the tabs it opens and closes, and the checks on what it returns.
- `bridge.js`: runs on the connected HyPlug page and passes messages.
- `home.js`: the store package's HyPlug (`HOME`), connected by itself at install, update and start (1.22.0; loaded by `worker.js` and the popup).
- `opentabs.js`: after an install, update or reload, puts this version's page scripts into the LinkedIn, WhatsApp Web and HyPlug tabs already open (1.21.0; loaded by `worker.js`).
- `linkedinfind.js`: where things are on LinkedIn's pages, the readers' one table, and the places a page's reads looked for;
  `pagesample.js`: a failed page's private sample (1.207.0);
  `pagelocations.js`: HyPlug's page locations, off switches and read counts (1.21.0; see Kept working when LinkedIn changes).
- 1.26.0, healing: `linkedinwords.js` (LinkedIn's own words), `linkedinplaces.js` (what each place is, the
  companion's own recipes, the places each read owns), `findcheck.js` (whether a find is the right kind of
  thing), `findrecipe.js` (recipes: checked and run, read-only), `heal.js` (the table from HyPlug's fixes),
  `readchecks.js` (whether a read's value looks right), `pagefallback.js` (a read again without fixes),
  `readtab.js` (a read in a background tab, moved out of `worker.js`), `companyreads.js` (a companies
  search and a company's About page read in a tab, moved out of `worker.js`).
- 1.27.0, the second way: `lasting.js` (the page as lines, links and parts; LinkedIn's own words), `lastingcards.js`
  (lists and cards), `lastingcompany.js`, `lastingpeople.js`, `lastingwork.js`, `lastingjobs.js` (the reads), put into
  a page after the readers; `secondway.js` (when it is asked, and whose answer is taken; loaded by `worker.js`).
- `popup.html`, `popup.js`: connect or disconnect a HyPlug address; Dock; check for an update.
- `panel.html`, `panel.css`, `panel.js`, `dock.js`, `sidepanel.js`: the side panel (see Beside the page);
  `panelimport.js`, `sidepanelimport.js`: its Add to HyPlug (1.15.0; in the
  profile card since 1.16.1).
- `jobsearch.js`: Find on LinkedIn and Read ad (1.17.0); `sidepaneljob.js`,
  `paneljob.js`: the panel's Save this job ad (1.17.0).
- `update.html`, `update.js`, `updater.js`: the self-update (see Update).
- `test/worker.test.mjs`: the worker with a fake browser,
  `test/updater.test.mjs`: the update with a fake folder, and
  `test/reader.test.mjs`: the readers on pages laid out as LinkedIn draws
  them, `test/jobreader.test.mjs`: the job-search and job-ad readers,
  `test/jobsearch.test.mjs`: Find on LinkedIn bound to its tab, and
  `test/paneljob.test.mjs`: Save this job ad, `test/pagelocations.test.mjs`:
  the page locations, read counts, redraws and off switches,
  `test/pagesample.test.mjs`: a failed page's private sample,
  `test/findrecipe.test.mjs`, `test/healing.test.mjs`, `test/readchecks.test.mjs`: recipes, healing and
  read checks, `test/healingtab.test.mjs`: healing with the worker reading a real page (`test/livetab.mjs`;
  1.26.0), `test/healshared.test.mjs`: what the server and the companion must agree on for healing (the server's
  own test files), and
  `test/importjob.test.mjs`: Put on a job (all with `node --test`, part of
  `task test:web`).
- `test/lasting.test.mjs`: the second way's rules, `test/secondway.test.mjs`: when the worker asks it, `test/drill/drillfloor.test.mjs`:
  never a wrong answer from the drill's pages, and a share right that may not drop (1.27.0).
  `test/lastingpages.test.mjs` and `test/lastingrefused.test.mjs` (`lastingtab.mjs`: one page in a tab): the kinds of page
  two blind testers and our own trials found it wrong on, read right or refused; `test/ownreaders.test.mjs`: the mistakes
  of today's readers mended with it.
- `test/drill/`: LinkedIn's redesigns, tried before LinkedIn makes them (1.27.0). Made-up pages for every
  read (`models.mjs`: what a page means, and the traps around it), drawn as LinkedIn's older and newer
  pages (`older.mjs`, `newer.mjs`), redrawn in some 30 ways alone and together (`redesigns.mjs`), read as
  the worker reads them (`ways.mjs`) and scored: right, partly, refused, said there is none, wrong
  (`score.mjs`). `node test/drill/run.mjs` prints the table in about a minute (one read, `--seed 2`,
  `--size full`, `--way second`, `--chromium`: see its top; `--page` reads one page again, `--html` keeps
  it to look at); tests use `drill()` (`drill.mjs`). Run it before and after changing a reader: nothing
  may become wrong. `drill.test.mjs` holds the drill to its word, `drillbrowser.test.mjs` to Chromium's.

## WhatsApp Web (from 1.11.0)

**Use in WhatsApp Web** in the popup asks Chrome for web.whatsapp.com (an
optional permission, so nothing changes until then) and registers
`whatsappkeep.js` (in WhatsApp's own page, at its start: while a file is
being taken, a download's `blob:` address is let go a minute later, so it can
still be read; from 1.13.3 only then) and
`whatsapp.js` (the buttons). Under each file and picture in the open chat
it puts **Import CV** and **Create job**. A click takes that file (a picture
from the page; a document through WhatsApp's own download, which
`whatsappimport.js` in the worker stops and takes off the Downloads list)
and hands it, with the chat's name and number, to the HyPlug tab used last
(`askPage`, step `import`; `bridge.js` waits up to four minutes for it).
HyPlug imports it as Outlook's Import CV does and answers with the
candidate's link, or opens Add job. The worker answers WhatsApp's messages
only from WhatsApp Web's own top frame. Where WhatsApp keeps things is in
`FIND` (whatsapp.js) alone; **Copy a page report** (`whatsappsetup.js`)
copies the open chat's shape (element kinds, icon names and counts, digits
in ids masked) for fixing it, never a name, number or message.

From 1.12.0 a CV sent as several photos is one CV: Import CV on an album
takes all its photos (WhatsApp draws four at most, "+N" on the last: from
1.13.3 a larger album is not imported with pages missing: its button says so
before any click, *Can't import: only 4 of 6 pictures shown*, and a click
says to ask for the CV as a document), and
single photos have **＋ Add to one CV** (kept by message: a photo WhatsApp
draws again stays picked, and one no longer in the page is said, 1.13.3), which
gathers them in a bar (*Import N pictures as one CV*). `photospdf.js` makes
them one PDF, a page per photo (each drawn as a JPEG on a canvas and put in
as it is; the PDF is written by hand, no library).

From 1.13.0 one click is enough: WhatsApp now opens a PDF in its own viewer
instead of downloading it, so the companion presses the viewer's download
(the first download button that shows outside the chat after the click) and
closes the viewer (its Close, or Escape). The button turns amber with a
spinner and says each step ("Getting the file from WhatsApp…", "Uploading to
HyPlug…"), then green with the link; a second click while it works does
nothing. The buttons sit under the file's bubble, on its side of the chat
(the right for files you sent), and follow the window's width (lined up once
per chat width, every size read before any is written: no lag while typing).
If WhatsApp's viewer stays open after the file is taken, an alert says to
close it.
(1.13.1 and 1.13.2 carry the code reviews' fixes to both, below: a noted PDF that failed for a moment is tried again, one too large says so, and the viewer alert shows only while it is still shown.) The same release waits longer for LinkedIn's PDF of a profile (Get PDF in
HyPlug's import box): up to some 75 seconds after Save to PDF, not 20, as a
long profile's PDF in a background tab can take that long. And it no longer
needs the download at all: it notes, in LinkedIn's own page (`notePdfs`, the
page's world), what comes after Save to PDF is clicked (what came before, a
Featured document's file say, is forgotten): the PDF the page makes (blob:,
kept a minute after the page lets it go, to be read), a link it opens or
clicks, and a LinkedIn file address (ambry) in its requests' answers (read
through Response and XMLHttpRequest), each tried until one is a PDF; the PDF is taken from there when the browser blocks
the download (Brave's Shields, or Chrome's rule on downloads no one clicked
in a background tab, said "it started no download after Save to PDF"). A
late download of it is still kept out of Downloads.

1.13.3 carries the next code review's fixes: Get PDF never takes a download
whose referrer is another LinkedIn page (a message, the feed) nor, once Save
to PDF is clicked, one whose type names another kind of file (a Word file, a
zip). A download it takes is stopped at once but leaves the Downloads list
only once its bytes prove a PDF; one that is not a PDF is given back
(downloaded again, as Chrome would have) and LinkedIn's PDF is still waited
for, and whatever is held when Get PDF ends without a PDF is given back too.
1.13.4 (the review of those fixes): a tab LinkedIn opens from the companion's
own background tab that holds no PDF fails at once (that is LinkedIn's answer);
one opened from a profile tab the recruiter looked at is closed and the wait
goes on. When no PDF came, the message says a download was left in Downloads
only when one really was given back; otherwise it says a tab LinkedIn opened
did not hold one, or a download that came was not one.
1.13.5: a document imported from WhatsApp keeps its own name. When Chrome had
not yet named the download, the first titled text in the bubble was taken,
"5 pages", which then named the candidate; now only a name ending in a file
type counts (the bubble's title or text), else "CV from <chat> on
WhatsApp.pdf". HyPlug renames such a file the same way for older companions.
Still open: Chrome does not say which tab a download came from, so a PDF the
recruiter downloads in another LinkedIn tab while Get PDF waits, with a
referrer that names no page (LinkedIn's file servers are given only
`https://www.linkedin.com/`, and so is a download from LinkedIn's home page),
cannot be told from this profile's and may be taken as its PDF. Each
recording shortcut says again what it records at
`chrome://extensions/shortcuts`; and after an update (or the self-update's
reload) the worker registers the WhatsApp Web scripts again with the new
version's files whenever web.whatsapp.com is still allowed (Off takes that
access back, so allowed means on) and they are missing or differ: Chrome may
keep an older registration through an update (1.11's lacked `photospdf.js`)
or drop it.

