# Fonts kept in the repository

Fonts the CV templates use that no Debian or Ubuntu package has. The AI
worker's image copies them in (deploy/ai.Dockerfile), and CI installs them
(.github/actions/document-tools), so LibreOffice draws a formatted CV's PDF
in them. The other templates' fonts come as packages: fonts-liberation (Arial,
Times New Roman), fonts-crosextra-carlito (Calibri), fonts-crosextra-caladea
(Cambria). `hiringplug_ai/fonts.py` lists them all.

- `quattrocento-sans/`: Quattrocento Sans by Pablo Impallari, Igino Marini and
  Brenda Gallo, from Google Fonts (github.com/google/fonts, ofl/quattrocentosans),
  under the SIL Open Font License 1.1 (`OFL.txt`).

On a development machine (Ubuntu): `sudo apt-get install fonts-liberation
fonts-crosextra-carlito fonts-crosextra-caladea`, then
`sudo install -D -m 644 -t /usr/local/share/fonts/hyplug deploy/fonts/*/*.ttf && sudo fc-cache -f`.
