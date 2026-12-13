"""One value the reader could give a field, with where and how it was found.

Each field's rules list every value they could give, in their own order
(`tier`, then the line): the first is the rules' choice ("first one wins").
The learned scorer (learned/) may pick another of them, never a value the
list does not have: every one is quoted from the CV. `clues` are numbers
the rules found on the way (a label before it, overlap with the email's
name...), never words.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Choice:
    value: str
    quote: str
    line: int  # its line's index in the CV's lines
    tier: int = 0  # the rules' order: lower first
    clues: dict[str, float] = field(default_factory=dict)

    @property
    def found(self) -> tuple[str, str]:
        return self.value, self.quote


def ordered(choices: list[Choice]) -> list[Choice]:
    """In the rules' order: by tier, then as found (stable)."""
    return sorted(choices, key=lambda c: c.tier)


def first(choices: list[Choice]) -> tuple[str, str] | None:
    """The rules' choice."""
    return choices[0].found if choices else None
