"""Bola beside the CV editor (1.268.0): its answers are text ready to paste."""

from __future__ import annotations

from pathlib import Path

from hiringplug_ai.contracts import AssistantAskJob
from hiringplug_ai.jobs import assistant_ask, bola_editing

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
