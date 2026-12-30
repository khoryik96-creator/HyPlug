"""Bola looks things up in HyPlug (1.301.0): the AI writes what it needs in
place of an answer, HyPlug reads it and asks again with what it found."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai.contracts import (
    AssistantAnsweredJob,
    AssistantAnswerPartJob,
    AssistantAskJob,
    AssistantLookUpJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, assistant_ask, assistant_catch_up, bola_look_up
from hiringplug_ai.providers import Completion
from hiringplug_ai.providers.stream import OnText
from hiringplug_ai.queue import FollowUp

GO = Path(__file__).resolve().parents[2] / "backend" / "internal" / "modules" / "assistant"
LIST = "Today is Wednesday 30 December 2026.\ncontacts | company: NAME = the people at a client"
CONTACTS = "contacts | company: Northwind Trading"


def ask(
    look_ups: int | None = 2,
    question: str = "how many contacts do we have at Northwind?",
    **more: Any,
) -> AssistantAskJob:
    sections = [{"title": "The recruiter's HyPlug: their Today list", "text": "Nothing today."}]
    if look_ups is not None:
        sections.append({"title": bola_look_up.TITLE, "text": LIST})
    return AssistantAskJob.model_validate(
        {
            "answerId": "ask_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "kind": "question",
            "subjectType": "chat",
            "question": question,
            "sections": sections + more.pop("found", []),
            "lookUps": look_ups,
            **more,
        }
    )


class Writer:
    """A made-up AI that writes its reply word by word."""

    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.system = self.user = ""

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.system, self.user = system, user
        return Completion(text=self.reply, model="m", input_tokens=900, output_tokens=40)

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        for piece in re.findall(r"\S+\s*|\s+", self.reply):
            on_text(piece)
        return self.complete(system, user, max_tokens=max_tokens)


def run(payload: AssistantAskJob, reply: str) -> tuple[FollowUp, list[str], Writer]:
    """What the job sends back, the first sentences shown meanwhile, and the AI."""
    told: list[FollowUp] = []
    ai = Writer(reply)
    deps = Deps(
        download=lambda u, n: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        ai=ai,
        tell=told.append,
    )
    [back] = assistant_ask.run(payload, deps)
    shown = [AssistantAnswerPartJob.model_validate(f.payload.model_dump(mode="json")).answer for f in told]
    return back, shown, ai


def test_what_the_ai_needs_goes_to_hyplug_in_place_of_an_answer() -> None:
    payload = ask()
    reply = f"DO look up | {CONTACTS}\nDO look up | client | company: Northwind Trading"
    back, shown, ai = run(payload, reply)
    assert (back.queue, back.kind) == ("core", JobKind.assistant_look_up)
    job = AssistantLookUpJob.model_validate(back.payload.model_dump(mode="json"))
    assert [line.root for line in job.lines] == [CONTACTS, "client | company: Northwind Trading"]
    assert (job.inputTokens, job.outputTokens) == (900, 40)
    assert job.ask == payload, "the question goes back as it came"
    assert shown == [], "nothing of it is shown"
    told = " ".join(ai.system.split())
    assert f'"{bola_look_up.TITLE}" lists what you can have looked up' in told
    assert "never say that HyPlug does not show, hold or count something" in told
    assert "salaries, fees and rates too (this recruiter may see them)" in told
    assert "write [phone of Contact 3] or [email of Candidate 2]" in told
    assert ai.user.rstrip().endswith("then write only the DO look up lines. If it is, answer.")
    assert "2 times at most" in ai.user


def test_the_companys_access_to_the_ai_is_never_sent_back(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(Deps, "provider", lambda self, access: self.ai)
    payload = ask(ai={"provider": "deepseek", "model": "m", "sealedKey": "sealed"})
    assert payload.ai is not None
    back, _, _ = run(payload, f"DO look up | {CONTACTS}")
    assert back.kind == JobKind.assistant_look_up
    assert back.payload.model_dump()["ask"]["ai"] is None


def test_the_answer_comes_from_what_was_found_the_next_time() -> None:
    found = [{"title": bola_look_up.FOUND + CONTACTS, "text": "Contacts at Northwind Trading in HyPlug: 4."}]
    back, shown, ai = run(ask(1, found=found), "You have 4 contacts at Northwind Trading. Shall I list them?")
    assert back.kind == JobKind.assistant_answered
    answered = AssistantAnsweredJob.model_validate(back.payload.model_dump(mode="json"))
    assert answered.answer == "You have 4 contacts at Northwind Trading. Shall I list them?"
    assert shown[0] == "You have 4 contacts at Northwind Trading."
    assert "you may look it up now (once)" in ai.user
    assert ai.user.index("<<< Looked up: contacts") < ai.user.index("you may look it up now")


def test_with_nothing_left_to_look_up_it_answers_and_never_with_a_look_up() -> None:
    back, shown, ai = run(ask(0), f"DO look up | {CONTACTS}")
    answered = AssistantAnsweredJob.model_validate(back.payload.model_dump(mode="json"))
    assert (answered.answer, answered.error) == (bola_look_up.NOTHING_FOUND, None)
    assert shown == []
    assert ai.user.endswith("say in a few words what is not there.")
    back, _, _ = run(ask(0), f"They are hiring.\nDO look up | {CONTACTS}")
    assert back.payload.model_dump()["answer"] == "They are hiring."


def test_a_question_that_came_without_the_list_is_told_nothing_of_look_ups() -> None:
    back, shown, ai = run(ask(None), f"They are hiring now. More soon.\nDO look up | {CONTACTS}")
    assert back.kind == JobKind.assistant_answered
    assert back.payload.model_dump()["answer"] == "They are hiring now. More soon."
    assert "look up" not in ai.user
    assert bola_look_up.TITLE not in ai.system
    assert shown[0] == "They are hiring now."


def test_what_did_not_come_with_the_question_is_looked_up_before_it_is_given_up() -> None:
    """The rules for the recruiter's desk, for figures and for a catch-up each say what to do when
    something is not there: none sends the recruiter away while HyPlug can still be asked."""
    desk, caught_up = (" ".join(rule.split()) for rule in (assistant_ask.DESK, assistant_catch_up.CHAT_RULE))
    assert "when something is not in it, look it up if you are told how, else say so" in desk
    assert "When it is not there, look it up if you are told how, else say to ask" in desk
    assert "when they ask for one, look up the notes if you are told how" in caught_up


def test_one_persons_figures_are_never_given_as_a_namesakes() -> None:
    title = "People of the same name"
    desk = " ".join(assistant_ask.DESK.split())
    assert f'When a "{title}" section comes with it' in desk
    assert "Never give what is saved of one as the other's" in desk
    assert f'AlikeTitle = "{title}"' in (GO / "bola_named.go").read_text()


def test_a_sentence_that_only_says_it_will_look_is_not_shown() -> None:
    # Bola reads its first sentence aloud: it must be the answer's.
    for start in (
        "Let me check that for you.",
        "Sure, I'll look that up.",
        "One moment.",
        "Checking HyPlug now.",
    ):
        back, shown, _ = run(ask(), f"{start}\n\nDO look up | {CONTACTS}")
        assert (back.kind, shown) == (JobKind.assistant_look_up, []), start
    back, shown, _ = run(ask(), "Let me check that for you. They have 4 contacts, all in HR. More")
    assert back.kind == JobKind.assistant_answered
    assert shown[-1] == "Let me check that for you. They have 4 contacts, all in HR."
    _, shown, _ = run(ask(0), "Let me be plain: none is saved. More")
    assert shown == ["Let me be plain: none is saved."], "with nothing left to look up it shows at once"


@pytest.mark.parametrize(
    ("answer", "lines"),
    [
        (f"DO look up | {CONTACTS}", [CONTACTS]),
        (f"- do look up | {CONTACTS}\n* DO LOOK UP | team", [CONTACTS, "team"]),
        (f"1. DO look_up | {CONTACTS}\n2) DO lookup | team", [CONTACTS, "team"]),
        (f"• DO look up | {CONTACTS}\n• DO look up | team", [CONTACTS, "team"]),
        (f"```\nDO look up | {CONTACTS}\n```", [CONTACTS]),
        (f"**DO look up | {CONTACTS}**", [CONTACTS]),
        (f"`DO look up | {CONTACTS}`", [CONTACTS]),
        ("DO look up: totals", ["totals"]),
        (f"DO look up | {CONTACTS}\nDO look up |  Contacts  | company: Northwind Trading", [CONTACTS]),
        (
            "\n".join(f"DO look up | job | job: Job {i}" for i in range(9)),
            [f"job | job: Job {i}" for i in range(6)],
        ),
        ("DO look up |", []),
    ],
)
def test_look_ups_are_read_however_they_are_written(answer: str, lines: list[str]) -> None:
    text, got = bola_look_up.split(answer)
    assert (text, got) == ("", lines)


def test_an_answer_that_speaks_of_looking_up_is_an_answer() -> None:
    for answer in (
        "Do look up their website first.",
        "What to do:\n- Do look at her CV | then call her",
        "```\n(finance AND manager)\n```",
    ):
        assert bola_look_up.split(answer) == (answer, [])


def test_go_calls_the_list_and_what_was_found_the_same() -> None:
    files = [GO / "bola_look_up.go", GO / "bola_look_up_list.go"]
    source = "".join(f.read_text(encoding="utf-8") for f in files)
    assert f'LookUpTitle = "{bola_look_up.TITLE}"' in source
    assert re.search(rf'lookedUpTitle\s+= "{bola_look_up.FOUND}"', source)
    assert re.search(rf"lookUpsAtOnce\s+= {bola_look_up.AT_ONCE}\b", source)
    assert re.search(rf"lookUpLine\s+= {bola_look_up.LONGEST}\b", source)
