"""Bola beside the CV editor (1.268.0): its answers are text ready to paste."""

from __future__ import annotations

from pathlib import Path

from hiringplug_ai.contracts import AssistantAskJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, assistant_ask, assistant_catch_up, bola_editing
from hiringplug_ai.providers import Completion

GO = Path(__file__).parents[2] / "backend/internal/modules/assistant/bola_editing.go"


def ask(*titles: str) -> AssistantAskJob:
    return AssistantAskJob.model_validate(
        {
            "answerId": "ask_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "kind": "question",
            "subjectType": "chat",
            "question": "Make the summary shorter",
            "sections": [{"title": t, "text": "Profile summary: Payroll specialist."} for t in titles],
        }
    )


def test_only_a_question_beside_the_editor_gets_the_writing_rules() -> None:
    beside = assistant_ask.system_for(ask("Your Today list", bola_editing.TITLE))
    assert beside.endswith(bola_editing.RULE)
    assert beside.startswith(assistant_ask.system_for(ask("Your Today list"))), "Bola's own rules stay"
    assert bola_editing.RULE not in assistant_ask.system_for(ask("Your Today list"))


def test_with_the_call_notes_too_it_still_writes_for_the_cv() -> None:
    """ "Use my call notes" beside the editor brings the notes, not a catch-up's four parts (1.270.1)."""
    system = assistant_ask.system_for(ask(bola_editing.TITLE, assistant_catch_up.CHAT_TITLE))
    assert system.endswith(bola_editing.RULE)
    assert assistant_catch_up.CHAT_RULE not in system


def test_a_long_part_comes_back_whole() -> None:
    """A question holds 4,000 characters of the CV: translated, more than a chat answer's room (1.270.1)."""
    given: list[int] = []

    class Model:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            given.append(max_tokens)
            return Completion(text="Menguruskan gaji.", model="m", input_tokens=9, output_tokens=5)

    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=Model())
    for titles in ((bola_editing.TITLE,), ("Your Today list",)):
        assistant_ask.run(ask(*titles), deps)
    assert given == [bola_editing.MAX_TOKENS, assistant_ask.MAX_ANSWER_TOKENS]
    assert "comes back whole, every bullet point and fact" in " ".join(bola_editing.RULE.split())


def test_the_title_is_the_one_hyplug_sends() -> None:
    assert f'const EditingTitle = "{bola_editing.TITLE}"' in GO.read_text(encoding="utf-8")


def test_the_rules_keep_to_the_facts_and_to_text_ready_to_paste() -> None:
    rule = " ".join(bola_editing.RULE.split())
    for said in (
        "the finished text only, ready to paste",
        "the length rule above does not apply",
        "Never add an employer, a job title, a date, a skill",
        'leave "[amount removed]" where it stands',
    ):
        assert said in rule
