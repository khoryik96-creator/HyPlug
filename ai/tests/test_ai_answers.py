"""Reading the same CV text again never pays the AI twice: its answers are given back."""

from __future__ import annotations

import dataclasses
import json
from dataclasses import dataclass, field

from hiringplug_ai.contracts import (
    DocumentCvParsedJob,
    DocumentParseCvJob,
    JobadderCvReadDoneJob,
    JobadderCvReadJob,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, cv_history, jobadder_cv, parse_cv
from hiringplug_ai.jobs.ai_answers import Answers, question_key
from hiringplug_ai.providers import Completion, ProviderError

THIN_CV = "Profile\nI keep the books at Contoh Sdn Bhd as a Senior Accountant.\nReach me: siti@example.com\n"
DOC = "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"


@dataclass
class CountingAI:
    calls: list[str] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append(user)
        reply = {
            "jobs": [
                {"company": "Contoh Sdn Bhd", "title": "Senior Accountant", "dates": None, "current": True}
            ],
            "industry": None,
            "fullName": {"value": "Siti", "quote": "siti"},
        }
        return Completion(text=json.dumps(reply), model="m", input_tokens=400, output_tokens=60)


def read(payload: dict[str, object], ai: CountingAI) -> DocumentCvParsedJob:
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    [out] = parse_cv.run(DocumentParseCvJob.model_validate(payload), deps)
    return DocumentCvParsedJob.model_validate(out.payload.model_dump(mode="json"))


def test_the_same_text_read_again_asks_the_ai_nothing() -> None:
    first_ai = CountingAI()
    payload: dict[str, object] = {"documentId": DOC, "text": THIN_CV, "aiText": THIN_CV, "useAi": True}
    first = read(payload, first_ai)
    assert len(first_ai.calls) == 2, "the work history, then the fill"
    assert first.aiTokens == 920
    assert first.aiAnswers is not None
    assert len(first.aiAnswers) == 2, "every answer is sent back to be kept"

    answers = [a.model_dump() for a in first.aiAnswers]
    again_ai = CountingAI()
    again = read(payload | {"aiAnswers": answers}, again_ai)
    assert again_ai.calls == [], "asked word for word before: answered from what was kept"
    assert again.aiTokens == 0, "nothing paid"
    assert again.profile == first.profile, "the same reading"
    assert again.aiAnswers is not None
    assert {a.key for a in again.aiAnswers} == {a.key for a in first.aiAnswers}, "kept for the next time"

    used_up = CountingAI()
    no_allowance = read(payload | {"aiAnswers": answers, "useAi": False}, used_up)
    assert used_up.calls == [], "the allowance used up: nothing new is asked"
    assert no_allowance.profile == first.profile, "what the AI answered before still serves"


def test_another_text_is_asked_anew() -> None:
    first = read({"documentId": DOC, "text": THIN_CV, "aiText": THIN_CV, "useAi": True}, CountingAI())
    assert first.aiAnswers is not None
    answers = [a.model_dump() for a in first.aiAnswers]
    changed = THIN_CV + "Since 2019.\n"
    ai = CountingAI()
    read({"documentId": DOC, "text": changed, "aiText": changed, "useAi": True, "aiAnswers": answers}, ai)
    assert len(ai.calls) == 2, "another question: asked"


def test_without_the_ai_a_question_not_kept_is_not_asked() -> None:
    kept = Answers({question_key("s", "u", 10): "kept answer"})
    assert kept.complete("s", "u", max_tokens=10).text == "kept answer"
    try:
        kept.complete("s", "other", max_tokens=10)
    except ProviderError:
        pass
    else:
        raise AssertionError("nothing new may be asked without the AI")
    assert [a.text for a in kept.to_keep() or []] == ["kept answer"], "only what was used is kept"


WORK = {
    "jobs": [{"company": "Contoh Sdn Bhd", "title": "Senior Accountant", "dates": None, "current": True}],
    "industry": "Accounting",
}
MORE = {
    "fullName": {"value": "Siti", "quote": "siti"},
    "currentTitle": {"value": "Senior Accountant", "quote": "Senior Accountant"},
}


@dataclass
class TwoQuestionsAI:
    """Answers the work history question and the fill each its own way, or fails."""

    down: bool = False
    calls: list[str] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append(system)
        if self.down:
            raise ProviderError("down")
        reply = WORK if system == cv_history.SYSTEM else MORE
        return Completion(text=json.dumps(reply), model="m", input_tokens=400, output_tokens=60)


def test_a_changed_question_does_not_lose_what_was_paid_for() -> None:
    """A resume the AI read in the archive, its person brought in once the
    industry list had changed: the work history question is another one word
    for word, and nothing new may be asked, but its answer still stands."""
    chosen = TwoQuestionsAI()
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=chosen)
    asked: dict[str, object] = {
        "personId": "jap_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "runKey": "RUN-1",
        "text": THIN_CV,
        "aiText": THIN_CV,
        "useAi": True,
        "industries": ["Accounting"],
    }
    covered = dataclasses.replace(deps, cv_budget=lambda person, run, tokens: True)
    [out] = jobadder_cv.run_read(JobadderCvReadJob.model_validate(asked), covered)
    archive = JobadderCvReadDoneJob.model_validate(out.payload.model_dump(mode="json"))
    assert archive.profile is not None
    assert archive.profile.experience, "the AI found the job"
    assert len(chosen.calls) == 2, "the work history, then the fill"
    answers = [a.model_dump() for a in archive.aiAnswers or []]
    assert len(answers) == 2

    changed: dict[str, object] = {
        "documentId": DOC,
        "text": THIN_CV,
        "aiText": THIN_CV,
        "industries": ["Accounting", "Banking"],
        "aiAnswers": answers,
    }
    for why, use_ai, ai in (
        ("an import's CV asks nothing new", False, TwoQuestionsAI()),
        ("the AI gives no answer", True, TwoQuestionsAI(down=True)),
    ):
        deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
        [out] = parse_cv.run(DocumentParseCvJob.model_validate(changed | {"useAi": use_ai}), deps)
        got = DocumentCvParsedJob.model_validate(out.payload.model_dump(mode="json"))
        assert len(ai.calls) == int(use_ai), why
        assert got.profile == archive.profile, why
        assert got.aiTokens == 0, why
        assert [a.model_dump() for a in got.aiAnswers or []] == answers, f"{why}: both still kept"

    ai = TwoQuestionsAI()
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    parse_cv.run(DocumentParseCvJob.model_validate(changed | {"useAi": True}), deps)
    assert ai.calls == [cv_history.SYSTEM], "where the AI may be asked, a changed question is asked anew"


def test_a_kept_answer_with_a_bracket_too_many_still_stands() -> None:
    said = json.dumps({"contacts": {"fullName": "Siti"}, **WORK})
    asked: dict[str, object] = {"documentId": DOC, "text": THIN_CV, "aiText": THIN_CV, "useAi": False}
    clear, one_more = (
        read(asked | {"aiAnswers": [{"key": "0" * 64, "text": text}]}, CountingAI()).profile
        for text in (said, said + "}")
    )
    assert clear is not None
    assert clear.experience, "the job the AI found then"
    assert one_more == clear
