"""A sort's notes while the AI still writes them (1.291.0): every whole line
so far goes to Go at once (dictation.sort_part), about one part a second, so
the boxes fill from the first seconds on instead of all together at the end.
The whole answer follows as before (dictation.sorted), checked as before, and
takes the place of every part.

A part is read by the reader of whole answers (dictation_sort_answer.py),
from the answer's JSON cut after its last whole line, with the brackets still
open closed. A line with a code nobody gave is left out: a figure the AI mixed
up is never shown."""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Sequence

from ..contracts import DictationSection, DictationSortedText
from .dictation_sort_answer import placed, read
from .dictation_sort_figures import Hidden

# A part is a job and a write, and the page asks once a second. The first one is looked for more often.
PART_EVERY_SECONDS = 0.8
FIRST_EVERY_SECONDS = 0.2

# The answer's JSON in tokens: a string (its end missing while it is being written), or a mark.
_TOKEN = re.compile(r'"(?:[^"\\]|\\.)*+(?P<end>"?)|[{}\[\]:,]', re.DOTALL)
# In a string: an escape, or a line's end (escaped, or a line broken as it is: answers.JSON reads both).
_BREAK = re.compile(r"(?P<line>\\n|\n)|\\.", re.DOTALL)

Send = Callable[[list[DictationSortedText], str | None], None]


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
    """Collects an answer's text as it is written (add) and sends its whole
    lines, in their sections, whenever there are more of them."""

    def __init__(
        self,
        send: Send,
        sections: Sequence[DictationSection],
        hidden: Hidden,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._send, self._sections, self._hidden, self._clock = send, sections, hidden, clock
        self._text: list[str] = []
        self._sent = 0  # characters
        self._next = 0.0

    def add(self, piece: str) -> None:
        self._text.append(piece)
        now = self._clock()
        if now >= self._next:
            self._tell()
            self._next = now + (PART_EVERY_SECONDS if self._sent else FIRST_EVERY_SECONDS)

    def again(self) -> None:
        """The answer is all there, but the AI is asked once more: its lines
        are all shown meanwhile, and the next answer is read from its start."""
        self._tell()
        self._text, self._sent, self._next = [], 0, 0.0

    def _tell(self) -> None:
        boxes, other = self._so_far()
        length = sum(len(box.text) for box in boxes) + len(other or "")
        if length > self._sent:
            self._sent = length
            self._send(boxes, other)

    def _so_far(self) -> tuple[list[DictationSortedText], str | None]:
        try:
            boxes, other = placed(read(whole_lines("".join(self._text))), self._sections)
        except (ValueError, RecursionError):  # no whole line yet, or not as asked
            return [], None
        shown = [DictationSortedText(key=box.key, text=self._figures_back(box.text)) for box in boxes]
        return [box for box in shown if box.text], self._figures_back(other or "") or None

    def _figures_back(self, text: str) -> str:
        """Go's placeholders in place of the codes, without a line that has a code nobody gave."""
        lines = (self._hidden.back(line) for line in text.splitlines())
        return "\n".join(line for line in lines if line.strip() and not self._hidden.fit(line).lost)
