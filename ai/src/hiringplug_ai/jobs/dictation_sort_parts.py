"""A sort's notes while the AI still writes them (1.291.0): every whole line
so far goes to Go at once (dictation.sort_part), about one part a second, so
the boxes fill from the first seconds on instead of all together at the end.
The whole answer follows as before (dictation.sorted), checked as before, and
takes the place of every part.

A part is read by the reader of whole answers (dictation_sort_answer.py),
from the answer's JSON cut after its last whole line, with the brackets still
open closed. A line with a code nobody gave is left out: a figure the AI mixed
up is never shown. The answers a call's notes are asked for at the same moment
(dictation_sort_shares.py) are shown together, each in its own boxes."""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Callable, Sequence

from ..contracts import DictationSection, DictationSortedText
from .dictation_sort_answer import MAX_TEXT, placed, read
from .dictation_sort_figures import Hidden

# A part is a job and a write, and the page asks once a second. The first one is looked for more often.
PART_EVERY_SECONDS = 0.8
FIRST_EVERY_SECONDS = 0.2

# The answer's JSON in tokens: a string (its end missing while it is being written), or a mark.
_TOKEN = re.compile(r'"(?:[^"\\]|\\.)*+(?P<end>"?)|[{}\[\]:,]', re.DOTALL)
# In a string: an escape, or a line's end (escaped, or a line broken as it is: answers.JSON reads both).
_BREAK = re.compile(r"(?P<line>\\n|\n)|\\.", re.DOTALL)

Send = Callable[[list[DictationSortedText], str | None], None]
OTHER = ""  # what answers no section, among the sections' keys (one of them is never empty)


def whole_lines(text: str) -> str:
    """An answer still being written as JSON again: cut after its last whole
    line (or value) and closed there; "" while it has none."""
    start = text.find("{")
    if start < 0:
        return ""
    open_: list[str] = []  # what closes each bracket still open
    cut, closing = start, ""
    before = ""  # the bracket, colon or comma last read
    for token in _TOKEN.finditer(text, start):
        mark = token[0][0]
        if mark == '"':
            # After a colon, or in a list, it is a value; any other string is a key.
            if before == ":" or (before in ("[", ",") and open_[-1:] == ["]"]):
                ends = [] if token["end"] else [m.start() for m in _BREAK.finditer(token[0]) if m["line"]]
                if token["end"]:
                    cut, closing = token.end(), "".join(reversed(open_))
                elif ends:
                    cut, closing = token.start() + ends[-1], '"' + "".join(reversed(open_))
            continue
        before = mark
        if mark in "{[":
            open_.append("}" if mark == "{" else "]")
        elif mark in "}]":
            open_.pop()
            cut, closing = token.end(), "".join(reversed(open_))
            if not open_:
                break
    return text[start:cut] + closing


class Parts:
    """Collects the text of the answers as they are written (add) and sends
    their whole lines, in their sections, whenever there are more of them."""

    def __init__(
        self,
        send: Send,
        sections: Sequence[DictationSection],
        hidden: Hidden,
        clock: Callable[[], float] = time.monotonic,
        answers: int = 1,
    ) -> None:
        self._send, self._sections, self._hidden, self._clock = send, sections, hidden, clock
        self._texts: list[list[str]] = [[] for _ in range(answers)]
        # The most each answer has shown: one asked once more shows no less meanwhile.
        self._shown: list[dict[str, str]] = [{} for _ in range(answers)]
        self._sent = 0  # characters
        self._next = 0.0
        self._lock = threading.Lock()  # each answer comes on a thread of its own

    def add(self, piece: str, answer: int = 0) -> None:
        with self._lock:
            self._texts[answer].append(piece)
            now = self._clock()
            if now >= self._next:
                self._tell()
                self._next = now + (PART_EVERY_SECONDS if self._sent else FIRST_EVERY_SECONDS)

    def again(self, answer: int = 0) -> None:
        """This answer is all there, but the AI is asked once more: its lines
        are all shown meanwhile, and the next one is read from its start."""
        with self._lock:
            self._tell()
            self._texts[answer], self._next = [], 0.0

    def _tell(self) -> None:
        for answer, text in enumerate(self._texts):
            now = self._so_far("".join(text))
            if _length(now) > _length(self._shown[answer]):
                self._shown[answer] = now
        length = sum(map(_length, self._shown))
        if length > self._sent:
            self._sent = length
            texts = {
                key: "\n".join(shown[key] for shown in self._shown if key in shown)[:MAX_TEXT]
                for key in [*(s.key for s in self._sections), OTHER]
            }
            other = texts.pop(OTHER) or None
            self._send([DictationSortedText(key=k, text=text) for k, text in texts.items() if text], other)

    def _so_far(self, answer: str) -> dict[str, str]:
        """The whole lines of an answer, by the key of their section."""
        try:
            boxes, other = placed(read(whole_lines(answer)), self._sections)
        except (ValueError, RecursionError):  # no whole line yet, or not as asked
            return {}
        texts = [*((box.key, box.text) for box in boxes), (OTHER, other or "")]
        shown = {key: self._figures_back(text) for key, text in texts}
        return {key: text for key, text in shown.items() if text}

    def _figures_back(self, text: str) -> str:
        """Go's placeholders in place of the codes, without a line that has a code nobody gave."""
        lines = (self._hidden.back(line) for line in text.splitlines())
        return "\n".join(line for line in lines if line.strip() and not self._hidden.fit(line).lost)


def _length(shown: dict[str, str]) -> int:
    return sum(map(len, shown.values()))
