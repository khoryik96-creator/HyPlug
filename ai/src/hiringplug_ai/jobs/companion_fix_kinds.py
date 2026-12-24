"""What each of the LinkedIn companion's page locations finds (1.229.2), so a suggested fix is checked for
finding the right kind of thing in the page sample, not only for finding something.

On 19 December 2026 a suggestion for Find HR's result names (hr.cardName) found the link LinkedIn now draws
around each whole card: ten found, so it passed, yet the companion would have read each card's words (name,
title, place, "Connect", mutual connections) as the person's name. Now:

- name: just a name (a person's, company's, job's or file's) on one line, never the card or block around it.
- line: one line of text (a title, place, date or caption), never the card or block around it.
- card: one result or card of a list each, never the list, nor a card inside another.
- region: one part of the page holding the rest (a panel, a list, a bar): a few at most, none inside another.
- control: a button or link to press, holding no other.
- field: a box to type in.
- any: finding something is enough (places broad by design, or whose cards nest, as Experience's do).

A name or line found inside a result card (hr.cardName in hr.card...) must be in one, one per card. A place
whose old selectors end on a link to a profile or a company (a[href*="/in/"]) keeps finding such links: the
read takes the address from it. Since 1.264.0 each place's kind is the one its table gives it
(companion_fix_table), the companion checks the same as it reads (findcheck.js), and what a place expects
beside its kind (a name's words, a link, never the side column) is in companion_fix_expect.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

from bs4 import Tag

from . import companion_fix_table as table

KINDS: dict[str, str] = {key: place["kind"] for key, place in table.PLACES.items()}

# What each kind is, as the AI is told it beside each place.
SAYS: dict[str, str] = {
    "name": "just the name, on one line: never the card or block around it",
    "line": "one line of text: never the card or block around it",
    "card": "each result or card of the list, one per result: never the list itself",
    "region": "one part of the page holding the rest (a panel, list or bar)",
    "control": "the button or link to press itself",
    "field": "the box to type in",
}

# The result cards a name or line is found in, one per card.
CARDS = ("hr.card", "hr.cardNested")
IN_A_CARD = (
    *("hr.cardName", "hr.cardTitle", "hr.cardPlace"),
    *("hr.person.first", "hr.person.link", "hr.person.name", "hr.person.title", "hr.person.place"),
)
PARENTS: dict[str, tuple[str, ...]] = {
    **dict.fromkeys(IN_A_CARD, CARDS),
    **dict.fromkeys(("company.cardName", "company.cardSubtitle"), ("company.card", "company.cardNested")),
    "search.cardName": ("search.card.standard", "search.card.lite", "search.card.recruiter"),
    **dict.fromkeys(
        ("jobs.cardTitle", "jobs.cardCompany", "jobs.cardLocation"), ("jobs.card", "jobs.modernCard")
    ),
    "messages.fileName": ("messages.card",),
}

PRESSABLE = (
    "button, input, select, textarea, [role=button], [role=checkbox], [role=radio], [role=menuitem], "
    "[role=tab], [role=option], [role=switch], [role=combobox]"
)
NOT_IN_A_LINE = (
    "img, figure, picture, video, canvas, ul, ol, li, table, hr, section, article, nav, aside, header, "
    "footer, main, form, dialog, [role=list], [role=listitem], [role=dialog]"
)
BLOCKS = {
    "ul",
    "ol",
    "li",
    "table",
    "section",
    "article",
    "nav",
    "aside",
    "header",
    "footer",
    "main",
    "form",
    "dialog",
}
BLOCK_ROLES = {"list", "listitem", "dialog"}
LINES = {"p", "h1", "h2", "h3", "h4", "h5", "h6"}
MOST_WORDS = {"name": 16, "line": 60}
NAME_CHARS = 100  # LinkedIn's own limit for a company's name: one of many short words is still a name
PRESS_TAGS = {"a", "button", "input", "select", "textarea", "summary"}
PRESS_ROLES = {"button", "link", "menuitem", "tab", "option", "checkbox", "radio", "switch"}
FIELD_TYPES = {"", "text", "search", "email", "tel", "url"}
FIELD_ROLES = {"textbox", "searchbox", "combobox"}
MOST_REGIONS = 6
# Links whose kind survives in a sample ("/in/*", "/company/<page>/"): a place's links keep it.
KEPT_LINKS = re.compile(r"^/(?:in|company|dms|search/results)/")


def kind_of(key: str) -> str:
    return KINDS.get(key, "any")


def says(key: str) -> str:
    return SAYS.get(kind_of(key), "")


def _role(el: Tag) -> str:
    return str(el.get("role") or "")


def _words(el: Tag) -> int:
    return len(el.get_text(" ", strip=True).split())


def _only_words(el: Tag) -> bool:
    """A list item holding words and nothing else is a line (LinkedIn's town of a job card is one)."""
    return el.name == "li" and not _role(el) and el.find(True) is None


def chars(el: Tag) -> int:
    """How many characters its words have: a sample's shape ("Aa·5") as many as it says."""
    said = " ".join(el.get_text(" ").split())
    return len(table.SHAPE.sub(lambda m: "a" * int(m.group().split("·")[1]), said))


def a_line(el: Tag, most: int = MOST_WORDS["line"], most_chars: int = 0) -> bool:
    if (
        (el.name in BLOCKS and not _only_words(el))
        or _role(el) in BLOCK_ROLES
        or el.select_one(PRESSABLE)
        or el.select_one(NOT_IN_A_LINE)
    ):
        return False
    lines = sum(1 for d in el.find_all(True) if d.name in LINES) + (el.name in LINES)
    n = _words(el)
    return lines <= 1 and n >= 1 and (n <= most or chars(el) <= most_chars)


def _pressable(el: Tag) -> bool:
    return (
        el.name in PRESS_TAGS or _role(el) in PRESS_ROLES or el.has_attr("tabindex")
    ) and not el.select_one(PRESSABLE)


def _field(el: Tag) -> bool:
    if el.name == "input":
        return str(el.get("type") or "").lower() in FIELD_TYPES
    return el.name == "textarea" or el.has_attr("contenteditable") or _role(el) in FIELD_ROLES


def element_fits(key: str, el: Tag) -> bool:
    """Whether one element found for the place is its kind of thing (on its own)."""
    kind = kind_of(key)
    if kind in MOST_WORDS:
        return a_line(el, MOST_WORDS[kind], NAME_CHARS if kind == "name" else 0)
    if kind == "card":
        return len(el.select("[role=listitem]")) < 2  # one holding two results is the list
    if kind == "control":
        return _pressable(el)
    if kind == "field":
        return _field(el)
    return True


def _split_top(selector: str, seps: str) -> list[str]:
    """The selector split at seps outside brackets, parentheses and quotes."""
    parts, depth, quote, cur = [], 0, "", ""
    for ch in selector:
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "\"'":
            quote = ch
        elif ch in "[(":
            depth += 1
        elif ch in "])":
            depth -= 1
        elif depth == 0 and ch in seps:
            parts.append(cur)
            cur = ""
            continue
        cur += ch
    parts.append(cur)
    return [p.strip() for p in parts if p.strip()]


def link_of(selectors: Sequence[str]) -> str:
    """The kind of link (href*="/in/") every one of the selectors ends on, or "" when they do not all."""
    links = set()
    for s in selectors:
        for one in _split_top(s, ","):
            last = _split_top(one, " >+~")[-1]
            link = re.search(r'\[href[*^]="([^"]+)"', last)
            links.add(link.group(1) if link and KEPT_LINKS.match(link.group(1)) else "")
    return links.pop() if len(links) == 1 else ""


def _same_link(el: Tag, link: str) -> bool:
    return not link or (el.name == "a" and link in str(el.get("href") or ""))


def _nearest(el: Tag, among: set[int]) -> int | None:
    for parent in el.parents:
        if id(parent) in among:
            return id(parent)
    return None


def same_link(key: str, el: Tag, old: Sequence[str]) -> bool:
    """Whether the element is the kind of link the place's own selectors all end on, when they all do."""
    return _same_link(el, link_of(table.FIND.get(key) or old))


def together(key: str, found: Sequence[Tag], cards: Sequence[Tag] = ()) -> bool:
    """Whether what is found is right together: no card inside another, a few regions, one name or line in
    each result card."""
    kind = kind_of(key)
    ids = {id(el) for el in found}
    if kind in ("card", "region") and any(_nearest(el, ids) is not None for el in found):
        return False
    if kind == "region" and len(found) > MOST_REGIONS:
        return False
    if cards and key in PARENTS:
        within = [_nearest(el, {id(c) for c in cards}) for el in found]
        if None in within or len(set(within)) < len(within):
            return False
    return True


def alike(key: str) -> list[str]:
    """The other places that find the same results as this one, each its own part of them."""
    return [k for k in next((g for g in PARENTS.values() if key in g), ()) if k != key]


def cards_for(key: str, found: Mapping[str, Sequence[Tag] | None]) -> list[Tag]:
    """The result cards a name or line of the place is found in, as the read's places find them now."""
    out: list[Tag] = []
    for parent in PARENTS.get(key, ()):
        for el in found.get(parent) or ():
            if all(el is not c for c in out):
                out.append(el)
    return out
