"""What the AI is told to make a fix from, and its answer read (1.207.0; recipes and working pages 1.264.0).

The page the read failed on as an outline (long lists folded), the places that find nothing now with what each
finds and expects, how each looked where the read worked, and the places still found there to start from. Only
page samples are in it: LinkedIn's own words and shapes, nothing about a person. A place that chooses what the
companion clicks is never named.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from typing import Any

from bs4 import Tag

from ..contracts import CompanionSampleNode
from . import companion_fix_kinds as kinds
from . import companion_fix_table as table
from .companion_fix_expect import Value
from .companion_fix_page import MAX_SELECTOR, Page

MAX_TOKENS = 3000
MAX_PROMPT_SAMPLE = 60_000  # characters of the page sample the AI reads
MAX_LOOKS = 24_000  # and of how the places looked where the read worked, in all
MAX_LOOK = 8_000  # of one place
LOOK_LINES = 40
NEW_PER_PLACE = 4  # selectors in one candidate, at most
CANDIDATES = 3  # candidates for a place, at most
FOLD_FROM = 3  # of like parts beside one another, so many are shown

SYSTEM = f"""You keep a browser extension working on LinkedIn. It finds things on LinkedIn's pages, kept as
named places, with CSS selectors or with recipes. LinkedIn changed a page and some places now find nothing.
You are given those places with what they use now, and a sample of the page as it is now: its elements,
indented by depth, with their attributes. Its words are LinkedIn's own, {{{{company}}}}-style values, or
shapes like "Aa·5" standing for a word that was taken out. Suggest a new way to find each place, the same
kind of thing the old one found.

A candidate is one of:
- {{"selectors": ["css", ...]}}: at most {NEW_PER_PLACE} CSS selectors, under {MAX_SELECTOR} characters each.
- {{"recipe": {{"v": 1, "from": "main", "steps": [...]}}}}: for places marked "a recipe may be used". Steps
  run one after the other, each on what the step before found. from: "document", "main" (the page's
  main part) or "scope" (the result the place is in). At most 8 steps, each with one operation:
  {{"find": css}} what is inside, matching; {{"up": css}} the nearest around it matching;
  {{"next": css}} or {{"prev": css}} the next or previous sibling (of 3) that matches or holds a match;
  {{"part": 3}} climbs up to 3 levels while nothing follows it;
  {{"is": css}}, {{"not": css}}, {{"inside": css}}, {{"outside": css}} or {{"has": css}} keeps those that are,
  are not, are in, are not in or hold one; {{"keep": "visible"}};
  {{"text": ["company size"]}} keeps those whose whole text is one of these words of LinkedIn's (lower case),
  {{"textStarts": [...]}} those beginning with one, {{"label": [...]}} those whose whole
  aria-label is one; never a person's or company's word;
  {{"named": true}} keeps those with a word that is not LinkedIn's; {{"links": "in"}} ("company", "jobs")
  those that are, hold or are in such a link; {{"outer": true}} those in no other kept; {{"nth": 0}} one (-1:
  the last).
  A place of labels and their values also needs "value": [steps from each label to its value].

Prefer LinkedIn's own words, lasting attributes (role, aria-label, componentkey, data-testid, data-view-name,
data-test-*) and the page's structure over class names that look generated (such as "b9rkva"). Never
use a shape ("Aa·5"), a {{{{...}}}} value, or what a sample masks: "~", a run of zeros, "*" (match the part
before it with ^=). Each place says what kind of thing it finds: a candidate finding something else (the
card around a name, the list around the cards, the block around a button) is refused, and each is tried on
other pages too, those where the read worked included. At most {CANDIDATES} candidates a place, the best
first. Leave out a place you cannot find.
Answer with JSON only: {{"fixes": {{"<place>": [candidate, ...]}}}}."""


def _line(n: CompanionSampleNode, depth: int) -> str:
    attrs = "".join(f' {k}="{v}"' if v != "" else f" {k}" for k, v in (n.attrs or {}).items())
    return f"{'  ' * depth}<{n.tag}{attrs}>{' ' + n.text if n.text else ''}"


def _ends(nodes: Sequence[CompanionSampleNode]) -> list[int]:
    """Where each element's own part of the sample ends."""
    ends, open_ = [len(nodes)] * len(nodes), list[int]()
    for i, n in enumerate(nodes):
        while open_ and nodes[open_[-1]].depth >= n.depth:
            ends[open_.pop()] = i
        open_.append(i)
    return ends


def _folded(nodes: Sequence[CompanionSampleNode]) -> dict[int, tuple[int, int]]:
    """Runs of like parts side by side (a list's cards): {the fourth: (where the run ends, how many)}."""
    ends = _ends(nodes)

    def like(i: int) -> tuple[str, tuple[str, ...]]:
        return nodes[i].tag, tuple(sorted(nodes[i].attrs or {}))

    folded: dict[int, tuple[int, int]] = {}
    seen = set[int]()
    for i in range(len(nodes)):
        if i in seen or ends[i] - i < 4:
            continue  # a short part is never folded: a menu's lines differ
        run = [i]
        while (after := ends[run[-1]]) < len(nodes) and nodes[after].depth == nodes[i].depth:
            if like(after) != like(i) or ends[after] - after < 4:
                break
            run.append(after)
        seen.update(run)
        if len(run) > FOLD_FROM:
            folded[run[FOLD_FROM]] = (ends[run[-1]], len(run) - FOLD_FROM)
    return folded


def outline(nodes: Sequence[CompanionSampleNode], most: int = MAX_PROMPT_SAMPLE) -> str:
    """The sample as the AI reads it: one element a line, by depth, long lists folded, cut to most."""
    folded = _folded(nodes)
    lines: list[str] = []
    size = i = 0
    while i < len(nodes):
        if i in folded:
            i, more = folded[i]
            lines.append(f"{'  ' * nodes[i - 1].depth}… ({more} more like the ones above)")
            continue
        line = _line(nodes[i], nodes[i].depth)
        size += len(line) + 1
        if size > most:
            lines.append("… (the rest of the page left out)")
            break
        lines.append(line)
        i += 1
    return "\n".join(lines)


def _look(page: Page, el: Tag) -> str:
    """The part of a page around an element, the element marked."""
    at = page.at[id(el)]
    ends = _ends(page.nodes)
    top = at
    for parent in el.parents:
        i = page.at.get(id(parent), -1)
        if i < 0 or ends[i] - i > LOOK_LINES:
            break
        top = i
    base = page.nodes[top].depth
    lines = [
        _line(page.nodes[i], page.nodes[i].depth - base) + ("   <== this" if i == at else "")
        for i in range(top, min(ends[top], top + LOOK_LINES))
    ]
    return "\n".join(lines)[:MAX_LOOK]


def looks(pages: Sequence[Page], keys: Sequence[str]) -> str:
    """How each place looked where it was read: a page a rescue read first (LinkedIn's page as it is now)."""
    out: list[str] = []
    for key in keys:
        page = min(
            (p for p in pages if p.truth(key)),
            key=lambda p: ("rescued", "worked").index(p.kind),
            default=None,
        )
        if page is None:
            continue
        when = "on another page as it is now" if page.kind == "rescued" else "before the change"
        part = f"{key}, {when}:\n{_look(page, page.truth(key)[0])}"
        if sum(map(len, out)) + len(part) <= MAX_LOOKS:
            out.append(part)
    return "\n\n".join(out)


def _expects(key: str) -> str:
    """What a place expects beside its kind, in words."""
    place = table.place(key)
    expect = place.get("expect", {})
    says: list[str] = []
    if parents := kinds.PARENTS.get(key):
        says.append(f"inside each {parents[0]}, one per result")
    if "words" in expect:
        says.append("{} to {} words".format(*expect["words"]))
    if expect.get("named"):
        says.append("never only LinkedIn's words")
    if link := expect.get("link"):
        says.append(f"is, holds or is in a link to /{link}/")
    if labels := expect.get("labels"):
        says.append("the labels " + ", ".join(labels["set"]) + " with the value of each")
    if expect.get("aside") is False:
        says.append("never in a side column, menu or header")
    if place.get("mode") == "pairs":
        says.append('a recipe with "value" is needed')
    elif place.get("mode") == "first":
        says.append("a recipe may be used")
    return "; ".join(says)


def _place(key: str, values: Sequence[Value]) -> str:
    what = kinds.says(key)
    now = [x for v in values for x in (*v.get("recipes", ()), *v.get("selectors", ()))]
    expects = _expects(key)
    return (
        f"- {key}{f' ({what})' if what else ''}{f' [{expects}]' if expects else ''}: "
        f"{json.dumps(now, ensure_ascii=False)}"
    )


def prompt(
    read: str,
    missing: Sequence[str],
    current: Mapping[str, Sequence[Value]],
    pages: Sequence[Page],
    *,
    working: Sequence[str] = (),
    refused: Mapping[str, Sequence[str]] | None = None,
) -> str:
    """The question: the places to find (missing), those still found (working), and why the last candidates
    were refused."""
    page = pages[0]
    parts = [
        f"The read: {read}",
        "Places that now find nothing, with what they use now:\n"
        + "\n".join(_place(key, current.get(key, ())) for key in missing),
    ]
    if working:
        parts.append(
            "Places still found, to start from:\n" + "\n".join(_place(k, current[k]) for k in working)
        )
    if refused:
        parts.append(
            "Your last candidates for these were tried and refused:\n"
            + "\n".join(f"- {key}: {'; '.join(why)}" for key, why in refused.items())
        )
    if look := looks(pages, missing):
        parts.append("How it looked where it was read:\n" + look)
    cut = " (only its first part)" if page.cut else ""
    parts.append(f"The page now{cut}:\n{outline(page.nodes)}")
    return "\n\n".join(parts)


def answer_of(text: str) -> dict[str, Any]:
    """The fixes in the AI's answer (inside a code fence or not)."""
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    got = json.loads(m.group())
    fixes = got.get("fixes") if isinstance(got, dict) else None
    if not isinstance(fixes, dict):
        raise TypeError("no fixes")
    return fixes


def _recipe(key: str, given: Any) -> Any:
    """A recipe as answered, with what is often left out."""
    if not isinstance(given, dict):
        return given
    start = "scope" if table.place(key).get("scope") else "main"
    return {"v": 1, "from": start, **given}


def candidates_of(key: str, given: Any) -> list[list[Any]]:
    """A place's candidates in the answer: each a list of selectors or recipes (a plain list is one)."""
    if isinstance(given, dict):
        given = [given]
    if not isinstance(given, list):
        return []
    plain = [s.strip() for s in given if isinstance(s, str)]
    out: list[list[Any]] = [plain[:NEW_PER_PLACE]] if plain else []
    for c in given:
        if not isinstance(c, dict):
            continue
        if isinstance(c.get("selectors"), list):
            out.append([s.strip() if isinstance(s, str) else s for s in c["selectors"][:NEW_PER_PLACE]])
        elif "recipe" in c or "recipes" in c:
            recipes = c["recipes"] if isinstance(c.get("recipes"), list) else [c.get("recipe")]
            out.append([_recipe(key, r) for r in recipes])
        elif "steps" in c:
            out.append([_recipe(key, c)])
    return [c for c in out if c][:CANDIDATES]
