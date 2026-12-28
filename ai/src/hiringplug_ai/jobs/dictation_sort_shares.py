"""A recorded call's notes, asked for in shares at the same moment (1.292.0).

One answer for all the boxes took the AI 9 to 27 seconds, nearly all of it
writing. Now each of about four questions writes some of the boxes, its share,
and the last line is there in about a third of the time. Every question has
the whole call, so what was corrected later in it is known to all.

shares() cuts any list of sections, a company's own too, by how much is said
about each. In a question the call stands first and the share last: what is
the same in all of them is read once by a provider that remembers how a prompt
began. together() makes one set of notes of the answers again."""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from ..contracts import DictationSection, DictationSortedText
from .dictation_sort_answer import MAX_TEXT
from .dictation_sort_figures import words_of

SHORT = 2500  # characters: the notes of a call this short are there as soon from one answer

# How much is said about a section, in hundredths of a call's notes (measured on made-up calls).
SAID = {
    "rfl": 8,
    "lf": 10,
    "interest": 20,
    "interviews": 20,
    "feedback": 5,
    "next_steps": 14,
    "needs": 28,
    "how_they_hire": 11,
    "challenges": 10,
    "terms": 17,
    "decision": 8,
    "timing": 11,
    "notice_period": 8,
}
SAID_ELSE = 12  # a section of the company's own
SHARE = 34  # the most one share takes, so a call's notes are about four
MOST_SHARES = 6

# Pay is noted by one: what is their pay now and what they ask for is told apart by who sees both.
PAY = ("current_salary", "expected_salary", "notice_period")
SAID_OF_PAY = 29

# What answers no section is a little in most calls, but more than half of the notes of a screening call:
# there it is written in pieces, by these names, two of them beside the section they go with.
OTHER, SAID_OF_OTHER = "other", 8
OTHER_IS = "what matters and answers none of the sections above"
BESIDE = {"rfl": "their_jobs", "lf": "their_life"}
ALL_ELSE = "all_else"
# The app's own forms, their sections said more fully than on the page: one person who writes all the
# notes puts a point somewhere, several each took it for another's (how many rounds of interviews), and
# the interview for the job of an update call itself was noted under "interviews", with those elsewhere.
NEXT = "what either side is to do, by when; days and times that suit or do not; how to keep in touch"
CLIENT = {
    "needs": "for each role how many, why it is open, where, the level, what they must have or need not "
    "have, its pay, hours and team",
    "how_they_hire": "who looks for people now, what came of it and what it costs",
    "challenges": "what makes it hard to find or keep people, and how they manage meanwhile",
    "terms": "the fee, the guarantee, invoices, what is exclusive, whom to leave alone",
    "decision": "who decides on what, who signs, the rounds of interviews and who is in them",
    "timing": "when each must start, what hurries or holds it up, how long their steps take, closed days",
    "next_steps": NEXT,
}
UPDATE = {
    "interest": "in the job this call is about: how much, what draws them and what holds them back",
    "interviews": "at other companies only",
    "feedback": "on the interview for the job this call is about: who was there, what was asked and "
    "answered, what they liked or worry about, what the client said of them",
    "next_steps": NEXT,
}
PIECES = {
    "their_jobs": "the job they have and those before it: what the companies do, the team and who reports "
    "to whom, scope, hours, systems and tools, products, clients, targets and what they achieved; their "
    "education, certificates, licences and languages; who may be asked for a reference",
    "their_life": "home and the way to work, family, health, papers, and interviews and offers at other "
    "companies",
    ALL_ELSE: "the job on offer as it was described, whether they want it and may be put forward for it, "
    "days and times for a call or an interview, what either side is to do next, and whatever else matters "
    "and answers none of the sections above",
}
SAID_OF_PIECE = {"their_jobs": 25, "their_life": 18, ALL_ELSE: 20}

HOW = (
    "Several people write the notes of this call at the same moment, each for some of the sections, and "
    "the notes are put together. You know the whole call: before you note a name, a number, a day or a "
    "condition, look whether it is corrected or changed later in it, and note what holds in the end, in "
    "every reason, plan and thing to do that rests on it too. A plan, an offer or a wish is noted as one, "
    "never as done. "
    "When it is not certain who said something, leave out who. A point goes by what it is about, not by "
    "where in the call it came up."
)


@dataclass(frozen=True)
class Share:
    """What one question writes: some sections, and what of "other" (it, or a piece of it by its name)."""

    sections: tuple[str, ...] = ()
    other: tuple[str, ...] = ()

    def __add__(self, more: Share) -> Share:
        return Share(self.sections + more.sections, self.other + more.other)


def shares(text: str, sections: Sequence[DictationSection]) -> list[Share]:
    """Who writes what of a call's notes; one for all of them when the call is short."""
    pieces = _pieces([s.key for s in sections])
    most = max(SHARE, sum(much for _, much in pieces) / (MOST_SHARES - 1))
    out: list[Share] = []
    room = 0.0
    for share, much in pieces:
        if out and (len(text) <= SHORT or much <= room):
            out[-1] += share
            room -= much
        else:
            out.append(share)
            room = most - much
    return out


def _pieces(keys: Sequence[str]) -> list[tuple[Share, int]]:
    """What can be given to one or another, in the order it is, each with how much there is to write."""
    pay = tuple(key for key in keys if key in PAY)
    if pay == ("notice_period",):  # who may not see salaries: too little to be alone
        pay = ()
    apart = _other_apart(keys)
    out: list[tuple[Share, int]] = []
    for key in keys:
        if key not in pay:
            out.append((Share((key,)), SAID.get(key, SAID_ELSE)))
        if apart and key in BESIDE:
            out.append((Share(other=(BESIDE[key],)), SAID_OF_PIECE[BESIDE[key]]))
    if apart:
        placed = {name for share, _ in out for name in share.other}
        out += [(Share(other=(name,)), SAID_OF_PIECE[name]) for name in PIECES if name not in placed]
    else:
        out.append((Share(other=(OTHER,)), SAID_OF_OTHER))
    return [*out, (Share(pay), SAID_OF_PAY)] if pay else out


def _other_apart(keys: Sequence[str]) -> bool:
    return not BESIDE.keys().isdisjoint(keys) and PIECES.keys().isdisjoint(keys)


def question(text: str, sections: Sequence[DictationSection], share: Share, room: int) -> str:
    """What is asked for one share; the same for all of them up to its last lines."""
    apart = _other_apart([s.key for s in sections])
    more = next((form for form in (CLIENT, UPDATE) if form.keys() <= {s.key for s in sections}), {})
    labels = [(s.key, f"{s.label} ({more[s.key]})" if s.key in more else s.label) for s in sections]
    named = [*labels, *(PIECES.items() if apart else [(OTHER, OTHER_IS)])]
    names = [*share.sections, *share.other]
    # A section of the company's own may be called "other" too: it stands among the sections.
    boxes = [*share.sections, *(name for name in share.other if name != OTHER)]
    shape = ", ".join(f'"{name}": "<text>"' for name in boxes)
    lines = [
        "The call:",
        text,
        "",
        "Sections (key: what it is about):",
        *(f"- {name}: {what}" for name, what in named),
        "",
        HOW + (" The other person is the client's, not a candidate." if more is CLIENT else ""),
        "",
        f"You write for {' and '.join(f'"{name}"' for name in names)} only: everything the call has on that, "
        "however small. Leave out what belongs to another section, even when it was said in the same "
        "breath or is told again: it is noted there, which you need not say. When you are not sure that it "
        "does, note it: twice does no harm, not at all does. No section's name in a line.",
    ]
    if not {OTHER, ALL_ELSE}.isdisjoint(share.other):
        lines.append(
            "What answers none of the sections is noted by nobody but you: go through the call from its "
            f'start to its end for "{share.other[-1]}".'
        )
    lines.append(f"Room: your notes at most about {room:,} characters.")
    lines.append(
        f'Answer with {{"sections": {{{shape}}}, "other": "{"<text>" if OTHER in share.other else ""}"}}.'
    )
    return "\n".join(lines)


Texts = tuple[Sequence[DictationSortedText], str | None]  # the sections' and what answers none


def together(answers: Iterable[tuple[Share, Texts]], sections: Sequence[DictationSection]) -> Texts:
    """One set of notes of the shares' answers. A line under "other", and one a share wrote for a section
    that is another's, is kept only when nobody else has noted what it says."""
    boxes: dict[str, list[str]] = {s.key: [] for s in sections}
    others: list[list[str]] = []
    astray: list[tuple[str | None, str]] = []  # the section's key, None: other
    for share, (texts, their_other) in answers:
        for box in texts:
            lines = box.text.splitlines()
            if box.key in share.sections:
                boxes[box.key] += lines
            else:
                astray += [(box.key, line) for line in lines]
        if share.other:
            others.append((their_other or "").splitlines())
        else:
            astray += [(None, line) for line in (their_other or "").splitlines()]
    said = _Said()
    for lines in boxes.values():
        said.add(lines)
    kept: list[list[str]] = []
    for lines in others:
        new = [line for line in lines if not said.has(line)]  # not to its own: one answer says it once
        said.add(new)
        kept.append(new)
    for number, lines in enumerate(kept):  # one's line may stand in a fuller one of those after it
        later = _Said()
        for more in kept[number + 1 :]:
            later.add(more)
        kept[number] = [line for line in lines if not later.has(line)]
    rest = [line for lines in kept for line in lines]
    for key, line in astray:
        if not said.has(line):
            said.add([line])
            (rest if key is None else boxes[key]).append(line)
    done = {key: _text(lines) for key, lines in boxes.items()}
    return [DictationSortedText(key=k, text=text) for k, text in done.items() if text], _text(rest) or None


def _text(lines: list[str]) -> str:
    return "\n".join(lines).strip()[:MAX_TEXT]


_FIGURE = re.compile(r"⟨[0-9]+⟩|[0-9]+")
_WORD = re.compile(r"[^\W\d_][\w'&-]*")
_NAME = re.compile(r"(?<=[\w,;:)] )[A-Z][\w'&-]+")
_NOT = re.compile(
    r"\b(?:no|not|never|without|cannot|none|tak|tidak|bukan)\b|n't\b|[不没沒无無]", re.IGNORECASE
)
FEW = 3  # words: too few to tell whether a line says what another does
NEAREST = 3  # what one line says may stand in more than one


class _Said:
    """What the lines noted so far say."""

    def __init__(self) -> None:
        self._as_written: set[str] = set()
        self._lines: list[tuple[set[str], set[str]]] = []

    def add(self, lines: Iterable[str]) -> None:
        for line in lines:
            self._as_written.add(_bare(line))
            self._lines.append(
                (words_of(line), _marks(line) | {_plain(word) for word in _WORD.findall(line)})
            )

    def has(self, line: str) -> bool:
        """Whether a line says nothing new: it was written before, or its every figure, name and "not", and
        three of four of its words, stand in the lines nearest to it."""
        if _bare(line) in self._as_written:
            return True
        words = words_of(line)
        if len(words) < FEW:
            return False
        have: set[str] = set()
        known: set[str] = set()
        for its_words, its_marks in sorted(self._lines, key=lambda noted: -len(words & noted[0]))[:NEAREST]:
            if 3 * len(words & its_words) >= len(words):
                have |= its_words
                known |= its_marks
        return _marks(line) <= known and 4 * len(words & have) >= 3 * len(words)


def _bare(line: str) -> str:
    """A line without its dash and its full stop."""
    return line.strip(" \t-*•.;").casefold()


def _marks(line: str) -> set[str]:
    """What one line may not say for another: its figures, its names, and whether it says "not"."""
    names = {_plain(name) for name in _NAME.findall(line)}
    return {*_FIGURE.findall(line), *names, *(["not"] if _NOT.search(line.replace("\u2019", "'")) else [])}


def _plain(word: str) -> str:
    return word.lower().removesuffix("'s")
