"""The AI's answers about a CV's text, given back when the same text is read again.

Go keeps every answer a reading used, with the fingerprint of the text it
read, and sends them with the next reading of that same text (a newer
reader, "Read again"). A question asked again word for word is answered from
them, costing nothing; only a question never asked before goes to the AI,
and only when Go allows it (useAi). Each answer is known by the fingerprint
of its question (the instructions, the prompt and the answer's size), so a
changed question (another industry list, more of the CV) is asked anew.
Where it may not be asked (a CV that came with an import, the allowance used
up) or gets no answer, what the AI answered about this text before stands
(earlier): it was paid for, and is lost to the CV otherwise.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field

from ..contracts import AiAnswer
from ..cvstudio import answer_json
from ..providers import Completion, Provider, ProviderError

MAX_ANSWERS = 20  # as the contract allows
MAX_ANSWER_CHARS = 40000

NO_AI = "the AI is not asked anything new for this reading"


def question_key(system: str, user: str, max_tokens: int) -> str:
    """The question's fingerprint: what was asked, word for word."""
    return hashlib.sha256(f"{max_tokens}\x00{system}\x00{user}".encode()).hexdigest()


@dataclass
class Answers:
    """A provider that answers from the answers kept, and asks `ai` (when
    there is one) only what they do not answer. `used` is every answer this
    reading took, to be kept for the next."""

    kept: dict[str, str]
    ai: Provider | None = None
    used: dict[str, str] = field(default_factory=dict)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        key = question_key(system, user, max_tokens)
        if key in self.kept:
            self.used[key] = self.kept[key]
            return Completion(text=self.kept[key], model="kept", input_tokens=0, output_tokens=0)
        if self.ai is None:
            raise ProviderError(NO_AI)
        done = self.ai.complete(system, user, max_tokens=max_tokens)
        if "\x00" not in done.text and len(done.text) <= MAX_ANSWER_CHARS:
            self.used[key] = done.text
        return done

    def has(self, system: str, user: str, max_tokens: int) -> bool:
        """Whether this question's answer is kept (asking it costs nothing)."""
        return question_key(system, user, max_tokens) in self.kept

    def earlier(self, *parts: str) -> Completion | None:
        """The last answer kept that has one of these parts, whatever the
        question was word for word then (None: there is none)."""
        for key, text in reversed(self.kept.items()):
            if any(part in (answer_json(text, *parts) or {}) for part in parts):
                self.used[key] = text
                return Completion(text=text, model="kept", input_tokens=0, output_tokens=0)
        return None

    def to_keep(self) -> list[AiAnswer] | None:
        """The answers this reading used, as Go keeps them (None: none)."""
        if not self.used:
            return None
        return [AiAnswer(key=k, text=t) for k, t in list(self.used.items())[:MAX_ANSWERS]]


def earlier(ai: Provider, *parts: str) -> Completion | None:
    """Answers.earlier, of whatever answers a reading's questions."""
    return ai.earlier(*parts) if isinstance(ai, Answers) else None


def kept_from(answers: list[AiAnswer] | None) -> dict[str, str]:
    return {a.key: a.text for a in answers or []}
