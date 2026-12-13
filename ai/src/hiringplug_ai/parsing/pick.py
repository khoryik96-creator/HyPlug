"""Picking a field's value among the reader's own (parsing/choice.py).

With the rules alone, the first one ("first one wins"). With learned
weights for the field (learned/model.py), the likeliest by them, and how
likely it is right (the reading's confidence). Never a value the rules did
not list: every one is quoted from the CV, and the Go side checks each
quote again. The pass that makes a work authorization is given only when
the likeliest is more likely the candidate's than not (a pass named in a
duty is none of theirs). Each field's choices are kept (`seen`) for the
training run to turn into numbers (learned/examples.py).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from .choice import Choice
from .layout import Line

if TYPE_CHECKING:  # learned/ reads with parsing/: imported when weights are used, not before
    from ..learned.model import Learned


@dataclass
class Seen:
    choices: list[Choice]
    context: dict[str, str]


@dataclass
class Picker:
    lines: Sequence[Line]
    learned: Learned | None = None
    file_name: str | None = None
    confidence: dict[str, float] = field(default_factory=dict)
    seen: dict[str, Seen] = field(default_factory=dict)
    picked: dict[str, tuple[str, str] | None] = field(default_factory=dict)  # by field, set by the reader

    def __call__(self, name: str, choices: list[Choice], **context: str | None) -> tuple[str, str] | None:
        ctx = {k: v for k, v in {"file": self.file_name, **context}.items() if v}
        self.seen[name] = Seen(choices, ctx)
        weights = self.learned.fields.get(name) if self.learned else None
        if not choices:
            return None
        if weights is None:
            return choices[0].found
        from ..learned.features import MAY_BE_NONE, vector  # noqa: PLC0415 (learned/ imports parsing/)

        chances = weights.chances([vector(name, i, choices, self.lines, ctx) for i in range(len(choices))])
        best = int(chances.argmax())  # the first of equals: the rules' order breaks ties
        if name in MAY_BE_NONE and chances[best] < 0.5:
            return None
        self.confidence[name] = round(float(chances[best]), 4)
        return choices[best].found
