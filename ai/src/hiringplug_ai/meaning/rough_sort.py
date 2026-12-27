"""A rough sort of a call's notes, without the AI (1.195.0): when the AI is
off, has used its limit or fails, each sentence, as said, goes into the
section nearest in meaning (the meaning model on this server compares it
with the section's name and what it is about); what is near none goes to
"other". Nothing is reworded, added or left out, so the person checks it.

Numbers are placeholders (⟨1⟩, ⟨2⟩...) here and stay so: Go puts them back.
Never logs the words."""

from __future__ import annotations

import re
import threading
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from ..contracts import DictationSection
from .call_sections import CUES, SAID, WITH_A_NUMBER

# A sentence is put in a section only when it is at least this near in
# meaning (a cosine between what the section looks for and the sentence);
# below, it goes to "other" (small talk is near 0, an answer 0.2 or more).
NEAR_ENOUGH = 0.12
# A sentence this short ("Yes.", "One month.") is an answer: it goes where
# the question before it went.
ANSWER_WORDS = 3
# How much nearer a sentence is to a screening call field it names in words
# (call_sections.CUES): enough to settle a near tie between salary and notice,
# not to pull a sentence from a section it is clearly about, nor to lift
# small talk that names it to NEAR_ENOUGH ("Did you notice the weather?").
CUE = 0.08
# Longer stretches (a speech model that wrote no full stops) are read in
# pieces of about this many characters, cut between words.
LONGEST = 300
# How many calls the meaning model reads at once. A call takes it about three
# seconds of a processor, and a provider that fails leaves all that wait on it
# to a rough sort together: the rest wait their turn, or the words of the
# calls still being recorded would.
AT_ONCE = 2
_turn = threading.BoundedSemaphore(AT_ONCE)


class Embed(Protocol):
    """The meaning model's embed: query, the texts are what is searched for."""

    def __call__(self, texts: Sequence[str], *, query: bool = False) -> np.ndarray: ...


_ENDS = re.compile(r"(?<=[.!?。！？])\s+|(?<=[。！？])|\n+")
_PLACEHOLDER = re.compile(r"⟨\d+⟩")
_WORDS = re.compile(r"[^\w]+")


@dataclass(frozen=True)
class Sorted:
    sections: dict[str, str]  # key: its sentences, as said, a line each (only those with any)
    other: str


def sentences(text: str) -> list[str]:
    """The text's sentences (and lines), as written, in order; a long one
    without full stops in pieces cut between words."""
    out: list[str] = []
    for said in _ENDS.split(text):
        part = said.strip()
        while len(part) > LONGEST:
            cut = _cut(part)
            out.append(part[:cut].strip())
            part = part[cut:].strip()
        if part:
            out.append(part)
    return out


def _cut(text: str) -> int:
    """Where to cut a long stretch: after a comma near the limit, else between
    words, else (a script written without spaces) at the limit, never inside a
    number's placeholder, which Go would not find to put the number back."""
    for mark in (", ", "; "):
        at = text.rfind(mark, LONGEST // 2, LONGEST)
        if at > 0:
            return at + 1  # the comma stays with the words before it
    at = text.rfind(" ", LONGEST // 2, LONGEST)
    if at > 0:
        return at
    for placeholder in _PLACEHOLDER.finditer(text, 0, LONGEST + 8):
        if placeholder.start() < LONGEST < placeholder.end():
            return placeholder.start() or placeholder.end()
    return LONGEST


def anchors(section: DictationSection) -> list[str]:
    """What a sentence is compared with for a section: its name with what it
    is about (the company's description), and, for the app's own sections,
    things people say about it (call_sections.py)."""
    said = (section.description or "").strip()
    return [f"{section.label}. {said}" if said else section.label, *SAID.get(section.key, ())]


def readable(sentence: str) -> str:
    """A sentence as the meaning model reads it: a placeholder as a number."""
    return _PLACEHOLDER.sub("a number", sentence)


def cues(said: Sequence[str], sections: Sequence[DictationSection]) -> np.ndarray:
    """How much each sentence is nudged towards each section: CUE for a
    screening call field it names in words (call_sections.CUES; a salary's
    only with a number in the sentence), else nothing."""
    out = np.zeros((len(said), len(sections)), dtype=np.float32)
    for k, sentence in enumerate(said):
        words = f" {_WORDS.sub(' ', sentence.lower())} "
        numbered = bool(_PLACEHOLDER.search(sentence))
        for i, section in enumerate(sections):
            if section.key in WITH_A_NUMBER and not numbered:
                continue
            if any(f" {cue} " in words for cue in CUES.get(section.key, ())):
                out[k, i] = CUE
    return out


def nearest(
    sentence_vectors: np.ndarray,
    anchor_vectors: np.ndarray,
    owners: Sequence[int],
    nudge: np.ndarray | None = None,
) -> list[tuple[int, float]]:
    """Each sentence's nearest section (the owner of its nearest anchor, with
    the sentence's nudge towards it, cues) and how near (a cosine: the vectors
    are unit length)."""
    if len(sentence_vectors) == 0 or len(anchor_vectors) == 0:
        return [(-1, 0.0)] * len(sentence_vectors)
    near = sentence_vectors @ anchor_vectors.T
    count = max(owners) + 1
    per = np.full((len(sentence_vectors), count), -1.0, dtype=np.float32)
    for i in range(count):
        mine = [j for j, owner in enumerate(owners) if owner == i]
        if mine:
            per[:, i] = near[:, mine].max(axis=1)
    if nudge is not None:
        per[:, : nudge.shape[1]] += nudge
    best = per.argmax(axis=1)
    return [(int(i), float(per[k, i])) for k, i in enumerate(best)]


def assign(said: Sequence[str], near: Sequence[tuple[int, float]]) -> list[int]:
    """Where each sentence goes (a section's index, or -1 for other): the
    nearest section when near enough; a short answer, or one near none, after
    a question goes where the question went."""
    out: list[int] = []
    for k, (best, how) in enumerate(near):
        place = best if how >= NEAR_ENOUGH else -1
        asked = k > 0 and said[k - 1].rstrip().endswith(("?", "？")) and out[k - 1] >= 0
        if asked and (place < 0 or len(said[k].split()) <= ANSWER_WORDS):
            place = out[k - 1]
        out.append(place)
    return out


def rough_sort(text: str, sections: Sequence[DictationSection], embed: Embed) -> Sorted:
    """The text's sentences, as said, each in its nearest section (or other)."""
    said = sentences(text)
    if not said:
        return Sorted(sections={}, other="")
    read: list[str] = []
    owners: list[int] = []
    for i, section in enumerate(sections):
        for anchor in anchors(section):
            read.append(anchor)
            owners.append(i)
    with _turn:
        looked_for = embed(read, query=True)  # what each section looks for, as a search
        vectors = embed([readable(s) for s in said])
    places = assign(said, nearest(vectors, looked_for, owners, cues(said, sections)))
    boxes: dict[str, list[str]] = {}
    other: list[str] = []
    for sentence, place in zip(said, places, strict=True):
        if place >= 0:
            boxes.setdefault(sections[place].key, []).append(sentence)
        else:
            other.append(sentence)
    return Sorted(
        sections={s.key: "\n".join(boxes[s.key]) for s in sections if s.key in boxes},
        other="\n".join(other),
    )
