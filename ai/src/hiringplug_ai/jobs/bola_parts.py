"""Bola replies faster (1.243.0): while the AI writes a chat answer, its
first whole sentences go to Go at once (assistant.answer_part), so the chat
shows them and reads them aloud seconds before the answer is done; then a
few more each second. The whole answer still follows as before
(assistant.answered) and takes their place.

A part is only ever what the answer will start with: whole sentences and
whole lines, never Bola's offer lines (after the answer: they become
buttons) or what it looks up in HyPlug (in place of an answer, 1.301.0), and
nothing from a fenced block or a table on (the no-export guard reads those as
a whole, so they show with the whole answer)."""

from __future__ import annotations

import re
import time
from collections.abc import Callable

from . import bola_look_up
from .bola_actions import LINE, UNKNOWN

# After the first part, at most one a second: each is a job and a write.
PART_EVERY_SECONDS = 1.0

# Where a sentence ends, the next one begun ("Friday. Arif"): a full stop in
# "10.30" or the last word still being written is no end yet.
SENTENCE_END = re.compile(r"[.!?…][\"')\]]*(?=\s)")
# A line from which nothing more is shown: a fence, a table row, JSON (an
# object, or a list of objects, strings, numbers or lists; never a link like
# "[Dana Lim](…)"), an offer.
STOP = re.compile(r"^\s*(```|~~~|\||\{|\[\s*(?:[{\[\"\d-]|$))")
# A point's marker ("- ", "1. "): its dot ends no sentence.
MARKER = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+")
# A line being written that may yet turn out to be an offer or a look-up ("D", "- DO no…", "1. DO look…").
MAYBE_OFFER = re.compile(r"^[\s>*•`-]*(?:\d+[.)]\s*)?[*`]*(?:d|do|do\s.*)?$", re.IGNORECASE)


def shown(text: str) -> str:
    """What may show of an answer still being written: its whole lines and
    the whole sentences of the line being written, up to a fence, a table or
    an offer line."""
    lines = text.split("\n")
    done, writing = lines[:-1], lines[-1]
    kept: list[str] = []
    for line in done:
        if STOP.match(line) or LINE.match(line) or UNKNOWN.match(line) or bola_look_up.LINE.match(line):
            return "\n".join(kept).strip()
        kept.append(line)
    if not STOP.match(writing) and not MAYBE_OFFER.match(writing):
        marker = MARKER.match(writing)
        ends = [m for m in SENTENCE_END.finditer(writing) if not marker or m.start() >= marker.end()]
        if ends:
            kept.append(writing[: ends[-1].end()])
    return "\n".join(kept).strip()


class Parts:
    """Collects the text as it is written (add) and sends what may show
    (shown) when it has grown: the first sentence at once, then at most
    once every PART_EVERY_SECONDS."""

    def __init__(
        self,
        send: Callable[[str], None],
        clock: Callable[[], float] = time.monotonic,
        every: float = PART_EVERY_SECONDS,
        hold: Callable[[str], bool] = lambda part: False,  # not shown yet: "Let me check."
    ) -> None:
        self._send, self._clock, self._every, self._hold = send, clock, every, hold
        self._text: list[str] = []
        self._sent = ""
        self._at = 0.0

    def add(self, piece: str) -> None:
        self._text.append(piece)
        now = self._clock()
        if self._sent and now - self._at < self._every:
            return
        part = shown("".join(self._text))
        if len(part) <= len(self._sent) or self._hold(part):
            return
        self._sent, self._at = part, now
        self._send(part)
