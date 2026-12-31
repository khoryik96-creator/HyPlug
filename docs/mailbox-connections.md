# Connecting email

Settings > Email connection belongs to the signed-in user in the current agency.
Microsoft, Google and authenticated SMTP are supported independently of the
user's login domain or the recipients' domains. One active mailbox is selected
per user per agency. Microsoft also supports the opt-in Outlook Mail workspace described below.

Existing server SMTP remains the fallback for users without a connection and for
system-generated mail (password resets, calendar notices and invoices). Configure
`HP_SMTP_*` with a real sending service for production system mail. Docker's
`mailpit:1025` is a local catcher; it does not deliver to outside inboxes. The
composer warns about this and new sent records say "Captured in test inbox".
"Accepted by mail server" means provider acceptance, not proof of inbox arrival.
Historical records without a recorded transport cannot establish live delivery.

## Deployment setup

Set the same stable `HP_MAIL_KEYS_SECRET` on the API and Go worker. Generate at
least 32 random characters and keep it in deployment secret storage. Never put
real secrets in a commit or support message. Development/test has a development
fallback; production leaves connections disabled when this variable is empty.
Changing this key makes existing connections unreadable: reconnect those
mailboxes. Restart/recreate both API and Go worker after changing environment
variables. Set `HP_PUBLIC_URL` to the browser-visible application origin.

**The Microsoft and Google app details can be entered in Settings > Email
connection** (owners and admins: `emails.apps:manage`) instead of the
`HP_MAIL_MICROSOFT_*` and `HP_MAIL_GOOGLE_*` settings below: the client ID,
and the client secret, which is stored sealed with `HP_MAIL_KEYS_SECRET` and
never shown again (only its last four characters). Each agency's own app is
used to connect and refresh its people's mailboxes; without one the server's
settings are used. The page also shows the redirect URI to register. Changing
or removing an app means mailboxes connected through the old one connect again.
`HP_MAIL_KEYS_SECRET` itself stays a server setting: it is the key that locks
these secrets, so it cannot be kept in the database beside them.

The OAuth redirect registered with each provider must exactly equal:

```
<HP_PUBLIC_URL>/v1/mailbox/callback
```

For the default local Docker setup that is
`http://localhost:3000/v1/mailbox/callback`. Production uses HTTPS. Redirects
return to `/#/email-connection` with only a success/failure indicator; tokens,
provider errors and authorization codes never enter the frontend. Callback
responses are not cached or used as referrers, and the bundled nginx proxy does
not access-log the callback query (nor that of any other callback: a test checks
every `/callback` address in the contract).

### Microsoft

Register a web application in Microsoft Entra. For a shared SaaS deployment,
choose organizational directories plus personal Microsoft accounts if both
Microsoft 365 and Outlook.com should be supported. Register the redirect above,
create a client credential, and configure:

```
HP_MAIL_MICROSOFT_CLIENT_ID=<application-client-id>
HP_MAIL_MICROSOFT_CLIENT_SECRET=<client-secret>
```

Delegated Graph permissions: `User.Read`, `Mail.Send`, `Mail.ReadWrite`, plus
`openid` and `offline_access`. Mail.ReadWrite is used to create and clean up
outgoing drafts for large CV attachments. Ordinary small messages use MIME
sendMail; larger messages use a draft and chunked attachment upload so the ATS's
20 MB attachment allowance is retained. Tenant consent policy may require an
administrator to approve the application. Configure the application for the
intended account audience; a single-tenant registration limits who can sign in.

### Google

Register a Google OAuth web client with the redirect above, configure its
consent screen, and enable the Gmail API. Configure:

```
HP_MAIL_GOOGLE_CLIENT_ID=<oauth-client-id>
HP_MAIL_GOOGLE_CLIENT_SECRET=<client-secret>
```

Scopes: `openid`, `email`, `https://www.googleapis.com/auth/gmail.send`.
The account email must be provider-verified. Refresh access uses the provider's
offline consent. A Google application in testing is restricted to its configured
test users and may receive short-lived grants. Serving other agencies requires
the appropriate published/verified consent configuration, subject to Google's
policies and Workspace administrator controls.

Neither provider button is enabled until its application credentials and secure
storage are configured. Real provider sign-in and external receipt still need
to be checked using the deployed registrations; local provider stand-ins verify
the protocol and delivery paths but do not prove production provider consent.

### Other providers / SMTP

Choose Other provider (SMTP) and enter the sender address, server, port, username
and password/app password supplied by the provider. Use STARTTLS (usually 587)
or implicit TLS (usually 465). Use Microsoft/Google sign-in for those providers
rather than assuming ordinary password authentication will be accepted.
Passwords are write-only. Leaving one blank retains it only if the server,
port, security, username and sender address are unchanged. Some IP-authorized
relays accept an empty username/password. Saving SMTP stores the configuration;
the first send establishes actual server acceptance or records a useful failure.

User-supplied SMTP servers cannot connect to private/local networks in production;
checks apply to the actual resolved socket address. Plaintext SMTP is allowed
only when the existing development-only private-network option is enabled.
TLS certificate verification remains enabled. Remote error text is not logged
or stored, because an SMTP response could echo credentials or message content.

## Ownership and delivery semantics

API keys cannot manage personal mailbox connections. The emails module owns both mailbox and OAuth-state tables. Every record is
scoped by tenant and user, with row-level security and user foreign keys. Stored
passwords and tokens use AES-GCM with tenant/user/provider-bound authenticated
data. API responses expose only connection metadata; audit entries contain the
provider and action, never passwords, tokens or message contents.

Authorization uses an expiring signed state, PKCE S256 and a one-use database
claim. The provider's redirect (`/v1/mailbox/callback`) connects nothing: it
parks the sign-in code, sealed, on the state and sends the browser back to
Settings > Email connection with a one-time ticket. The person who started the
connection finishes it there, signed in (`POST /v1/mailbox/complete`); the
state is theirs alone (row-level security), so a sign-in link passed to someone
else cannot connect that person's mailbox to another account. A later disconnect, new authorization or SMTP replacement invalidates an
in-flight callback before it can save credentials. An advisory lock serializes
connection changes for one tenant/user, including initial concurrent creates.

Emails about someone's account (password resets, reconnect links,
"Microsoft sign-in connected", the morning email) never use a connected
mailbox: they are sent by nobody (`sent_by` `system`) from the server's mail,
so no copy of a link lands in the Sent Items of whoever caused the email
(where delegates, shared-mailbox members and mail apps can read it), and they
show in no one's sent mail (`emails.Module.QueueNotice` refuses one with a
sender). Invitations are the one exception (`NotifyAccountFor`), as they go
best from the inviter's own address:

- an **Outlook** mailbox sends them with Graph's JSON `sendMail` and
  `saveToSentItems: false` (never MIME, and never the draft flow, which both
  keep a copy), so they go from it whenever it is connected, an owner's or
  admin's invitation too;
- **Google** and **SMTP** mailboxes always keep a sent copy, so they send an
  invitation only while the server's mail is not live (not set up, or a test
  inbox), and never an owner's or admin's: that one goes from the server's mail
  if it is live, else nobody's (delivery `none`, the link shown to pass on);
- if the mailbox then cannot send it (signed out, refused), it goes from the
  server's mail when that is live.

The inviter is shown the link only when it is not emailed (`test_inbox` or
`none`). How it went is kept with the link (`user_link.delivered_via`): one
that went from a mailbox is accepted with Microsoft only by an account whose
verified address is the one invited (see access-control.md).

Each queued message records its selected mailbox identity and test/live mode.
Disconnecting/replacing the mailbox fails pending mail for that identity; it
never silently switches sender or falls back to a local catcher. A message
already being transmitted may finish. Server fallback messages are not moved
between test and live modes after queuing. Review and send again when a route
has changed; failed/old emails are not automatically resent.

Refresh tokens can rotate before a later send fails. A refresh therefore commits
in a separate, short transaction and temporary connection, under a per-mailbox
row lock, before delivery. It survives a send rollback and avoids waiting for a
spare worker-pool connection while every worker has an open job transaction.
Most sends use the existing valid access token and open no extra connection.
Provider acceptance and the email/job state retain the queue's existing
at-least-once semantics; a timeout or commit failure can cause a duplicate retry.

Google and small Microsoft messages send MIME with a provider-only Bcc header;
the provider derives the hidden recipients and removes that header on delivery.
The SMTP transport uses its envelope instead. HTML/plain text, inline banners
and attachments are preserved. Microsoft's preauthorized attachment upload URL
is checked against its upload hosts and receives no OAuth bearer token. Local
HTTP provider overrides exist only for in-process tests, never as user input.

Calendar uses the same Microsoft app registration with a separate consent flow
and `/v1/calendar/callback` Web redirect. See [calendar.md](calendar.md) before
adding `Calendars.ReadWrite`; existing mailbox tokens/scopes remain separate.

**Sign in with Microsoft** (1.46.0) uses the same Microsoft app too (the
agency's, or else the server's) and needs one more Web redirect URI on it:

```
<HP_PUBLIC_URL>/v1/auth/microsoft/callback
```

(locally `http://localhost:3000/v1/auth/microsoft/callback`). It asks only
`openid profile email`, and it needs no new setting. In Microsoft Entra ›
**Token configuration**, add the optional claims **`xms_edov`** and **`acct`**
to the ID token (and, if you like, `upn`). **`acct` is needed for a first
sign-in to find its team member by address**: it marks guests, who are
refused, and without it a guest (whose sign-in name is its home address)
cannot be told from a member, so no account is linked by its address and
Roles and access warns (when the sign-in went through the company's own app:
the claim is that app's setting); people then connect from Your account or with an
invitation or reconnect link. With `xms_edov` an account's email counts too
when Microsoft has verified its domain (otherwise only the sign-in name, the
UPN, does). A `#EXT#` UPN is refused too. An owner turns it on in
Settings › Roles and access with the organisation's *Directory (tenant) ID*,
shown on the app's overview page in Microsoft Entra (only that organisation's
accounts are accepted; personal accounts never are), and the same box shows
the redirect URI to copy. The server's app should allow accounts in any
organizational directory (multi-tenant): sign-ins that name no company go
through it, and the account's organisation then finds the company. An agency's
own single-tenant app is used whenever the sign-in names its company (its
careers page address, or an invitation), or is the only company on the server
that signs in with Microsoft. While Microsoft sign-in is on, only owners can
change or remove the company's Microsoft app here (and turning sign-in on
waits for a change of the app under way). The nginx proxy keeps this callback
out of its access log too. Single sign-on trusts the organisation's
administrators: whoever can reset an Entra account's password, or read a
mailbox (Exchange administrators), can sign in to HyPlug as the person
it is linked to, or use the links emailed to them (see
[access-control.md](access-control.md#who-is-calling)). See
[access-control.md](access-control.md#who-is-calling) for how it is checked.

## Outlook Mail

Open the Outlook icon beside Calendar after connecting Microsoft. Choose **Enable sync**
to index your personal Outlook mailbox in this agency. Outbound email keeps working
through the same connection. Outlook Mail uses the existing delegated Microsoft
permissions. Shared or delegated mailboxes require a separate workflow.
Hover over an action icon or focus it with Tab to see its label.

HyPlug discovers visible folders and reads message delta pages in the Go
worker. Initial indexing covers up to 90 days of mail, subject to Microsoft's
5,000-result limit for filtered delta queries per folder. Drafts are indexed
without the date filter. Large mailboxes fill in over several background runs.
Open a message to read it in its own formatting (fonts, colours, tables, and
its pictures: signature logos and banners, whether sent with it or linked from
the web) and to see its attachments and download files up to 20 MiB. The
message is made safe before it is shown (nothing in it can run) and is shown in
a frame of its own. Pictures from the web load as in Outlook, over https and
without telling their site which page asked; in **Junk Email** they wait for
**Show pictures**, so a sender of junk cannot tell the message was opened. Open the message in Outlook for linked items, larger files,
additional attachments or full history. Message details and files are fetched
when requested. HyPlug indexes subject, the sender's name, participants,
dates, flag and folder/read state locally and does not store bodies or
attachment contents in the inbox index.

**Meeting invitations (1.247.0).** A message Microsoft types as a meeting
invitation (`eventMessageRequest`) or a cancellation is read a second time with
`$expand=microsoft.graph.eventMessage/event`, and the reading pane shows the
meeting above it: title, time (in the reader's zone), place, organiser, and the
answer so far. Answers to an invitation show as plain messages. **Accept**,
**Tentative** and **Decline** (with an optional note) post to
`/v1/outlook/messages/{id}/invitation`: the server reads the meeting again
from the message (so only that message's meeting can be answered) and answers
it with Graph `POST /me/events/{id}/accept|tentativelyAccept|decline`
(`sendResponse` true when the organiser asked for answers; a town hall that
asked for none only changes the calendar, as Microsoft refuses an answer
sent to it). A meeting whose read failed is marked `meetingUnread`, and the
message is read again next time. After a decline, which takes the meeting out
of the calendar, the card offers no Change response. The mailbox's connection may only read and send mail,
so the answer goes through the user's Outlook calendar connection
(Calendars.ReadWrite, the `calendars` module), which must be the same
Microsoft account; the calendar then refreshes. The audit keeps the answer
alone (no note, subject or names). Invitations are never kept in the browser's
copy of mail, as their answer changes.

**Search (1.208.0; the best answers first, 1.307.3).** A search is asked of
Microsoft itself (Graph `$search` on `/me/messages`, or on the chosen folder's
messages): it finds words in the text, the subject, the names and addresses of
who sent it and who it went to, and attachments' names, as Outlook does.
Microsoft lists what it finds by date alone, so an email with those very words
in its subject would stand below every newer one that merely has them
somewhere. HyPlug therefore asks up to four ways side by side
(`emails/mail_search.go`): the words in the subject, among the names and
addresses, together as a phrase, and anywhere; and lists **Best matches** (in
the subject, a name or an address: the words together and in order first),
then **In the text** (together), then **Other mentions**, the newest first in
each (`match`: best, text, apart). A way Microsoft refuses changes nothing
else; without the last one the list says "Outlook did not answer in full: some
emails may be missing." Where Outlook has over a page (50) of best answers they
are listed by date alone, so the list's own pages neither repeat nor miss an
email. What is typed is read as words: capitals, signs and a leading RE: or FW:
are left out (to Microsoft a plus, a minus and AND, OR, NOT are orders), words
in double quotes belong together, and Outlook's own search words
(`from:nadia`, `subject:offer`) go to it as typed, listed as it lists them.

HyPlug's copy is searched too: every word typed, or part of one, in the
subject, the sender's name or an address. The page asks for that alone as well
(`quick=true`), and shows it while Outlook searches (0.2 seconds with 40,000
emails in the copy). A search typed over another takes its turn at once: the
page lets the old one go, and nothing more is asked of Outlook for it.

A hit HyPlug did not have yet (older than the 90 days it syncs) is added to its
copy with the same details a sync keeps, never its text, so it opens like any
other. Marked as
a search's (`search_hit_at`, 00314), it shows in searches, its thread and a
profile's mail, never in its folder's list or unread count (the sync does not
follow mail that old, so it could go stale there), and is let go a week after
a search last found it. Mail the sync keeps is left to the sync, so a search
never waits on (or holds) the rows a sync is saving. When Microsoft does not answer (or asked HyPlug to wait),
only HyPlug's copy is searched and the list says "Searched HyPlug's copy only:
Outlook did not answer." The words searched are never logged nor audited
(only counts, the way asked, status and reason). A search on screen is asked
again once a minute, not every 10 seconds, and after a found email is opened,
flagged or moved only when that failed.

**New mail and Refresh (1.211.1).** The sync runs about every 20 seconds:
each run checks the Inbox, asks Microsoft for the mailbox's mail of the last
ten minutes across every folder (a folder holding mail HyPlug does not have
yet is checked in that run), and checks a few other folders in turn (each
every two minutes). **Refresh** (and the Outlook icon or the mail dock
opening) asks for a check now: every folder becomes due, the folder on screen
right after the Inbox (`POST /v1/outlook/mail?folder=`; marked
`email_outlook_folder.asked_at`, 00315, until it is checked). A refresh is never
dropped: asked while an earlier one is still to be checked, it joins it;
otherwise it is checked at once, or 5 seconds after the sync's last run
(`ran_at`) or the refresh before it, so clicking again and again asks
Microsoft at most once every 5 seconds (20 after a run that failed). While Microsoft asked HyPlug
to wait (`email_outlook_sync.retry_at`, 00315), a click asks nothing: the
mailbox keeps saying when HyPlug carries on (should no run be queued for
the check a click joins, after a restore, one is). A folder Microsoft would not hand
over keeps its ten-minute wait. A run that checked Outlook answers the refresh
even with no folder due; whether it came after the refresh is told by the
database's clock alone. The list shows it checking (asked after the last
check, polled every 2 seconds) until the check lands.

**Microsoft's limits.** Microsoft lets one app have at most four requests in
flight at once for a mailbox (more are refused with 429
`ApplicationThrottled`), and says how long to wait when it is busy
(`Retry-After`). Every request HyPlug makes for a mailbox, its mail and its
Outlook calendar alike, takes one of the mailbox's turns first
(`platform/graphlimit`): two in the API and two in the worker (separate
processes), so together never more than Microsoft's four; a request waits
for its turn rather than fail. A wait Microsoft asks for (a 429, or a 503
with `Retry-After`) holds the whole mailbox in that process: a request waits
out a short one (up to 5 seconds) and is refused at once, without asking
Microsoft, for a longer one (at most 10 minutes). A request Microsoft asked to
slow down did nothing, so it is asked once more after a short wait; one it
was busy with (503) is asked again only when doing it twice does the same
(reading, marking read, flagging, moving). Still refused, a change says
*Outlook is busy right now and did not make the change. Try again in a
minute.*; *Outlook did not confirm the change* stays for a change whose
outcome is not known (no answer, or a reply or send Outlook was busy with),
and for one Outlook made but then refused to show back (a draft's file or
pictures); a change Outlook was busy with and then refused stays *busy*.
The sync's next run is never sooner than Microsoft asked, and the mailbox
says *Outlook asked HyPlug to slow down; HyPlug will carry on in N minutes.*
(or *Outlook is busy right now; …* for a 503). Turns and waits are kept in
memory: running more than one API or worker process would need a smaller
share each (`graphlimit.Share`).

The page is laid out like Outlook: folders with their unread counts (Deleted
Items and Junk Email included, sub-folders under their parent), then the
message list (sender, subject and attachment mark; beside each date, its
**Flag** and **Move to**), then the reading pane. The command bar above them
holds **New mail**, then **Delete** (to Deleted Items), **Archive** and **Mark
as read/unread** as icons named in tooltips; **Reply**, **Reply all** and
**Forward** sit as icons beside the sender. The pane's small boxes (an
imported CV's, **Move to**, **More actions**, the reactions) show whole however
narrow the pane is: the pane and its list cut off what runs out of them, so
`usePaneBox.ts` places each against the window, inside the pane, above its
button near the lower edge (1.261.9). A press elsewhere or Escape closes one.

New messages, replies and forwards are written with HyPlug's email tools:
**templates** (use one: it goes above the quoted message, and fills the subject
of a new message; save what you wrote as a new template, or save changes to the
one you used, without the quoted message or your signature), a **candidate for
fields** (the profile's candidate when opened from one) whose details fill
fields such as [Expected salary] (salary fields only for roles that may see
salaries; fields still in brackets are named before you send), **banners**
(attached to the Outlook draft as pictures in the email, so recipients see
them), the candidate's **CV** to attach, and your **signature**, set in
Settings > Your account and added once to each new message, reply and forward
above the quoted message (delete it from any one email; **Insert signature**
puts it back). **Send later** schedules the message as before. Opening a message marks it read, as Outlook
does.

For a CV attachment within the upload limit (`HP_MAX_UPLOAD_BYTES`; larger ones
can still be downloaded), choose **Import CV**: the file is imported as a
candidate where it is, with the source Direct (Other, or the first source, if
the company has no Direct). The button shows how it goes: orange while
importing, a green outline and **Uploaded** when done, red and **Failed** when
it failed. Click it for the candidate it became (new, added to the candidate
with the same email, or already in HyPlug), or for the reason and **Try
again**. The message in the list is outlined the same way, and the icon beside
Settings counts the CVs imported and failed since you last opened it (the
browser tab shows them too: a count in its title, and an icon of how they
are going). Which message each import came from
is kept in this browser, per person (its ids, the file's name and the outcome,
the latest 100); the candidate comes from the import, which **Import profiles**
also lists. An import cut off before its file was sent (the tab closed) shows
as failed, to try again. The server's checks apply: the same file already in
HyPlug is not imported again, and a CV with a candidate's email joins that
candidate; unlike **Import profiles**, no question is asked about files that
share a name with one already there. The Outlook message stays private.

Read/unread, move and archive update the original Outlook message. Outlook changes
arrive through polling, which also works on a laptop without a public webhook
address. **Reply** and **Reply all** open a rich Outlook draft with the
original conversation and Outlook-chosen recipients. Add your response, then
save, send, or schedule it. While the Drafts folder first syncs, you can still
send a quick reply from the reading pane.
Choose **Forward**, enter the recipients and an optional note, then select
**Review forward**. Outlook copies the original message and attachments into a
draft. Review, add or remove files before you send or schedule the draft.

On a candidate or contact's **Email** tab, open **My Outlook conversations**.
**Find in Outlook** starts an exact address search. Open a message and confirm the
profile link. Linking a conversation does not share it with other recruiters or
admins. It remains visible only to you and only through profiles you can access.
**Turn off sync** or disconnecting/replacing the mailbox removes its local index
and links. Your original mail and drafts remain in Outlook.

### Inbox rules

Open **Inbox rules** from Outlook Mail. The first time, choose **Allow inbox
rules** and sign in to the same connected Outlook mailbox. In Entra, the app
registration needs Microsoft Graph delegated **MailboxSettings.ReadWrite**.
Have an administrator grant consent if your organisation requires it. The
existing email and calendar permissions still use their own consent.

Name the rule, pick a synced folder by its full folder path, and enter a sender email address, text
to find in the subject, or both. When you enter both, both must match. Outlook
adds the rule after your existing rules and applies it to incoming messages.
It can do this while HyPlug is closed. Turn rules on or off, or delete
them, in HyPlug. Read-only rules and advanced editing are handled in Outlook.

### Drafts and scheduled email

Use **New message** to start an Outlook draft, or open one from **Drafts**.
Save edits to the same draft, discard it to Deleted Items, send it now, or
choose **Send later**. The editor supports bold, italic, underline, lists,
links, alignment, indentation, fonts, sizes and text colour. Opening a draft
keeps its original formatting until you edit the message. Pasting keeps tables
(a salary table copied from an earlier email), paragraphs, bold, italic,
underline, lists and links, with a table's lines and shading; pictures, hidden
text (and all that a hidden part holds, 1.208.2), fonts and other styles are left out (1.208.1). Use **Attach file** (in the
message's toolbar, left of Insert field) to add a file up to 10 MB. Use the trash icon beside a file to remove it from the draft.
Adding a file to a new message first saves it to Outlook Drafts. If you change
attachments on a scheduled message, review the files and update the schedule.
Use Outlook to edit inline images or a message that is too long to edit in
HyPlug.

**Write with HyPlug** opens the ATS email composer within Outlook Mail.
Use it for templates, signatures, banners, candidate details, CV selection,
previews, and AI writing help when enabled. When opened from a candidate or
contact's Outlook conversations, the composer uses that profile's context.
These emails follow HyPlug's usual delivery and ATS history rules.
**Send later** is available from native Outlook drafts.

The **Scheduled** list shows the send time in your time zone. Open the draft
to change its content or time, or choose **Cancel send** to leave it in
Outlook Drafts. **Update schedule** applies the edits and the new send time
together. A pending send stays tied to the same mailbox and draft even if the
mail index is rebuilt. If Outlook changes the draft, reopen it and review it
before updating the same schedule. Turning off Outlook sync
or disconnecting or replacing the mailbox cancels its pending sends.
Allowing inbox rules for the same connected mailbox keeps its scheduled sends.
Reauthorizing the same Outlook mailbox also keeps drafts, schedules and the
mail index. Use **Next** or **Previous** to see more sends in the Scheduled list.

The HyPlug Go worker must be running to send at the chosen time.
If the worker comes back within 24 hours of the send time, it sends the
reviewed draft after rechecking access and consent for the To, Cc, and Bcc
addresses, including unlinked recipients. Later sends need review.
HyPlug submits the Outlook draft once and checks the same immutable ID
for its sent copy. If Outlook's response is lost, HyPlug checks the
receipt without resubmitting. **Check Outlook** means the outcome could not
be confirmed. **Check Outlook again** checks the original message. If Outlook
still has the draft, you can review it and verify Sent Items before scheduling
it again. Rechecking never sends email.

### Reactions (1.182.0)

The reading pane shows reactions under the header, as Outlook does: like,
heart, celebrate, laugh, surprised, sad. Reading a message also asks Outlook
for its Message-ID (`internetMessageId`), returned as `messageKey` (without
the angle brackets, in lower case): every copy of an email has the same one,
so `email_reaction` (00289) keeps reactions by it, and whoever at the company
got the same email sees who reacted and how. Reading a message keeps its
Message-ID on that mailbox's copy (`email_outlook_message.message_key`,
00290): only someone with a copy sees or adds reactions (1.182.1), never one
who only knows the Message-ID; the caller is listed first in each reaction (`GET /v1/email-reactions?key=`;
`PUT` with `on` adds or takes back the caller's own, with their name as it is
then; `emails:send`). Microsoft does not give Outlook's own reactions to other
apps, so only those made in HyPlug show. Keeping the Message-ID never stops a
message opening nor waits long for a sync holding its row (at most 2 s,
1.182.2): when it cannot be kept, `messageKey` is null that time and no
reactions show. A message body kept in the browser before 1.182.2 (with no
`messageKey`, or one the server may not have kept) is read again once.

## Outlook connected at sign-in

A company that signs in with Microsoft (Settings › Roles and access ›
Microsoft sign-in) can tick **Also connect Outlook mail and calendar when
people sign in with Microsoft**. The sign-in then asks Microsoft, in the same
single approval, for `offline_access User.Read Mail.Send Mail.ReadWrite
Calendars.ReadWrite` besides who the person is. When the sign-in is for someone
known as it starts (an invitation, a reconnect link, Your account › Connect
Microsoft sign-in), it asks only for what they may use: the mail scopes if
they may send email (`emails:send`), the calendar's if they may use it
(`calendars:use`), neither otherwise. Once they are signed in:

- their Outlook mailbox is connected (as Settings › Email connection would), or,
  if the same Outlook mailbox was connected already, its tokens are renewed;
- their Outlook calendar is connected the same way (one waiting to be
  reconnected syncs again);
- a mailbox or calendar they connected to **another** account (or SMTP, or
  Google) is left as it is;
- anything that cannot be connected (Microsoft gave no mail or calendar
  permission, another app) is skipped and logged, and the person connects it in
  Settings as before. The sign-in itself never fails because of it;
- a mailbox is connected only for someone who may send email, a calendar only
  for someone who may use it, and nothing at all if an owner turned the setting
  off while they were signing in.

In Microsoft Entra, on the app HyPlug uses (App registrations › your app):

1. **API permissions** › Add a permission › Microsoft Graph › Delegated:
   `offline_access`, `User.Read`, `Mail.Send`, `Mail.ReadWrite`,
   `Calendars.ReadWrite` (most are there already if mail or calendar was
   connected before).
2. If your organisation lets only administrators approve apps, **Grant admin
   consent for <your organisation>** on the same page, once: otherwise each
   person is asked to approve at their first sign-in.

The same app is used for signing in, mail and calendar, so its tokens refresh
for all three. Turning the setting off changes nothing already connected; it
only stops asking at later sign-ins.
