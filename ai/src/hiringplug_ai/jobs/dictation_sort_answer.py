"""The AI's answer to dictation.sort, every line it wrote kept (1.261.10).

Losing a line of a recruiter's notes is worse than finding it in the wrong
box. So what stands where nobody asked for it is kept: "other" written inside
"sections", a section given as a list of points, a section of the AI's own, a
key written twice, a point that lost its key (`"other": "- a", "- b"`), more
after the end. It goes in the box it stands in when that is clear, else in
"other".

Numbers are placeholders still, and Go checks them in "other" as in a section
(Restore, sort_domain.go). A bare number is not one: the AI made it up, so it
alone is left out, as before."""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from typing import Any

from ..contracts import DictationSection, DictationSortedText
from ..providers.answers import GOES_ON, JSON, OBJECT, read_object

MAX_TEXT = 100000  # characters a box may have (the contract's most): longer than any answer

_OTHER = ""  # the box for what answers no section (a section's key is never empty)
_GAP = re.compile(r"[\s,]*")
_COLON = re.compile(r"\s*:\s*")
_BREAK = re.compile(r"\s*<br\s*/?>\s*", re.IGNORECASE)  # how the AI now and then ends a line


def read(text: str) -> dict[str, Any]:
    """The answer's object. A key with more than one value has them in a list:
    one written twice, or one followed by points that lost theirs."""
    return read_object(text, "sections", "other", decode=_decode)


def _decode(text: str, start: int, *, inside: bool = False) -> tuple[dict[str, Any], int]:
    """The object starting there with what follows it, and where that ends
    (json's own keeps only the last value of a key, and stops at a point
    without one)."""
    said: dict[str, list[Any]] = {}
    key, at = "", start + 1
    while True:
        gap = _GAP.match(text, at)
        at = gap.end() if gap else at
        if text.startswith("}", at):
            at += 1
            # A bracket too many, or another object: read on.
            more = None if inside else GOES_ON.match(text, at) or OBJECT.search(text, at)
            if more is None:
                return {k: v[0] if len(v) == 1 else v for k, v in said.items()}, at
            at = more.end()
            continue
        if not text.startswith('"', at):
            raise json.JSONDecodeError("Expecting a key", text, at)
        value, at = JSON.raw_decode(text, at)
        if colon := _COLON.match(text, at):
            if value.startswith("- "):  # a point standing as a key
                said.setdefault(key, []).append(value)
            else:
                key = value
            at = colon.end()
            nested = text.startswith("{", at)
            value, at = _decode(text, at, inside=True) if nested else JSON.raw_decode(text, at)
        said.setdefault(key, []).append(value)


def placed(
    answer: dict[str, Any], sections: Sequence[DictationSection]
) -> tuple[list[DictationSortedText], str | None]:
    """Every text of the answer in its box: the section it names (by its key,
    its label or the label's short name, "NP (notice period)"), in the AI's
    order, and "other"."""
    keys = {s.key for s in sections}
    names = {
        _plain(name): s.key
        for s in reversed(sections)
        for name in (s.label, s.label.partition("(")[0], s.key)
    }
    boxes: dict[str, list[str]] = {}

    def box_of(name: str, around: str) -> str:
        if name in keys:
            return name
        plain = _plain(name)
        return _OTHER if plain == "other" else names.get(plain, around) if plain else around

    def put(value: Any, box: str) -> None:
        if isinstance(value, dict):
            for name, inside in value.items():
                home = box_of(name, box)
                # A name of the AI's own is a heading: kept only when it has a
                # number itself, or a yes or no under it says nothing alone.
                if home == box and ("⟨" in name or isinstance(inside, bool)):
                    put(name, home)
                put(inside, home)
        elif isinstance(value, list):
            for one in value:
                put(one, box)
        elif isinstance(value, str | bool):
            line = _BREAK.sub("\n", value if isinstance(value, str) else json.dumps(value)).strip()
            if line and line not in boxes.setdefault(box, []):
                boxes[box].append(line)

    put(answer.get("other"), _OTHER)  # its own first, then what had no box
    put({name: value for name, value in answer.items() if name != "other"}, _OTHER)
    texts = {box: "\n".join(lines)[:MAX_TEXT] for box, lines in boxes.items()}
    other = texts.pop(_OTHER, None)
    return [DictationSortedText(key=key, text=text) for key, text in texts.items()], other


def _plain(name: str) -> str:
    """A name's letters and digits: "Current salary" is current_salary."""
    return re.sub(r"[\W_]+", "", name).casefold()
