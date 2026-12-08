"""The look-alike fonts for candidates' Word CVs (deploy/fonts/README.md): the
AI worker's image and CI install the same ones, every font a rule names is
installed, and every download is pinned and checked."""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FONTS = ROOT / "deploy" / "fonts"
sys.path.insert(0, str(FONTS))
import fetch_fonts  # noqa: E402

DOCKERFILE = (ROOT / "deploy" / "ai.Dockerfile").read_text(encoding="utf-8")
ACTION = (ROOT / ".github" / "actions" / "document-tools" / "action.yml").read_text(encoding="utf-8")
CI_PACKAGES = (ROOT / ".github" / "scripts" / "document-tools.packages").read_text(encoding="utf-8").split()
ITEMS = fetch_fonts.read_list((FONTS / "downloads.txt").read_text(encoding="utf-8"))
RULES = sorted(FONTS.glob("*.conf"))

# The families packages bring, by the package both the image and CI install.
PACKAGE_FAMILIES = {
    "Liberation Sans": "fonts-liberation",
    "Liberation Serif": "fonts-liberation",
    "Liberation Mono": "fonts-liberation",
    "Liberation Sans Narrow": "fonts-liberation-sans-narrow",
    "Carlito": "fonts-crosextra-carlito",
    "Caladea": "fonts-crosextra-caladea",
    "Nimbus Sans": "fonts-urw-base35",
    "P052": "fonts-urw-base35",
    "URW Gothic": "fonts-urw-base35",
    "Z003": "fonts-urw-base35",
    "EB Garamond 12": "fonts-ebgaramond",
    "DejaVu Sans": "fonts-dejavu-core",
    "Open Sans": "fonts-open-sans",
    "Roboto Slab": "fonts-roboto-slab",
    "Gillius ADF": "fonts-adf-gillius",
    "FontAwesome": "fonts-font-awesome",
    "Noto Color Emoji": "fonts-noto-color-emoji",
    "OpenSymbol": "libreoffice-writer-nogui",  # LibreOffice's own (fonts-opensymbol)
}
# The weights in Selawik's zip, by family name.
SELAWIK = {"Selawik", "Selawik Light", "Selawik Semilight", "Selawik Semibold"}


def image_packages() -> set[str]:
    """What the image's last stage installs with apt."""
    final = DOCKERFILE[DOCKERFILE.rindex("\nFROM "):]
    install = re.search(r"apt-get install -y --no-install-recommends ((?:[^\\\n]+\\\n)+[^\n]*)", final)
    assert install is not None
    return set(re.findall(r"[a-z0-9][a-z0-9.+-]+", install.group(1).split("&&")[0]))


def downloaded_families() -> set[str]:
    families = set()
    for item in ITEMS:
        families.add(item.family)
        for spec in item.args if item.kind == "cut" else ():
            weight, _ = fetch_fonts.style_names(spec.partition(":")[2])
            families.add(item.family if weight in ("Regular", "Bold") else f"{item.family} {weight}")
    return families | SELAWIK


class Packages(unittest.TestCase):
    def test_the_image_and_ci_install_the_same_font_packages(self):
        image = {p for p in image_packages() if p.startswith("fonts-")}
        ci = {p for p in CI_PACKAGES if p.startswith("fonts-")}
        self.assertGreaterEqual(len(image), 25)
        # fonts-wine: the image takes three of its fonts in a stage of their own.
        self.assertEqual(image, ci - {"fonts-wine"})
        self.assertIn("apt-get install -y --no-install-recommends fonts-wine", DOCKERFILE)

    def test_only_wines_tahoma_and_wingdings_are_installed(self):
        # Wine's Symbol and Webdings lack most characters: Word's bullets came out as empty boxes.
        for text in (DOCKERFILE, ACTION):
            for name in ("tahoma.ttf", "tahomabd.ttf", "wingding.ttf"):
                self.assertIn(f"/usr/share/wine/fonts/{name}", text)
            self.assertNotIn("symbol.ttf", text)
            self.assertNotIn("webdings.ttf", text)
            self.assertNotRegex(text, r"/usr/share/wine/fonts/\*|/usr/share/wine/fonts/? ")
        # Wine 10's fonts-wine links all of Wine's fonts into /usr/share/fonts:
        # CI installs it and drops the links (the image never installs it).
        self.assertIn("sudo rm -rf /usr/share/fonts/truetype/wine\n", ACTION)

    def test_both_install_every_rule_and_the_downloads_with_the_same_fonttools(self):
        self.assertEqual([p.name for p in RULES], ["60-hyplug-look-alikes.conf", "61-hyplug-symbols.conf"])
        copied = re.search(r"\nCOPY ((?:deploy/fonts/[\w.-]+\.conf )+)/etc/fonts/conf\.d/\n", DOCKERFILE)
        self.assertIsNotNone(copied, "the image copies the rules into /etc/fonts/conf.d")
        self.assertEqual(copied.group(1).split(), [f"deploy/fonts/{p.name}" for p in RULES])
        self.assertIn('/deploy/fonts/*.conf', ACTION)
        self.assertIn("COPY --from=fonts /out/ /usr/local/share/fonts/hyplug/\n", DOCKERFILE)
        self.assertIn("fetch_fonts.py", ACTION)
        versions = {re.search(r"fonttools==([\d.]+)", text).group(1) for text in (DOCKERFILE, ACTION)}
        self.assertEqual(len(versions), 1, "the same fontTools cuts the fonts in both")


class Rules(unittest.TestCase):
    def test_every_font_a_rule_names_is_installed(self):
        installed = set(PACKAGE_FAMILIES) | downloaded_families()
        for rule in RULES:
            text = rule.read_text(encoding="utf-8")
            named = re.findall(r"<(?:accept|prefer)>(.*?)</(?:accept|prefer)>", text)
            named += re.findall(r'<edit [^>]*><string>(.*?)</string>', text)
            for family in {f for group in named for f in re.findall(r"<family>(.*?)</family>", group) or [group]}:
                with self.subTest(rule=rule.name, family=family):
                    self.assertTrue(family in installed, "not installed: add it to a package below or downloads.txt")
                    if family in PACKAGE_FAMILIES:
                        self.assertIn(PACKAGE_FAMILIES[family], image_packages())

    def test_symbol_goes_to_opensymbol_only_when_asked_for_first(self):
        # A Symbol further down a list (serif's fallbacks) turned Chinese into empty boxes.
        text = (FONTS / "61-hyplug-symbols.conf").read_text(encoding="utf-8")
        self.assertRegex(text, r'<test qual="first" name="family"><string>Symbol</string></test>\s*'
                               r'<edit name="family" mode="prepend" binding="strong"><string>OpenSymbol</string>')
        for name in ("Wingdings 2", "Wingdings 3", "Webdings"):
            self.assertNotIn(f"<family>{name}</family>", text, "OpenSymbol draws Greek letters for these")


class Downloads(unittest.TestCase):
    def test_every_download_is_pinned_and_checked(self):
        commits = set()
        for item in ITEMS:
            if item.kind == "copy":
                self.assertTrue((FONTS / item.source).is_file(), item.source)
                continue
            self.assertTrue(item.source.startswith("https://"), item.source)
            self.assertRegex(item.sha256, r"^[0-9a-f]{64}$")
            google = re.match(r"https://raw\.githubusercontent\.com/google/fonts/([0-9a-f]{40})/", item.source)
            if google:
                commits.add(google.group(1))
        self.assertEqual(len(commits), 1, "all of Google Fonts at one commit")

    def test_every_folder_has_its_licence(self):
        for folder in {item.folder for item in ITEMS}:
            names = [Path(i.args[0] if i.kind == "copy" and i.args else i.source).name for i in ITEMS if i.folder == folder]
            with self.subTest(folder=folder):
                self.assertTrue({"OFL.txt", "UFL.txt", "LICENSE.txt"} & set(names), names)

    def test_every_cut_names_a_style_and_axes(self):
        cuts = [item for item in ITEMS if item.kind == "cut"]
        self.assertGreater(len(cuts), 50)
        for item in cuts:
            self.assertTrue(item.args, item.source)
            for spec in item.args:
                with self.subTest(source=item.source, spec=spec):
                    location, _, style = spec.partition(":")
                    self.assertRegex(location, r"^[A-Za-z]{4}=[\d.]+(,[A-Za-z]{4}=[\d.]+)*$")
                    fetch_fonts.style_names(style)

    def test_a_wrong_line_or_style_stops_the_script(self):
        with self.assertRaises(SystemExit):
            fetch_fonts.read_list("[x] X\nget https://example.org/x.ttf not-a-sha256\n")
        with self.assertRaises(SystemExit):
            fetch_fonts.read_list("get https://example.org/x.ttf " + "0" * 64 + "\n")  # no folder
        with self.assertRaises(SystemExit):
            fetch_fonts.style_names("Heavy")
        self.assertEqual(fetch_fonts.style_names("SemiBoldItalic"), ("SemiBold", True))
        self.assertEqual(fetch_fonts.style_names("Italic"), ("Regular", True))


if __name__ == "__main__":
    unittest.main()
