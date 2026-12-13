"""Reading the same CV text again never pays the AI twice: its answers are given back."""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from hiringplug_ai.contracts import DocumentCvParsedJob, DocumentParseCvJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, parse_cv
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
