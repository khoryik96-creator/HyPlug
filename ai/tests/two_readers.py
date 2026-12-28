"""What the two readers of a recorded call answer, for the tests of putting
them together (dictation/mixed.py)."""

from __future__ import annotations

import re
from dataclasses import dataclass

from hiringplug_ai.dictation.mixed import LATE_SECONDS, Named, heard_by_both, with_malay_and_chinese
from hiringplug_ai.dictation.mixed_words import Tokens, text_of

CHINESE = re.compile(r"[\u3400-\u9fff]")


@dataclass
class Said:
    """A reader's answer: a token a word (or Chinese character)."""

    text: str
    tokens: list[str]
    timestamps: list[float]
    logprobs: list[float]


def said(words: str, likely: float = -0.2, *, start: float = 0.0, every: float = 0.4) -> Said:
    """Words said one after another; "word@2.4" begins then, "word~-0.9" was that likely."""
    tokens, times, ps = [], [], []
    at = start
    for word in words.split():
        text, *marks = re.split(r"(?=[@~])", word)
        when = next((m[1:] for m in marks if m[0] == "@"), "")
        p = next((m[1:] for m in marks if m[0] == "~"), "")
        at = float(when) if when else at
        parts = list(text) if CHINESE.search(text) else [text]
        for n, part in enumerate(parts):
            tokens.append(part if n or CHINESE.search(part) else f" {part}")
            times.append(round(at, 2))
            ps.append(float(p) if p else likely)
            at += every
    return Said("".join(tokens).strip(), tokens, times, ps)


def heard(words: str, likely: float = -0.2) -> Said:
    """The Malaysian reader's answer, as late as it gives its words."""
    answer = said(words, likely)
    answer.timestamps = [at + LATE_SECONDS for at in answer.timestamps]
    return answer


def mixed(english: Tokens, malaysian: Tokens, names: Named | None = None) -> str:
    """The text the two make together."""
    return text_of(with_malay_and_chinese(*heard_by_both(english, malaysian, names)))
