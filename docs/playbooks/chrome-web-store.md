# Put the LinkedIn companion on the Chrome Web Store

So recruiters install the companion from the Chrome Web Store with one click,
and Chrome keeps it up to date, instead of unzipping a download and loading it
by hand. The download (Settings › LinkedIn companion) keeps working for anyone
who has it already.

## What HyPlug builds

Every HyPlug build makes the store's package, `linkedin-companion-store.zip`
(web/companionStore.ts), served by HyPlug itself at
`https://<your HyPlug address>/linkedin-companion-store.zip`. It is the
companion of that HyPlug version, named **HyPlug Companion for LinkedIn**,
with its icons (extension/store/icons) and without its own update page
(Chrome updates a store install; the store accepts no code that rewrites the
extension). A store install tells HyPlug so (companion 1.10.0 onwards), and
HyPlug's companion page then offers it no update.

Every HyPlug also serves the privacy page the store asks for, at
`https://<your HyPlug address>/companion-privacy.html`
(web/public/companion-privacy.html).

## The first time (the owner, in the developer dashboard)

The store's publishing API cannot create a new item, so the first version is
uploaded by hand.

1. Update the server (`sh deploy/update-server.sh`), then download
   `https://<your HyPlug address>/linkedin-companion-store.zip`.
2. Open the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole),
   signed in with the publisher account, and choose **New item**; upload the zip.
3. Fill in **Store listing**, **Privacy practices** and **Distribution** from
   [extension/store/listing.md](../../extension/store/listing.md): the summary,
   description, category, each permission's reason, "no remote code", the data
   use answers and the privacy page's address. Add a screenshot (1280 × 800)
   taken with invented records.
4. **Visibility: Unlisted**: only people with the link can install it.
5. **Submit for review**. Google reviews every version, unlisted ones too; the
   first review can take several days. Permissions that hear a tab or the
   screen are looked at closely: the reasons in listing.md say when they are
   used (only on the recruiter's shortcut).
6. Once published, the item's page has a link
   (`https://chromewebstore.google.com/detail/<item id>`): send it to the
   recruiters. Each one clicks **Add to Chrome**; from 1.22.0 it connects to
   hyplug.co by itself (the address in `extension/store/home.json`). On any
   other HyPlug address, the companion's icon › Connect this HyPlug in the
   HyPlug tab, as before.

A recruiter who loaded the download by hand removes that one
(chrome://extensions › Remove) after adding the store's. Until then only the
store's acts (from 1.10.1), and HyPlug's companion page says to remove the
other.

## Each later version

Upload the new `linkedin-companion-store.zip` on the item's **Package** page
and submit it for review; Chrome then updates everyone's companion by itself.
The version in the package must be higher than the store's: raise
`extension/linkedin-companion/manifest.json`'s version with every companion
change, as the download already needs.

### From GitHub, by itself (from 1.84.0)

A push to main that raises the companion's version runs the workflow
**Companion to the Chrome Web Store** (`.github/workflows/companion-store.yml`):
it builds the store package as the web app does and sends it for review with
`.github/scripts/companion-store-publish.sh` (the store's API v2, signed in as
the publisher's service account). Actions › that workflow › **Run workflow**
sends the current version by hand. It needs, once:

1. Google Cloud: a project with the **Chrome Web Store API** enabled, and in it
   a **service account** with no roles, with a **JSON key**.
2. The developer dashboard › **Settings**: that service account's email added
   (a publisher has one).
3. The repository › Settings › Secrets and variables › Actions: the secret
   `CWS_SERVICE_ACCOUNT_KEY` (the whole JSON key) and the variables
   `CWS_PUBLISHER_ID` and `CWS_ITEM_ID`. The item's id is
   `hdpdlaacbimdiahppddhdeidfnjdmdil`, the same as in `COMPANION_STORE_URL`
   (web/src/pages/Companion.tsx; a test checks the two agree).

Without any of them the workflow sends nothing; with only some it fails,
naming what is missing. It sends only from main, and only a higher version
than before (the store takes nothing else); when it cannot tell the version
before the push it sends nothing and says so. When Google refuses (a version
still in review, a version not higher, the service account not added in
the dashboard), the run fails with Google's answer: Run workflow again once
the review is done.

## Add to Chrome

Until the store approves and publishes the item, its page is not found, so
HyPlug's companion page keeps the download first and says the store is
reviewing it (`COMPANION_STORE_LIVE = false` in web/src/pages/Companion.tsx).
Once it is published, a release with `COMPANION_STORE_LIVE = true` (1.102.1,
when Google published it, unlisted) offers
**Add to Chrome** first, linking the item's store page
(`COMPANION_STORE_URL`), with the download folded under it (and opened for a
companion too old to update itself). A recruiter whose companion is loaded
by hand sees Add to Chrome as the second choice, beside its update.

## Things to know

- LinkedIn's terms limit automated use of LinkedIn. The companion reads only
  what a recruiter asks for, in their own browser and sign-in, and changes
  nothing there; still, LinkedIn may complain to Google about any extension
  that reads its pages, and the store may then take the item down. The
  download keeps working either way.
- The listing's name says "for LinkedIn": the store does not allow another
  company's name as the product's own.
