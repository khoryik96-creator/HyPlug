from __future__ import annotations

import datetime as dt

from hiringplug_ai.contracts import AssistantActionKind, AssistantAskJob
from hiringplug_ai.jobs import assistant_ask, bola_actions
from hiringplug_ai.providers import Completion

from .test_assistant import ANSWER_ID, FakeProvider, deps, result

DESK = {"title": "The recruiter's HyPlug: their Today list", "text": "Today is Mon 21 Dec 2026."}
PAGE = {"title": "The page the recruiter has open", "text": "Address: www.linkedin.com/in/…"}


def chat(question: str, sections: list[dict[str, str]] | None = None) -> AssistantAskJob:
    return AssistantAskJob.model_validate(
        {
            "answerId": ANSWER_ID,
            "kind": "question",
            "subjectType": "chat",
            "question": question,
            "sections": [DESK] if sections is None else sections,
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
    assert text == "Done.", "an offer of a kind Bola never makes is not shown either (1.241.0)"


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


def test_beside_a_page_bola_offers_nothing_it_has_no_date_for_a_reminder_and_no_cards() -> None:
    # The companion's Read page sends the page without HyPlug's desk, so no "Today is": a reminder's
    # day could not be worked out, and the companion shows the chat as text.
    ai = FakeProvider(
        Completion(
            text="They lead finance.\nDO remind | Candidate 1 | 2024-12-24 | Call",
            model="m",
            input_tokens=1,
            output_tokens=1,
        )
    )
    out = result(assistant_ask.run(chat("Remind me to call Candidate 1 on Friday", [PAGE]), deps(ai)))
    assert out.actions is None
    assert out.answer == "They lead finance.\nDO remind | Candidate 1 | 2024-12-24 | Call"
    [(system, _user)] = ai.calls
    assert system == assistant_ask.SYSTEM_PAGE_CHAT
    assert "DO note |" not in system
    assert DESK["title"] == bola_actions.DESK_TITLE, "Go's assistant.DeskTitle"


def test_bola_never_offers_a_move_to_offer_or_placed() -> None:
    assert "never a move to Offer or Placed" in " ".join(bola_actions.OFFERS.split())


def test_bola_offers_the_recruiter_a_reminder_of_their_own_with_or_without_a_time() -> None:
    # The owner: "remind me in 3 days / on Thursday / next week to talk about X" (1.234.0).
    text, offers = bola_actions.split(
        "I can set that up for you.\n"
        "DO remind me | 2026-12-24 | 15:00 | Talk to the team about the Q1 plan\n"
        "DO remind_me | 2026-12-28 | | Call Northwind Trading Sdn Bhd about the renewal\n"
        "DO remind me | 2026-12-29 | 9.30 | Review the shortlist\n"
        "DO remind me | Thursday | | No day it can read\n"
    )
    assert text == "I can set that up for you."
    assert {o.kind for o in offers} == {AssistantActionKind.remind_me}
    assert {o.label for o in offers} == {""}
    assert [(o.due, o.at, o.text) for o in offers] == [
        (dt.date(2026, 12, 24), "15:00", "Talk to the team about the Q1 plan"),
        (dt.date(2026, 12, 28), None, "Call Northwind Trading Sdn Bhd about the renewal"),
        (dt.date(2026, 12, 29), "09:30", "Review the shortlist"),
    ]


def test_a_reminder_of_their_own_needs_words_and_its_title_is_kept_short() -> None:
    long = "DO remind me | 2026-12-24 | " + "x" * 300
    _, offers = bola_actions.split("DO remind me | 2026-12-24 | 15:00 |\n" + long)
    assert len(offers) == 1
    assert offers[0].at is None
    assert len(offers[0].text) == 200


def test_bola_is_told_how_to_offer_a_reminder_of_their_own_and_work_out_its_day() -> None:
    assert "DO remind me | 2026-12-24 | 15:00 |" in assistant_ask.SYSTEM_CHAT
    assert '"on Thursday" the coming Thursday' in assistant_ask.SYSTEM_CHAT
    assert "DO remind me" not in assistant_ask.SYSTEM_PAGE_CHAT, "never beside a page: no date there"


def test_a_reminder_said_on_a_twelve_hour_clock_keeps_its_time_and_never_its_words() -> None:
    # A smaller model may write "3pm" for the time: the time is kept, never folded into the words.
    _, offers = bola_actions.split(
        "DO remind me | 2026-12-24 | 3pm | Talk to the team\n"
        "DO remind me | 2026-12-24 | 12:30 a.m. | Send the shortlist\n"
        "DO remind me | 2026-12-24 | 9.15 PM | Call the client\n"
    )
    assert [(o.at, o.text) for o in offers] == [
        ("15:00", "Talk to the team"),
        ("00:30", "Send the shortlist"),
        ("21:15", "Call the client"),
    ]
    _, more = bola_actions.split("DO remind me | 2026-12-24 | 25:00 | Review the job ad")
    # A time it cannot read: the whole day.
    assert [(o.at, o.text) for o in more] == [(None, "Review the job ad")]


def test_a_reminder_about_a_candidate_keeps_its_time_of_day() -> None:
    # "Remind me on Thursday at 3pm to chase Arif for his documents": the 3pm was lost (1.253.11).
    _, offers = bola_actions.split(
        "DO remind | Candidate 2 | 2026-12-24 | 15:00 | Chase for documents\n"
        "DO remind | Candidate 1 | 2026-12-28 | | Call about the offer\n"
        "DO remind | Candidate 3 | 2026-12-29 | 9.30 am | Ask for referees | two of them"
    )
    assert {o.kind for o in offers} == {AssistantActionKind.remind}
    assert [(o.label, o.due, o.at, o.text) for o in offers] == [
        ("Candidate 2", dt.date(2026, 12, 24), "15:00", "Chase for documents"),
        ("Candidate 1", dt.date(2026, 12, 28), None, "Call about the offer"),
        ("Candidate 3", dt.date(2026, 12, 29), "09:30", "Ask for referees | two of them"),
    ]
    # A line without a time, as before, a time it cannot read (the whole day), and a time without words.
    _, more = bola_actions.split(
        "DO remind | Candidate 2 | 2026-12-24 | Chase for documents\n"
        "DO remind | Candidate 2 | 2026-12-24 | 25:00 | Review the CV\n"
        "DO remind | Candidate 2 | 2026-12-24 | 15:00 |"
    )
    assert [(o.at, o.text) for o in more] == [(None, "Chase for documents"), (None, "Review the CV")]


def test_bola_is_told_a_candidates_reminder_takes_a_time_and_goes_on_the_calendar_by_itself() -> None:
    words = " ".join(assistant_ask.SYSTEM_CHAT.split())
    assert "DO remind | Candidate 2 | 2026-12-24 | 15:00 |" in words
    assert "In either reminder give the time of day (24-hour) only when they said one" in words
    assert "HyPlug puts every reminder on their calendar too, so one line is enough" in words


def test_a_reminder_of_their_own_without_its_me_is_still_offered() -> None:
    _, offers = bola_actions.split(
        "DO remind | 2026-12-24 | 15:00 | Call the bank\n"
        "DO remind | Candidate 2 | 2026-12-24 | Chase the referee"
    )
    assert [(o.kind, o.label, o.at, o.text) for o in offers] == [
        (AssistantActionKind.remind_me, "", "15:00", "Call the bank"),
        (AssistantActionKind.remind, "Candidate 2", None, "Chase the referee"),
    ]


def test_bola_is_never_told_to_offer_for_candidates_alone() -> None:
    # The rule about labels is for candidates' offers: a remind me line names no one.
    words = " ".join(bola_actions.OFFERS.split())
    assert "Offer only for candidates" not in words
    assert "a remind me line names no one" in words


def test_an_offer_of_any_other_kind_is_never_shown_or_offered() -> None:
    # Bola never exports (1.241.0): no export, download or file offer, not even as text.
    assert bola_actions.split("Sure.\nDO export | all | csv\nDO download | Candidate 2") == ("Sure.", [])
    text, offers = bola_actions.split("Sure.\nDO export | all | csv\nDO note | Candidate 2 | x")
    assert text == "Sure."
    assert [o.kind for o in offers] == [AssistantActionKind.note]
    assert "There is no export, download or file offer" in " ".join(bola_actions.OFFERS.split())
