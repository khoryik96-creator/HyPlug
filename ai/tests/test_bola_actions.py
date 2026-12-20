from __future__ import annotations

import datetime as dt

from hiringplug_ai.contracts import AssistantActionKind, AssistantAskJob
from hiringplug_ai.jobs import assistant_ask, bola_actions
from hiringplug_ai.providers import Completion

from .test_assistant import ANSWER_ID, FakeProvider, deps, result


def chat(question: str) -> AssistantAskJob:
    return AssistantAskJob.model_validate(
        {
            "answerId": ANSWER_ID,
            "kind": "question",
            "subjectType": "chat",
            "question": question,
            "sections": [],
        }
    )


def test_bola_offers_a_note_a_reminder_and_a_move_on_lines_of_their_own() -> None:
    text, offers = bola_actions.split(
        "Candidate 2 passed the first round: I can note it and move them on.\n"
        "DO note | Candidate 2 | Passed the first interview; strong on IFRS.\n"
        "- DO remind | Candidate 3 | 2026-12-24 | Chase for documents\n"
        "do move | Candidate 2 | Interview | Finance Manager\n"
        "DO move | Candidate 4 | Offer |"
    )
    assert text == "Candidate 2 passed the first round: I can note it and move them on."
    assert [(o.kind, o.label, o.text, o.due, o.stage, o.job) for o in offers] == [
        (
            AssistantActionKind.note,
            "Candidate 2",
            "Passed the first interview; strong on IFRS.",
            None,
            None,
            None,
        ),
        (AssistantActionKind.remind, "Candidate 3", "Chase for documents", dt.date(2026, 12, 24), None, None),
        (AssistantActionKind.move, "Candidate 2", "", None, "Interview", "Finance Manager"),
    ], "at most three"


def test_an_offer_that_is_not_well_formed_is_left_out() -> None:
    text, offers = bola_actions.split(
        "Done.\n"
        "DO note | Dana Lim | named, not labelled\n"
        "DO note | Candidate 1 |\n"
        "DO remind | Candidate 1 | next Friday | no real day\n"
        "DO remind | Candidate 1 | 2026-12-24 |\n"
        "DO move | Candidate 1 |  | Finance Manager\n"
        "DO email | Candidate 1 | not an offer Bola makes"
    )
    assert offers == []
    assert text == "Done.\nDO email | Candidate 1 | not an offer Bola makes"


def test_an_answer_of_offers_alone_still_says_something() -> None:
    text, offers = bola_actions.split("DO note | Candidate 1 | Prefers calls after 6pm.")
    assert text == "I can do this for you:"
    assert len(offers) == 1


def test_a_chat_answers_offers_go_to_go_and_never_stay_in_its_text() -> None:
    ai = FakeProvider(
        Completion(
            text="I can note that for Candidate 1.\nDO note | Candidate 1 | Prefers calls after 6pm.",
            model="m",
            input_tokens=10,
            output_tokens=5,
        )
    )
    out = result(assistant_ask.run(chat("Note that Dana prefers calls after 6pm"), deps(ai)))
    assert out.answer == "I can note that for Candidate 1."
    assert out.actions is not None
    [offer] = out.actions
    assert (offer.kind, offer.label, offer.text) == (
        AssistantActionKind.note,
        "Candidate 1",
        "Prefers calls after 6pm.",
    )
    [(system, _user)] = ai.calls
    assert "DO note | Candidate 2 |" in system
    assert "does nothing until the recruiter presses it" in system
    assert "never say it is" in system


def test_other_answers_offer_nothing() -> None:
    ai = FakeProvider(
        Completion(
            text="A strong fit.\nDO note | Candidate 1 | x", model="m", input_tokens=1, output_tokens=1
        )
    )
    job = AssistantAskJob.model_validate(
        {"answerId": ANSWER_ID, "kind": "question", "question": "Fit?", "sections": []}
    )
    out = result(assistant_ask.run(job, deps(ai)))
    assert out.actions is None
    assert out.answer == "A strong fit.\nDO note | Candidate 1 | x", "only Bola's chat makes offers"
