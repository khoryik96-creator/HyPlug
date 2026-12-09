from __future__ import annotations

from dataclasses import dataclass, field

from hiringplug_ai.contracts import JobKind, LeadTitlesSuggestedJob, LeadTitlesSuggestJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, lead_titles
from hiringplug_ai.providers import Completion, ProviderError

SUGGESTION = "lts_01jbz6w0m0k8q9x2r3s4t5v6w7"


def job(**over: object) -> LeadTitlesSuggestJob:
    base: dict[str, object] = {
        "suggestionId": SUGGESTION,
        "targetRole": "Finance Manager",
        "titles": ["Senior Accountant", "Accounts Executive"],
        "skills": ["MFRS", "SAP FICO", "month-end closing"],
        "years": 9,
        "seniority": "senior",
        "places": ["Malaysia", "Singapore"],
    }
    base.update(over)
    return LeadTitlesSuggestJob.model_validate(base)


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


def answered(
    text: str, payload: LeadTitlesSuggestJob | None = None
) -> tuple[LeadTitlesSuggestedJob, FakeProvider]:
    ai = FakeProvider(Completion(text=text, model="deepseek-chat", input_tokens=150, output_tokens=40))
    out = lead_titles.run(payload or job(), deps(ai))
    assert len(out) == 1
    assert out[0].kind == JobKind.lead_titles_suggested
    assert out[0].queue == "core"
    got = out[0].payload
    assert isinstance(got, LeadTitlesSuggestedJob)
    return got, ai


def test_the_ai_suggests_titles_and_keywords() -> None:
    got, ai = answered(
        '```json\n{"titles": ["Finance Manager", "Senior Accountant", "finance manager",'
        ' "Financial Controller"], "keywords": ["MFRS", "SAP"]}\n```'
    )
    assert [t.root for t in got.titles] == ["Finance Manager", "Senior Accountant", "Financial Controller"]
    assert [k.root for k in got.keywords] == ["MFRS", "SAP"]
    assert got.error is None
    assert (got.model, got.inputTokens, got.outputTokens) == ("deepseek-chat", 150, 40)
    _, user = ai.calls[0]
    for said in (
        "Finance Manager",
        "Senior Accountant",
        "SAP FICO",
        "Years of work: 9",
        "senior",
        "Singapore",
    ):
        assert said in user


def test_only_the_cv_facts_are_sent() -> None:
    _, ai = answered(
        '{"titles": ["Accountant"], "keywords": []}',
        job(targetRole=None, skills=[], years=None, seniority=None),
    )
    _, user = ai.calls[0]
    assert user.splitlines() == [
        "Job titles on the CV: Senior Accountant; Accounts Executive",
        "Looking for ads in: Malaysia; Singapore",
    ]


def test_an_answer_that_is_not_json_is_a_failure() -> None:
    got, _ = answered("Finance Manager, Accountant")
    assert got.titles == []
    assert got.error == "its answer could not be read"


def test_wrong_shapes_and_long_texts_are_left_out() -> None:
    got, _ = answered(
        '{"titles": ["Accountant", 7, "' + "x" * 101 + '", "  Tax   Manager "], "keywords": "MFRS"}'
    )
    assert [t.root for t in got.titles] == ["Accountant", "Tax Manager"]
    assert got.keywords == []


def test_at_most_twelve_titles_go_back() -> None:
    many = ", ".join(f'"Title {i}"' for i in range(20))
    got, _ = answered('{"titles": [' + many + '], "keywords": []}')
    assert len(got.titles) == 12


def test_a_provider_failure_is_sent_back_as_the_error() -> None:
    ai = FakeProvider(ProviderError("the AI provider refused the key"))
    out = lead_titles.run(job(), deps(ai))
    got = out[0].payload
    assert isinstance(got, LeadTitlesSuggestedJob)
    assert got.error == "the AI provider refused the key"
    assert got.titles == []


def test_the_ai_switched_off_in_the_worker_is_said() -> None:
    out = lead_titles.run(job(), deps(None))
    got = out[0].payload
    assert isinstance(got, LeadTitlesSuggestedJob)
    assert got.error is not None
    assert "switched off" in got.error
