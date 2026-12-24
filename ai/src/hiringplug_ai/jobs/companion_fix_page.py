"""A private page sample rebuilt as a page, and finding things in it by selector (companion_fix).

The sample's elements are nested by depth under a body; its words are LinkedIn's own, asked values
({{company}}) or shapes (Aa·5). A selector is one the companion would take (its own check, linkedinfind.js),
and a new one never holds what only a sample has (a shape, a masked id or number).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import soupsieve
from bs4 import BeautifulSoup, Tag

from ..contracts import CompanionSampleNode, CompanionSuggestFixJob

MAX_LIST = 12  # selectors a place may have (the companion's own check)
MAX_SELECTOR = 300

# The companion's own check (linkedinfind.js selector): no markup, CSS blocks, escapes or code.
BAD = re.compile(r"[\x00-\x1f\x7f`;{}<\\]|url\s*\(|expression\s*\(|javascript:", re.IGNORECASE)
# Read by this library, not by a browser; or about hidden, which only a sample marks so.
NOT_CSS = re.compile(r":-soup-|:contains\(|!=|\[\s*hidden", re.IGNORECASE)
# A {id} placeholder in an attribute's value: matched by its start and end.
ID_IN_VALUE = re.compile(r'\[([A-Za-z][\w-]*)="([^"]*)\{id\}([^"]*)"\]')
# What a sample puts for someone's own: a masked id (~), number (0000), page (/in/*).
_VALUE = re.compile(r"""=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s"']+))""")
_MASKED = re.compile(r"~|0{4}|\*|·")


def allowed(selector: object) -> bool:
    """Whether the companion would take the selector (its own check)."""
    return (
        isinstance(selector, str)
        and bool(selector.strip())
        and len(selector) <= MAX_SELECTOR
        and not BAD.search(selector.replace("{id}", "0"))
        and not NOT_CSS.search(selector)
        and "·" not in selector
        and "{{" not in selector
    )


def real(selector: str) -> bool:
    """Whether it can find anything on LinkedIn's own page: no value only a sample has."""
    return not any(_MASKED.search("".join(m)) for m in _VALUE.findall(selector))


def css(selector: str) -> str:
    """The selector as it is tried on the sample: an attribute's {id} matched by what is around it."""

    def by_ends(m: re.Match[str]) -> str:
        name, start, end = m.group(1), m.group(2), m.group(3)
        return f'[{name}^="{start}"]' + (f'[{name}$="{end}"]' if end else "")

    return ID_IN_VALUE.sub(by_ends, selector).replace("{id}", "0")


def readable(selector: object) -> bool:
    """Whether the companion would take it and a browser can read it."""
    if not isinstance(selector, str) or not allowed(selector):
        return False
    try:
        soupsieve.compile(css(selector))
    except (soupsieve.SelectorSyntaxError, ValueError, NotImplementedError):
        return False
    return True


def text_of(el: Tag) -> str:
    """An element's words, compacted."""
    return " ".join(el.get_text(" ").split())


def norm(el: Tag) -> str:
    """Its words to compare with a phrase: lower case, a filter's caret left off (findcheck.js norm)."""
    return re.sub("[▾▼⏷]+$", "", text_of(el).lower()).strip()


def build(nodes: Iterable[CompanionSampleNode]) -> tuple[BeautifulSoup, list[Tag]]:
    """The sample as a page, and its elements by their number in the sample."""
    soup = BeautifulSoup("", "html.parser")
    body = soup.new_tag("body")
    soup.append(body)
    stack: list[tuple[int, Tag]] = [(-1, body)]
    els: list[Tag] = []
    for n in nodes:
        attrs: dict[str, Any] = dict(n.attrs or {})
        if "class" in attrs:
            attrs["class"] = str(attrs["class"]).split()
        tag = soup.new_tag(n.tag, attrs=attrs)
        while stack[-1][0] >= n.depth:
            stack.pop()
        stack[-1][1].append(tag)
        if n.text:
            tag.append(n.text)
        stack.append((n.depth, tag))
        els.append(tag)
    return soup, els


@dataclass
class Page:
    """One page sample: failed (the read failed), rescued (only a generic recipe read it) or worked."""

    id: str
    kind: str
    nodes: Sequence[CompanionSampleNode]
    primary: bool = False
    keys: frozenset[str] = frozenset()  # the places the read looked for (none: not said)
    cut: bool = False  # the sample is only the page's first part
    found: Mapping[str, Sequence[int]] = field(default_factory=dict)  # what each place found, where it read
    soup: BeautifulSoup = field(init=False)
    els: list[Tag] = field(init=False)
    at: dict[int, int] = field(init=False)  # an element's place in the page's order
    _tried: dict[str, list[Tag] | None] = field(init=False, default_factory=dict)

    def __post_init__(self) -> None:
        self.soup, self.els = build(self.nodes)
        self.at = {id(el): i for i, el in enumerate(self.els)}

    def select(self, selectors: Sequence[str]) -> list[Tag] | None:
        """The elements any of the selectors finds, each once; None when a browser cannot read one."""
        seen: dict[int, Tag] = {}
        for s in selectors:
            if s not in self._tried:
                try:
                    self._tried[s] = list(self.soup.select(css(s)))
                except (soupsieve.SelectorSyntaxError, ValueError, NotImplementedError):
                    self._tried[s] = None
            got = self._tried[s]
            if got is None:
                return None
            for el in got:
                seen.setdefault(id(el), el)
        return list(seen.values())

    def looked(self, key: str) -> bool:
        """Whether the read looked for the place there (its sample may not say)."""
        return not self.keys or key in self.keys

    def main_links(self) -> list[Tag]:
        """The links of the page's own column (never its side column or menu)."""
        aside = "aside, nav, header, [role=complementary], [role=navigation]"
        return [a for a in self.soup.select("a[href]") if soupsieve.closest(aside, a) is None]

    def truth(self, key: str) -> list[Tag]:
        """What the place found where the read worked or was rescued ([] when the sample does not say; what it
        found where the read failed may be what was wrong with it)."""
        return [] if self.kind == "failed" else self.seen(key)

    def seen(self, key: str) -> list[Tag]:
        """What the place found there, right or not, as the sample says."""
        return [self.els[i] for i in self.found.get(key, ()) if 0 <= i < len(self.els)]


def pages_of(payload: CompanionSuggestFixJob) -> list[Page]:
    """The job's pages, the one the fix was asked for first; only that one before 1.264.0."""
    if not payload.samples:
        return [Page(id="page", kind="failed", nodes=payload.nodes, primary=True)]
    out = [
        Page(
            id=s.id,
            kind=s.kind.value,
            nodes=s.nodes,
            primary=s.primary,
            keys=frozenset(k.root for k in s.keys),
            cut=s.cut,
            found={k: [i.root for i in v] for k, v in s.found.root.items()},
        )
        for s in payload.samples
    ]
    return sorted(out, key=lambda p: not p.primary)
