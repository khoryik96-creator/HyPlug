"""Download the fonts in downloads.txt, check them and cut static fonts.

    python3 deploy/fonts/fetch_fonts.py OUTPUT_DIR

Needs Python 3 and fontTools (the version pinned in deploy/ai.Dockerfile).
The files on GitHub (nearly all) come with git in one request, as GitHub
turns hundreds of single downloads away (429); without git, and when that
fails, they are downloaded one by one. Every file is checked against its
SHA-256 before it is used: a file that changed upstream stops the script, so
the image and CI never take a font nobody looked at. Variable fonts are cut into one static font per weight:
LibreOffice puts a variable font into a PDF as an outline drawing under the
wrong name, and fontconfig cannot find a weight by name ("Raleway Light")
inside one. Each folder gets its family's licence. See README.md.

Cutting runs while a server goes on serving (its update builds the image):
with half the processors, at most 4 (FONTS_JOBS, when set, instead), as
each cut can take 700 MB.
"""

from __future__ import annotations

import hashlib
import http.client
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

LIST = Path(__file__).with_name("downloads.txt")
GITHUB = "https://github.com"
ON_GITHUB = re.compile(r"https://raw\.githubusercontent\.com/([^/]+/[^/]+)/([0-9a-f]{40})/(.+)")
TRIES = 8  # of one download: about three minutes in all
WEIGHTS = ("Thin", "ExtraLight", "Light", "Regular", "Medium", "SemiBold", "Bold", "ExtraBold", "Black")


@dataclass
class Item:
    kind: str  # get, cut, zip or copy
    folder: str
    family: str
    source: str  # a URL, or for copy a file beside this list
    sha256: str = ""
    args: list[str] = field(default_factory=list)


def read_list(text: str) -> list[Item]:
    items: list[Item] = []
    folder = family = ""
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        if line.startswith("["):
            folder, _, family = line[1:].partition("]")
            family = family.strip()
            continue
        kind, *rest = line.split()
        if not folder or kind not in ("get", "cut", "zip", "copy") or not rest:
            raise SystemExit(f"downloads.txt line {number} is not understood: {raw}")
        if kind == "copy":
            items.append(Item(kind, folder, family, rest[0], args=rest[1:]))
        elif len(rest) < 2 or len(rest[1]) != 64:
            raise SystemExit(f"downloads.txt line {number} needs a URL and its SHA-256: {raw}")
        else:
            items.append(Item(kind, folder, family, rest[0], rest[1], rest[2:]))
    return items


def git(folder: str, *args: str, asked: str = "") -> bytes:
    # Nothing is tidied in the background: the folder is deleted right after.
    settings = ("fetch.negotiationAlgorithm=noop", "gc.auto=0", "maintenance.auto=false")
    command = ["git", "-C", folder, *(word for one in settings for word in ("-c", one)), *args]
    environment = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}  # never waits for a password
    done = subprocess.run(command, input=asked.encode(), env=environment, stdout=subprocess.PIPE, check=True, timeout=300)
    return done.stdout


def from_git(urls: Iterable[str]) -> dict[str, bytes]:
    """Those of the files that are on GitHub, all of a commit in one request; {} without git."""
    commits: dict[tuple[str, str], dict[str, str]] = {}
    for url in urls:
        if found := ON_GITHUB.fullmatch(url):
            commits.setdefault((found[1], found[2]), {})[urllib.parse.unquote(found[3])] = url
    files: dict[str, bytes] = {}
    for (repository, commit), paths in commits.items():
        try:
            with tempfile.TemporaryDirectory() as folder:
                git(folder, "init", "-q", "--bare")
                git(folder, "remote", "add", "origin", f"{GITHUB}/{repository}")
                # The commit's list of files first, without what is in them; then only the wanted ones.
                git(folder, "fetch", "-q", "--no-tags", "--depth=1", "--filter=blob:none", "origin", commit)
                listed = git(folder, "ls-tree", "-rz", commit).decode().split("\0")
                entries = (line.partition("\t") for line in listed)  # "100644 blob <id>", tab, path
                blobs = {paths[path]: what.split()[2] for what, _, path in entries if path in paths}
                if blobs:  # asked for nothing, git would fetch everything
                    git(folder, "fetch", "-q", "--no-tags", "--filter=blob:none", "--stdin", "origin",
                        asked="".join(f"{blob}\n" for blob in sorted(set(blobs.values()))))
                files |= {url: git(folder, "cat-file", "blob", blob) for url, blob in blobs.items()}
        except (OSError, subprocess.SubprocessError) as error:
            print(f"git did not bring {repository}, so its files are downloaded one by one: {error}", file=sys.stderr)
    return files


def worth_another_try(error: Exception) -> bool:
    """Not when the server says the file is not there: only when it is busy or the connection failed."""
    if isinstance(error, urllib.error.HTTPError):
        return error.code in (408, 429) or error.code >= 500
    return True


def seconds_to_wait(error: Exception, attempt: int) -> int:
    """As long as the server asks for (GitHub answers 429 to hundreds of files at once), else 2, 4, 8... 60."""
    asked = error.headers.get("Retry-After", "") if isinstance(error, urllib.error.HTTPError) and error.headers else ""
    return min(int(asked), 120) if asked.isdigit() else min(2 << attempt, 60)


def download(url: str, sha256: str) -> bytes:
    for attempt in range(TRIES):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310 (fixed https URLs)
                data: bytes = response.read()
            break
        except (OSError, http.client.HTTPException) as error:  # a connection cut mid-file too
            if attempt == TRIES - 1 or not worth_another_try(error):
                raise SystemExit(f"could not download {url}: {error}") from error
            time.sleep(seconds_to_wait(error, attempt))
    return checked(url, data, sha256)


def checked(url: str, data: bytes, sha256: str) -> bytes:
    got = hashlib.sha256(data).hexdigest()
    if got != sha256:
        raise SystemExit(f"{url} changed: its SHA-256 is {got}, downloads.txt says {sha256}")
    return data


def style_names(style: str) -> tuple[str, bool]:
    """'SemiBoldItalic' -> ('SemiBold', True)."""
    italic = style.endswith("Italic")
    weight = style.removesuffix("Italic") or "Regular"
    if weight not in WEIGHTS:
        raise SystemExit(f"unknown style {style}: use one of {', '.join(WEIGHTS)}, optionally + Italic")
    return weight, italic


def axis_limits(axes: list[str], location: str, source: str) -> dict[str, float | None]:
    """Where each of a font's axes is pinned: as named ("wght=700"), else at its default.

    An axis the font does not have stops the script: a mistyped one would
    otherwise give a font named for a width or weight it does not have.
    """
    pinned = {tag: float(value) for tag, value in (pair.split("=") for pair in location.split(","))}
    unknown = sorted(set(pinned) - set(axes))
    if unknown:
        raise SystemExit(f"{source} has no {', '.join(unknown)} axis (it has {', '.join(axes)})")
    return {tag: pinned.get(tag) for tag in axes}


def cut(data: bytes, family: str, location: str, style: str, source: str = "") -> bytes:
    """One static font out of a variable one, named family + style."""
    from fontTools.ttLib import TTFont  # noqa: PLC0415 (only the cutting processes need it)
    from fontTools.varLib import instancer  # noqa: PLC0415

    # The source's own date, not today's: the same list always gives the same files.
    font = TTFont(io.BytesIO(data), recalcTimestamp=False)
    limits = axis_limits([axis.axisTag for axis in font["fvar"].axes], location, source)
    font = instancer.instantiateVariableFont(font, limits)
    name_font(font, family, style)
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def name_font(font: object, family: str, style: str) -> None:
    """Names fontconfig finds the font by, and the PDF's /BaseFont (family-style)."""
    weight, italic = style_names(style)
    full = f"{weight} Italic" if italic and weight != "Regular" else ("Italic" if italic else weight)
    bold = weight == "Bold"
    ribbi = weight in ("Regular", "Bold")  # the four styles Word can name with the family alone
    legacy_style = ("Bold " if bold else "") + ("Italic" if italic else "")
    names = {
        1: family if ribbi else f"{family} {weight}",
        2: legacy_style.strip() or "Regular",
        3: f"{family.replace(' ', '')}-{style}",
        4: f"{family} {full}",
        6: f"{family.replace(' ', '')}-{style}",
        16: family,
        17: full,
    }
    table = font["name"]  # type: ignore[index]
    for name_id in (*names, 21, 22, 25):
        table.removeNames(nameID=name_id)
    for name_id, value in names.items():
        table.setName(value, name_id, 3, 1, 0x409)
    os2 = font["OS/2"]  # type: ignore[index]
    os2.fsSelection &= ~0b1100001  # italic, bold, regular
    regular = not (bold or italic)
    os2.fsSelection |= (1 if italic else 0) | (1 << 5 if bold else 0) | (1 << 6 if regular else 0)
    font["head"].macStyle = (1 if bold else 0) | (2 if italic else 0)  # type: ignore[index]


def jobs_to_run() -> int:
    """Fonts cut at once: FONTS_JOBS, else half the processors, at most 4."""
    half = ((os.cpu_count() or 2) + 1) // 2
    return int(os.environ.get("FONTS_JOBS") or min(half, 4))


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    out = Path(sys.argv[1])
    items = read_list(LIST.read_text(encoding="utf-8"))
    urls = {item.source: item.sha256 for item in items if item.kind != "copy"}
    files = {url: checked(url, data, urls[url]) for url, data in from_git(urls).items()}
    left = {url: sha256 for url, sha256 in urls.items() if url not in files}
    with ThreadPoolExecutor(8) as pool:
        files |= dict(zip(left, pool.map(download, left, left.values()), strict=True))
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp)
        cuts: list[tuple[Path, Item, str]] = []
        for item in items:
            folder = staging / item.folder
            folder.mkdir(exist_ok=True)
            if item.kind == "get":
                (folder / Path(item.source).name).write_bytes(files[item.source])
            elif item.kind == "copy":
                name = item.args[0] if item.args else Path(item.source).name
                shutil.copyfile(LIST.parent / item.source, folder / name)
            elif item.kind == "zip":
                with zipfile.ZipFile(io.BytesIO(files[item.source])) as archive:
                    for member in item.args:
                        (folder / Path(member).name).write_bytes(archive.read(member))
            else:
                cuts += [(folder, item, spec) for spec in item.args]
        # Cutting takes minutes; the biggest fonts first.
        cuts.sort(key=lambda job: -len(files[job[1].source]))
        with ProcessPoolExecutor(jobs_to_run()) as pool:
            jobs = []
            for folder, item, spec in cuts:
                location, _, style = spec.partition(":")
                target = folder / f"{item.family.replace(' ', '')}-{style}.ttf"
                job = pool.submit(cut, files[item.source], item.family, location, style, item.source)
                jobs.append((target, job))
            for target, future in jobs:
                target.write_bytes(future.result())
        # Only a complete set replaces the old one, folder by folder: other
        # fonts in OUTPUT_DIR (deploy/fonts' own) stay.
        for folder in sorted(staging.iterdir()):
            shutil.rmtree(out / folder.name, ignore_errors=True)
            shutil.copytree(folder, out / folder.name)
    fonts = sum(1 for _ in out.rglob("*.ttf"))
    print(f"{fonts} fonts in {len({item.folder for item in items})} folders in {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
