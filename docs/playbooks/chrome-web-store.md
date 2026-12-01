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
   recruiters. Each one clicks **Add to Chrome**, then connects it to HyPlug as
   before (the companion's icon › Connect this HyPlug in the HyPlug tab).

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

Later, uploads can be made from GitHub with the store's API
([v2](https://developer.chrome.com/docs/webstore/using-api)): it needs the
publisher id and the item id (repository variables), and a Google sign-in
for the API (an OAuth client and refresh token, kept as repository secrets,
never in the code).

## Things to know

- LinkedIn's terms limit automated use of LinkedIn. The companion reads only
  what a recruiter asks for, in their own browser and sign-in, and changes
  nothing there; still, LinkedIn may complain to Google about any extension
  that reads its pages, and the store may then take the item down. The
  download keeps working either way.
- The listing's name says "for LinkedIn": the store does not allow another
  company's name as the product's own.
