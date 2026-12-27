# Fonts for CV PDFs

The AI worker makes a CV's PDF with LibreOffice. A font LibreOffice does not
have is drawn in another one, with other letter widths: lines break in other
places, and text in a fixed-size text box runs past its end and is cut off. A
candidate's Garamond CV, drawn in the much wider DejaVu, lost a whole job in
its preview. So the AI worker's image (deploy/ai.Dockerfile) and CI
(.github/actions/document-tools) carry a look-alike for each font CVs and CV
templates commonly use: a free copy with the same letter widths where one
exists (Liberation for Arial, Carlito for Calibri), else the free font closest
in width. `hiringplug_ai/fonts.py` checks them in a real PDF; `font_list.py`
lists what it checks.

## What is where

- **Packages** (the apt line in deploy/ai.Dockerfile and
  .github/scripts/document-tools.packages, the same fonts): Liberation, Carlito,
  Caladea, Liberation Sans Narrow, URW's base 35 (Helvetica, Palatino, Century
  Gothic, Bookman, Century Schoolbook, Zapf Chancery look-alikes), DejaVu,
  Open Sans, Lato, Roboto Slab, Gillius (Gill Sans), FontAwesome 4.7, Noto
  Color Emoji, and for other scripts WenQuanYi Micro Hei (Chinese, Japanese,
  Korean), Lohit (Indian scripts), Amiri (Arabic, Jawi) and Loma (Thai).
- **Downloads** (`downloads.txt`, fetched by `fetch_fonts.py`): about 130
  Google Fonts families at one pinned commit (the Google Docs and Canva fonts,
  the script fonts CVs put names in, and look-alikes such as EB Garamond for
  Garamond, Gelasio for Georgia and Fira Sans for Trebuchet MS), and
  Microsoft's Selawik for Segoe UI. Google's come with git in one request (one
  by one, GitHub refuses some of 445 downloads); each file is checked against
  its SHA-256.
  Variable fonts are cut into static ones (Light to Bold, and the italics):
  LibreOffice puts a variable font into a PDF as outlines under the wrong name,
  and fontconfig cannot find a weight by name ("Raleway Light") in one. They
  are not kept in the repository: about 110 MB. Not Debian's fonts-ebgaramond:
  its bold is incomplete, so LibreOffice thickened the regular instead, 10%
  narrower than Garamond's bold.
- **Wine's fonts** (from the fonts-wine package): Tahoma (the same widths) and
  Wingdings, copied to /usr/local/share/fonts/hyplug/wine, and nothing else.
  Wine's Symbol and Webdings lack most characters (Word's bullets became empty
  boxes). Newer fonts-wine and wine-common link all of Wine's fonts into
  /usr/share/fonts: a rule hides those folders (deleting them would last only
  until the package's next upgrade), and the image installs fonts-wine only in
  a build stage.
- **In the repository**: `quattrocento-sans/`, a CV template's font, by Pablo
  Impallari, Igino Marini and Brenda Gallo, from Google Fonts
  (github.com/google/fonts, ofl/quattrocentosans), under the SIL Open Font
  License 1.1 (`OFL.txt`); and `licences/Selawik-OFL.txt`, Selawik's licence,
  which its release lacks.
- **Rules** (`60-hyplug-look-alikes.conf`, `61-hyplug-symbols.conf`, installed
  in /etc/fonts/conf.d): fontconfig maps each Word name to its look-alike
  (Garamond to EB Garamond, Segoe UI to Selawik, Consolas to Inconsolata cut
  at Consolas's width), Symbol to LibreOffice's OpenSymbol first (or Word's
  bullets come out blank), Font Awesome 5 and 6 to 4.7, and any other font to
  Liberation Sans, Serif or Mono (as the Word file says it is a sans-serif,
  serif or fixed-width font), not the wider DejaVu or Noto. A variable font
  loses to a static copy of the same family (on a desktop with fonts-ubuntu).
  Each rule says its look-alike and where it comes from.

`fonts.py` checks each font's regular line and, unless `NO_BOLD` in
`font_list.py` names it (its look-alike has no bold), its bold line: drawn in
the look-alike, the bold in a bold of its own (not the regular thickened),
nothing as outlines (a variable font), no character blank.

Every font here is free: SIL Open Font License, Apache, the Bitstream Vera
licence (DejaVu), GPL or AGPL with the font exception (Liberation Sans Narrow,
Gillius, Loma, WenQuanYi; URW's base 35), LGPL (Wine's), or the Ubuntu Font
Licence. Each downloaded family's folder has its licence; Wine's folder has
its copyright file.

Not covered, for want of a free match: Wingdings' office signs (its phone,
envelope and computer: Wine's Wingdings has only its bullets, arrows and
clocks), Wingdings 2 and 3, Webdings, Optima, Segoe Print and Script, Lucida
Handwriting, Canva Sans, and icons only in Font Awesome 5 or 6. Wingdings'
characters that Wine's font lacks are drawn as FontAwesome's icons at the
same codes: its phone as a loudspeaker, its envelope as a barcode. Aptos,
Franklin Gothic, Gotham, Tw Cen MT, Corbel, Candara and Constantia have no
free font of the same widths: their look-alikes are the closest found, a
little wider or narrower.

## Adding a font

Find the closest free font in width, add it to the packages (both lists) or to
`downloads.txt` (its folder, licence and files with their SHA-256), add a rule
if the names differ, and a line to `ai/src/hiringplug_ai/font_list.py` with
the name its PDF shows (and to `NO_BOLD` if the look-alike has no bold). Not a
font with characters at U+F020 to U+F0FF (Cardo
has them): Word's Wingdings characters that Wine's font lacks would be drawn
in it. `python3 -m unittest discover -s .github/scripts/tests
-p test_fonts.py` checks that every font a rule names is installed both ways.

## On a development machine (Ubuntu)

```sh
sudo apt-get install git fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
  fonts-liberation-sans-narrow fonts-urw-base35 fonts-dejavu-core fonts-open-sans \
  fonts-lato fonts-roboto-slab fonts-adf-gillius fonts-font-awesome fonts-noto-color-emoji \
  fonts-wqy-microhei fonts-hosny-amiri fonts-tlwg-loma-ttf fonts-lohit-taml fonts-lohit-deva \
  fonts-lohit-mlym fonts-lohit-telu fonts-lohit-knda fonts-lohit-beng-bengali fonts-lohit-gujr \
  fonts-lohit-guru fonts-lohit-orya fonts-wine
sudo install -D -m 644 -t /usr/local/share/fonts/hyplug deploy/fonts/*/*.ttf
sudo install -D -m 644 -t /usr/local/share/fonts/hyplug/wine \
  /usr/share/wine/fonts/tahoma.ttf /usr/share/wine/fonts/tahomabd.ttf /usr/share/wine/fonts/wingding.ttf
python3 -m venv /tmp/fonttools && /tmp/fonttools/bin/pip install fonttools==4.69.1
# About ten minutes on half the processors; FONTS_JOBS=$(nproc) for all of them.
sudo /tmp/fonttools/bin/python deploy/fonts/fetch_fonts.py /usr/local/share/fonts/hyplug
sudo install -m 644 -t /etc/fonts/conf.d deploy/fonts/*.conf
sudo fc-cache -f
cd ai && uv run python -m hiringplug_ai.fonts   # each font and what it is drawn in
```

The rules also change this machine's fallback fonts (serif and monospace to
Liberation). A preference set earlier in /etc/fonts/conf.d (such as one for
Inter) keeps its place for sans-serif.
