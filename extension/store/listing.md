# HyPlug Companion for LinkedIn: Chrome Web Store listing

What to paste into the Chrome Web Store's developer dashboard for the
companion (see [the playbook](../../docs/playbooks/chrome-web-store.md)). The
package itself is built with the web app: `linkedin-companion-store.zip`
(web/companionStore.ts). Keep this text in step with what the companion does.

## Store listing

- **Name** (from the package): HyPlug Companion for LinkedIn
- **Summary** (132 characters at most):
  Your agency's HyPlug in your browser: reads LinkedIn, saves profile PDFs, imports CVs from WhatsApp Web, records WhatsApp calls.
- **Category**: Productivity › Workflow & Planning
- **Language**: English
- **Description**:

  > For recruiters whose agency runs HyPlug. Connect the companion to your HyPlug once (click its icon in your
  > HyPlug tab, then Connect this HyPlug); from then on, your HyPlug can:
  >
  > - check on LinkedIn whether a contact still works at their company;
  > - fill a new company in from its LinkedIn page;
  > - save a person's profile as LinkedIn's own PDF and import it as a candidate;
  > - on WhatsApp Web (once turned on in the companion's popup): Import CV and Create job under each file or
  >   picture in a chat, one click each; HyPlug reads the CV (name, number, email, a candidate already there)
  >   or opens Add job filled in from the JD, and the link shows on the button and in an alert;
  > - record a WhatsApp call into the candidate's notes with a shortcut: Ctrl+Shift+8 on the WhatsApp Web tab,
  >   Ctrl+Shift+9 for the WhatsApp app (the same key ends the call).
  >
  > Open beside the page (from its icon) keeps the companion docked in Chrome's side panel next to your tabs: it
  > shows whether your HyPlug is open and signed in, and the LinkedIn profile you have open; Add to HyPlug there
  > saves that profile as LinkedIn's own PDF and imports it into your HyPlug as a candidate, in one click.
  > Undock closes it.
  >
  > It works in your own browser with your own LinkedIn sign-in, and sends what it reads only to your agency's
  > HyPlug. It sends no messages or invitations on LinkedIn and changes nothing there. No analytics, no ads.

- **Icon**: in the package (icons/icon-128.png). Screenshots (1280 × 800): HyPlug's companion page, a company
  filled in from LinkedIn, and the import box with a LinkedIn link, taken with invented records.

## Privacy practices

- **Single purpose**: connects a recruiter's own HyPlug (an agency's recruitment system) to LinkedIn and calls in
  the recruiter's browser, so HyPlug can read the LinkedIn pages and call sound the recruiter asks it to.
- **Permission justifications**:
  - *activeTab*: a call shortcut hears only the tab it was pressed on.
  - *scripting*: reads the LinkedIn page HyPlug asks about, in a tab the companion opened; connects to the HyPlug tab.
  - *storage*: remembers which HyPlug addresses the recruiter connected.
  - *tabGroups*: keeps the tabs it opens in one "HyPlug" group, out of the recruiter's way.
  - *downloads*: stops the download of the PDF LinkedIn makes and takes it off the Downloads list (it goes to HyPlug).
  - *tabCapture*: when the recruiter presses the tab shortcut, hands HyPlug that tab's call sound.
  - *desktopCapture*: when the recruiter presses the app shortcut, opens Chrome's share window for the screen's sound.
  - *sidePanel*: shows the companion docked beside the page, in Chrome's side panel, when the recruiter clicks Open
    beside the page (the connection to HyPlug and the LinkedIn profile in the tab in front, which Add to HyPlug saves
    as LinkedIn's PDF and hands to the recruiter's HyPlug); Undock closes it.
  - *Host permissions* (linkedin.com, licdn.com): the LinkedIn pages and the PDF's file server.
  - *Optional host permissions* (any https address): the agency's own HyPlug address, different for every agency,
    asked for only when the recruiter clicks Connect this HyPlug.
- **Remote code**: No. Everything it runs is in the package.
- **Data usage**: personally identifiable information and website content (LinkedIn profiles and pages the recruiter's
  HyPlug asks about), and audio (call sound, only on a shortcut, handed to the HyPlug page). Sent only to the
  recruiter's own HyPlug server. Not sold, not used for anything unrelated, not used for credit decisions.
- **Privacy policy URL**: `https://<your HyPlug address>/companion-privacy.html` (served by every HyPlug, from
  web/public/companion-privacy.html).

## Distribution

- **Visibility**: Unlisted (only people with the link can install it; it does not appear in searches).
- **Regions**: all.
