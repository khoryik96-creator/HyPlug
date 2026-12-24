"""The JSON object in an AI's answer, read the same way for every job (1.261.10).

Asked for JSON only, an AI still puts words or a code fence around it, breaks
a line inside a value, and now and then closes it with a bracket too many,
sometimes with more keys after that
(`{"sections": {...}, "other": "..."}, "sections_note": ""}`). What it says is
clear all the same, so it is read; each job used to throw such an answer away.

What is not clear is not guessed: an object cut off, never closed or broken
inside is an error, so nobody gets half a CV or half a score as if it were
all. So is an answer closed in its middle, given in two halves, or given twice
in different words, and one whose bracket too many may have closed an inner
part early: the rest of that part then stands where no job looks for it.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterator, Sequence
from typing import Any

# Reads the object starting there: what it says, and where it ends.
Decode = Callable[[str, int], tuple[dict[str, Any], int]]

# Not strict: a line break written as it is inside a value is a line break.
JSON = json.JSONDecoder(strict=False)

# Where an object starts; other brackets are words ("{company}", "{...}").
OBJECT = re.compile(r'\{(?=\s*["}])')

# An object that goes on after its end, for a bracket too many: a comma and a
# quote, or a key with its value. A quoted word in a sentence is neither.
GOES_ON = re.compile(
    r'[\s}\]]*(?:,[\s,}\]]*(?=")|(?="(?:[^"\\]|\\.)*"\s*:\s*(?:["\[{\d-]|true|false|null)))', re.DOTALL
)
# It was closed in the middle of a list, which goes on after it, or cut off at a comma.
_IN_A_LIST = re.compile(r"[\s}\]]*,(?:[\s,}\]]*[\[{]|\s*\Z)")
# More brackets or keys after the keys read on: the bracket too many closed an
# inner part, and what was read on is a part of that one.
_NOT_THE_END = re.compile(r"\s*[}\],]")


class UnreadableAnswerError(ValueError):
    """The AI's answer is not the JSON object asked for, or not all of it."""


def read_object(text: str, *keys: str, decode: Decode | None = None) -> dict[str, Any]:
    """The answer's object, whatever stands before and after it.

    `keys` are all the names its job asked for, first the one it is known by:
    one that no object inside it has, so that a part of a broken answer is
    never taken for the answer. The text's first object is the answer with any
    of them, and with none when no other has that one: for the job to look at.
    A job with a `decode` of its own keeps what stands under any other name."""
    first, known_by = text.find("{"), keys[0] if keys else None
    read = decode or JSON.raw_decode
    answer: dict[str, Any] | None = None
    begin = end = 0
    for start, until, got in _objects(text, read):
        if start == first or known_by in got:
            answer, begin, end = got, start, until
            if any(key in got for key in keys):
                break
    if answer is None:
        raise UnreadableAnswerError("no whole JSON object in the answer")
    spilled = decode is None and _spilled(answer, keys)
    more = GOES_ON.match(text, end)
    if more:  # read on, as if the bracket too many were not there
        at = more.end() - 1
        try:
            rest, end = read(text[:at] + "{" + text[at + 1 :], at)
        except (ValueError, RecursionError) as exc:
            raise UnreadableAnswerError("the answer goes on after its end, and is broken there") from exc
        answer = {**rest, **answer}  # what it said before its end stands
    left = text[end:]
    for start, until, got in _objects(text, read):
        if start >= end and got == answer:  # said again in the same words
            left = left.replace(text[start:until], "")
    names = "|".join(map(re.escape, keys))
    if (
        _IN_A_LIST.match(left)
        or (more and _NOT_THE_END.match(left))
        or re.search(rf'[{{,]\s*"(?:{names})"\s*:', left)
    ):
        raise UnreadableAnswerError("a part of the answer stands after its end")
    if any(name and name not in answer for name in re.findall(rf'"({names})"\s*:', text[:begin])):
        raise UnreadableAnswerError("a part of the answer stands before its start")
    if spilled and (more or left.count("}") > left.count("{")):
        raise UnreadableAnswerError("a bracket too many may have closed an inner part early")
    return answer


def _spilled(answer: dict[str, Any], keys: Sequence[str]) -> bool:
    """Whether the answer says something under a name nobody asked for after an
    inner part, as the rest of that part does when it was closed too early (in
    a list, a bracket too many breaks the answer)."""
    inner = False
    for name, value in answer.items():
        says = bool(value.strip()) if isinstance(value, str) else value not in (None, [], {})
        if inner and says and name not in keys:
            return True
        inner = inner or isinstance(value, dict)
    return False


def _objects(text: str, decode: Decode) -> Iterator[tuple[int, int, dict[str, Any]]]:
    """Each object in the text that can be read whole: where it starts, where
    it ends and what it says. After a broken one, the next is looked for from
    the place where it broke."""
    at = 0
    while start := OBJECT.search(text, at):
        try:
            got, at = decode(text, start.start())
        except (ValueError, RecursionError) as exc:
            at = max(getattr(exc, "pos", 0), start.end())
        else:
            yield start.start(), at, got
