"""companion.suggest_fix: new selectors for the LinkedIn companion's page
locations when LinkedIn changed a page (1.207.0).

From a failed read's private page sample (its elements and LinkedIn's own
words, every other word as its shape: nothing about a person; checked by the
API before it was kept) and the places the read looked for with their
selectors now, the sample is rebuilt as a page and each place's selectors are
tried on it. Places that still find something are left alone; when none is
gone, LinkedIn changed something a selector cannot fix and the AI is not
asked. Otherwise the AI suggests selectors for the places that find nothing,
and each suggestion is checked on the sample: a selector the companion would
refuse or the browser could not read, or a list finding nothing or most of
the page, is dropped. Kept ones go first, the old ones after them (another
layout may still use them). Go (companion.fix_suggested) keeps them for an
owner or admin to apply. The log says how many, never the sample.

Since 1.229.2 a place is checked for its kind of thing (companion_fix_kinds):
a selector finding something else (the card around a name, the list around
the cards) is dropped, a place whose selectors find only something else
counts as gone, and the AI is told what kind of thing each place finds.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Sequence
from typing import TYPE_CHECKING, Any

import soupsieve
from bs4 import BeautifulSoup, Tag

from ..contracts import (
    CompanionFixOutcome,
    CompanionFixSuggestedJob,
    CompanionSampleNode,
    CompanionSuggestFixJob,
    JobKind,
)
from ..providers import ProviderError
from ..queue import FollowUp
from . import companion_fix_kinds as kinds

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_TOKENS = 1500
MAX_PROMPT_SAMPLE = 60_000  # characters of the page sample the AI reads
MAX_LIST = 12  # selectors a place may have (the companion's own check)
MAX_SELECTOR = 300
NEW_PER_PLACE = 4  # selectors suggested per place, at most

# The companion's own check (linkedinfind.js selector): no markup, CSS blocks, escapes or code.
BAD = re.compile(r"[\x00-\x1f\x7f`;{}<\\]|url\s*\(|expression\s*\(|javascript:", re.IGNORECASE)
# A {id} placeholder in an attribute's value: matched by its start and end.
ID_IN_VALUE = re.compile(r'\[([A-Za-z][\w-]*)="([^"]*)\{id\}([^"]*)"\]')

SYSTEM = (
    "You keep a browser extension working on LinkedIn. It finds things on LinkedIn's pages with CSS "
    "selectors, kept as named places. LinkedIn changed a page and some places now find nothing. You are "
    "given those places with their old selectors, and a sample of the page as it is now: its elements, "
    "indented by depth, with their attributes. Its words are LinkedIn's own, {{company}}-style values, or "
    'shapes like "Aa·5" standing for a word that was taken out. Suggest new CSS selectors for each place, '
    "finding the same kind of thing the old ones did. Prefer stable attributes (role, aria-label, "
    "componentkey, data-testid, data-view-name, data-test-*) and the page's structure over class names "
    'that look generated (such as "b9rkva"). Never use a shape ("Aa·5") or a {{...}} value in a selector. '
    "Each place says what kind of thing it finds: a selector finding something else (the card around a name, "
    "the list around the cards, the block around a button) is refused. "
    f"At most {NEW_PER_PLACE} selectors a place, each under {MAX_SELECTOR} characters, plain CSS only. "
    "Leave out a place you cannot find on the page.\n"
    'Answer with JSON only: {"fixes": {"<place>": ["selector", ...]}}.'
)


def soup_of(nodes: Sequence[CompanionSampleNode]) -> BeautifulSoup:
    """The sample rebuilt as a page (its elements nested by depth, under a body)."""
    soup = BeautifulSoup("", "html.parser")
    body = soup.new_tag("body")
    soup.append(body)
    stack: list[tuple[int, Tag]] = [(-1, body)]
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
    return soup


def allowed(selector: str) -> bool:
    """Whether the companion would take the selector (its own check)."""
    return (
        isinstance(selector, str)
        and bool(selector.strip())
        and len(selector) <= MAX_SELECTOR
        and not BAD.search(selector.replace("{id}", "0"))
        and "·" not in selector
        and "{{" not in selector
    )


def readable(selector: str) -> str:
    """The selector as it is tried on the sample: an attribute's {id} matched by what is around it."""

    def by_ends(m: re.Match[str]) -> str:
        name, start, end = m.group(1), m.group(2), m.group(3)
        return f'[{name}^="{start}"]' + (f'[{name}$="{end}"]' if end else "")

    return ID_IN_VALUE.sub(by_ends, selector).replace("{id}", "0")


def elements(soup: BeautifulSoup, selectors: Sequence[str]) -> list[Tag] | None:
    """The elements any of the selectors finds in the sample, in page order; None when one cannot be read."""
    seen: dict[int, Tag] = {}
    for s in selectors:
        try:
            for el in soup.select(readable(s)):
                seen.setdefault(id(el), el)
        except (soupsieve.SelectorSyntaxError, ValueError, NotImplementedError):
            return None
    return list(seen.values())


def found(soup: BeautifulSoup, selectors: Sequence[str]) -> int | None:
    """How many elements any of the selectors finds in the sample; None when one cannot be read."""
    got = elements(soup, selectors)
    return None if got is None else len(got)


def too_many(count: int, nodes: int) -> bool:
    """A list finding most of the page finds nothing in particular."""
    return count > max(10, min(200, nodes // 3))


def outline(nodes: Sequence[CompanionSampleNode]) -> str:
    """The sample as the AI reads it: one element a line, indented by depth (cut to MAX_PROMPT_SAMPLE)."""
    lines: list[str] = []
    size = 0
    for n in nodes:
        attrs = "".join(f' {k}="{v}"' if v != "" else f" {k}" for k, v in (n.attrs or {}).items())
        line = f"{'  ' * n.depth}<{n.tag}{attrs}>{' ' + n.text if n.text else ''}"
        size += len(line) + 1
        if size > MAX_PROMPT_SAMPLE:
            lines.append("… (the rest of the page left out)")
            break
        lines.append(line)
    return "\n".join(lines)


def prompt(read: str, missing: dict[str, list[str]], nodes: Sequence[CompanionSampleNode]) -> str:
    def place(key: str, sels: list[str]) -> str:
        what = kinds.says(key)
        return f"- {key}{f' ({what})' if what else ''}: {json.dumps(sels)}"

    places = "\n".join(place(key, sels) for key, sels in missing.items())
    return (
        f"The read: {read}\n\nPlaces that now find nothing, with their old selectors:\n{places}\n\n"
        f"The page now:\n{outline(nodes)}"
    )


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


def checked(
    soup: BeautifulSoup, nodes: int, key: str, old: list[str], suggested: Any, *, cards: Sequence[Tag] = ()
) -> tuple[list[str], list[Tag]] | None:
    """A place's new selectors (the suggested ones finding its kind of thing, then the old) and what they
    find, or None when the suggestion fails the check."""
    if not isinstance(suggested, list):
        return None
    new: list[str] = []
    for raw in suggested[:NEW_PER_PLACE]:
        if not isinstance(raw, str) or not allowed(raw.strip()):
            return None
        s = raw.strip()
        got = elements(soup, [s])
        if got is None:
            return None  # one the browser could not read: none of them
        if got and s not in new and s not in old and kinds.fits(key, got, old, cards):
            new.append(s)
    if not new:
        return None
    got = elements(soup, new) or []
    if not got or too_many(len(got), nodes) or not kinds.fits(key, got, old, cards):
        return None
    return (new + [s for s in old if s not in new])[:MAX_LIST], got


def run(payload: CompanionSuggestFixJob, deps: Deps) -> list[FollowUp]:
    soup = soup_of(payload.nodes)
    nodes = len(payload.nodes)
    old = {p.key: [s.root for s in p.selectors] for p in payload.places}
    now = {key: elements(soup, sels) for key, sels in old.items()}
    # A place finding nothing of its kind in the sample is gone (one the browser cannot read counts as gone
    # too); result cards are fixed first, so a name is checked to be in one.
    missing = {key: sels for key, sels in old.items() if not kinds.some_fit(key, now[key])}
    missing = dict(sorted(missing.items(), key=lambda kv: kinds.kind_of(kv[0]) != "card"))
    proposals: list[dict[str, Any]] = []
    error = model = None
    input_tokens = output_tokens = 0
    outcome = CompanionFixOutcome.nothing_missing
    if missing:
        outcome = CompanionFixOutcome.no_safe_fix
        try:
            ai = deps.provider(payload.ai)
            if ai is None:
                error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
            else:
                done = ai.complete(
                    SYSTEM, prompt(payload.read, missing, payload.nodes), max_tokens=MAX_TOKENS
                )
                model, input_tokens, output_tokens = done.model, done.input_tokens, done.output_tokens
                fixes = answer_of(done.text)
                for key, sels in missing.items():  # none of its kind found before
                    got = checked(soup, nodes, key, sels, fixes.get(key), cards=kinds.cards_for(key, now))
                    if got:
                        now[key] = got[1]  # a fixed card place: its names are checked to be in its cards
                        proposals.append(
                            {"key": key, "selectors": got[0], "foundBefore": 0, "foundAfter": len(got[1])}
                        )
        except ProviderError as exc:
            error = str(exc)
        except (ValueError, TypeError):  # JSONDecodeError is a ValueError
            error = "its answer could not be read"
        if error:
            outcome = CompanionFixOutcome.failed
        elif proposals:
            outcome = CompanionFixOutcome.proposed
    log.info(
        "companion fix suggested",
        extra={
            "fix_id": payload.fixId.root,
            "places": len(old),
            "missing": len(missing),
            "proposed": len(proposals),
            "ok": error is None,
        },
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.companion_fix_suggested,
            payload=CompanionFixSuggestedJob.model_validate(
                {
                    "fixId": payload.fixId,
                    "outcome": outcome,
                    "proposals": proposals,
                    "error": (error or "")[:500] or None,
                    "model": model,
                    "inputTokens": input_tokens,
                    "outputTokens": output_tokens,
                }
            ),
        )
    ]
