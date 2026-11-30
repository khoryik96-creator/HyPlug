"""talent.write_search: say who you want, and the AI writes the search (a
boolean and the filters), choosing from the company's own lists only."""

from __future__ import annotations

from dataclasses import dataclass, field

from hiringplug_ai.contracts import JobKind, TalentSearchWrittenJob, TalentWriteSearchJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, talent_write_search
from hiringplug_ai.providers import Completion, ProviderError

WRITING = "tsw_01jbz6w0m0k8q9x2r3s4t5v6w7"
SAID = (
    "finance manager or head of finance, ACCA or CPA, manufacturing, in KL, not from audit firms, "
    + "1 month notice"
)


def job() -> TalentWriteSearchJob:
    return TalentWriteSearchJob.model_validate(
        {
            "writingId": WRITING,
            "said": SAID,
            "options": {"certifications": ["ACCA", "CPA"], "industry": ["Manufacturing"], "skills": []},
        }
    )


@dataclass
class FakeProvider:
    reply: Completion | ProviderError
    calls: list[tuple[str, str]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return self.reply


def deps(ai: FakeProvider | None) -> Deps:
    return Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)


def answer(followups: list) -> TalentSearchWrittenJob:  # type: ignore[type-arg]
    ((f,),) = (followups,)
    assert f.kind == JobKind.talent_search_written
    assert f.queue == "core"
    out: TalentSearchWrittenJob = f.payload
    return out


def test_what_was_said_becomes_a_boolean_and_filters_from_the_lists_given() -> None:
    reply = (
        '```json\n{"boolean": "(\\"finance manager\\" OR \\"head of finance\\") NOT audit", '
        '"filters": {"certifications": ["ACCA", "CPA"], "industry": ["Manufacturing"], '
        '"location": "Kuala Lumpur", "noticeMaxDays": 30, "availability": "looking", '
        '"skills": [1, "x' + "y" * 200 + '"]}}\n```'
    )
    ai = FakeProvider(Completion(text=reply, model="m", input_tokens=50, output_tokens=40))
    got = answer(talent_write_search.run(job(), deps(ai)))
    assert got.error is None
    assert got.boolean == '("finance manager" OR "head of finance") NOT audit'
    assert [c.root for c in got.filters.certifications or []] == ["ACCA", "CPA"]
    assert got.filters.location == "Kuala Lumpur"
    assert got.filters.noticeMaxDays == 30
    assert got.filters.availability is None, "not a list: left out"
    assert got.filters.skills is None, "nothing the answer can take"
    ((system, user),) = ai.calls
    assert "only values from the lists given" in system
    assert "never write a salary" in system
    assert user.startswith("Said:\n" + SAID)
    assert "certifications: ACCA; CPA" in user
    assert "skills: (none)" in user


def test_an_answer_that_cannot_be_read_says_so() -> None:
    said = Completion(text="I would search for finance people.", model="m", input_tokens=5, output_tokens=5)
    ai = FakeProvider(said)
    got = answer(talent_write_search.run(job(), deps(ai)))
    assert got.error == "its answer could not be read"
    assert got.boolean is None


def test_without_the_ai_it_says_so() -> None:
    got = answer(talent_write_search.run(job(), deps(None)))
    assert got.error is not None
    assert "switched off" in got.error
