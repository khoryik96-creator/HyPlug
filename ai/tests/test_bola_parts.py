"""Bola replies faster (1.243.0): a chat answer's first sentences go to Go
while the AI still writes the rest, through the job queue."""

from __future__ import annotations

import dataclasses
import json
from dataclasses import dataclass, field

import httpx
import pytest

from hiringplug_ai.contracts import AssistantAnsweredJob, AssistantAnswerPartJob, AssistantAskJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, ReportGate, assistant_ask
from hiringplug_ai.jobs.bola_parts import Parts, shown
from hiringplug_ai.paid_switch import PaidAIPausedError
from hiringplug_ai.providers import Completion, OpenAICompatible
from hiringplug_ai.providers.stream import complete_streaming
from hiringplug_ai.queue import ClaimedJob, FollowUp
from hiringplug_ai.worker import process

ANSWER_ID = "ask_01jbz6w0m0k8q9x2r3s4t5v6w7"
FIRST = "Dana Lim is furthest along: her second interview is on Friday at 10.30am."
SECOND = "Arif Rahman waits for the client's feedback."
OFFER = "DO note | Candidate 1 | Second interview on Friday"


def chat(subject: str = "chat") -> AssistantAskJob:
    return AssistantAskJob.model_validate(
        {
            "answerId": ANSWER_ID,
            "kind": "question",
            "subjectType": subject,
            "question": "Who is furthest along on the Finance Manager job?",
            "sections": [{"title": "Open jobs", "text": "Finance Manager"}],
            "records": [{"kind": "job", "name": "Finance Manager"}],
        }
    )


# --- What may show of an answer still being written ---


def test_only_whole_sentences_show() -> None:
    assert shown("Dana Lim is furthest") == ""
    assert shown("Dana Lim is furthest along: her interview is at 10.") == "", "10. may be 10.30"
    assert shown(FIRST + " Arif") == FIRST
    assert shown(FIRST + " " + SECOND + " Mei") == FIRST + " " + SECOND


def test_whole_lines_show_up_to_an_offer_a_fence_or_a_table() -> None:
    assert shown(f"{FIRST}\n- Ask the client to confirm\n") == f"{FIRST}\n- Ask the client to confirm"
    assert shown(f"{FIRST}\n{OFFER}\nMore after it.\n") == FIRST, "offers become buttons, never words"
    assert shown(f"{FIRST}\nD") == FIRST, "a line being written may be an offer"
    assert shown(f"{FIRST}\nDO note | Candidate 1 | Sec") == FIRST
    assert shown(f"{FIRST}\nDO export | all | csv\n") == FIRST
    assert shown(f"{FIRST}\n```csv\nCandidate 1,Accountant\n") == FIRST, "a block shows with the whole answer"
    assert shown(f"{FIRST}\n| Candidate | Stage |\n") == FIRST
    assert shown(f"{FIRST}\nDana's next step is Friday. ") == f"{FIRST}\nDana's next step is Friday."
    assert shown(f'{FIRST}\n[\n  {{"name": "Contoh 1"}},\n') == FIRST, "JSON shows with the whole answer"
    assert shown(f'{FIRST}\n{{"name": "Contoh 1",\n') == FIRST
    assert shown(f'{FIRST}\n["Contoh 1",\n') == FIRST
    assert shown(f"{FIRST}\n[Dana Lim](#/candidates/cand_1) is next.\n").endswith("is next."), (
        "a link is no JSON"
    )
    assert shown(f"{FIRST}\n1. Arif") == FIRST, "a point's number ends no sentence"
    assert shown(f"{FIRST}\n2) Mei Tan was sent. She") == f"{FIRST}\n2) Mei Tan was sent."


@pytest.mark.parametrize(
    "line",
    [
        "DO look up | contacts | company: J. Walter Sdn. Bhd.",
        "- DO look up | contacts | company: J. Walter Sdn. Bhd.",
        "• DO look up | contacts | company: J. Walter Sdn. Bhd.",
        "1. DO look up | contacts | company: J. Walter Sdn. Bhd.",
        "**DO look up | contacts | company: J. Walter Sdn. Bhd.**",
        "`DO look up | contacts | company: J. Walter Sdn. Bhd.`",
    ],
)
def test_a_look_up_never_shows_nor_what_follows_it(line: str) -> None:
    for i in range(len(line) + 1):
        assert shown(line[:i]) == "", line[:i]
    assert shown(f"{line}\n") == ""
    assert shown(f"{line}\nThey have four contacts. And") == ""


def test_the_first_sentence_goes_at_once_then_at_most_one_part_a_second() -> None:
    now = [0.0]
    sent: list[str] = []
    parts = Parts(sent.append, clock=lambda: now[0])
    for word in (FIRST + " " + SECOND + " Mei Tan was sent on Monday. Then").split(" "):
        parts.add(word + " ")
        now[0] += 0.1
    # FIRST goes at once; SECOND ends 0.7 s later and is held until a second
    # has passed; "Monday." ends too soon after that, and waits for the answer.
    assert sent == [FIRST, f"{FIRST} {SECOND}"]


# --- The ask job tells Go each part before the answer is done ---


@dataclass
class Writing:
    """An AI that writes its answer word by word, noting what happened when."""

    text: str
    seen: list[str] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.seen.append("whole answer")
        return Completion(self.text, "m", 10, 5)

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: object) -> Completion:
        assert callable(on_text)
        for i, word in enumerate(self.text.split(" ")):
            self.seen.append(f"wrote {word}")
            on_text(word if i == 0 else " " + word)
        self.seen.append("done")
        return Completion(self.text, "m", 10, 5)


def deps_for(ai: Writing) -> Deps:
    told = ai.seen

    def tell(f: FollowUp) -> None:
        assert (f.queue, f.kind) == ("core", JobKind.assistant_answer_part)
        part = AssistantAnswerPartJob.model_validate(f.payload.model_dump(mode="json"))
        assert part.answerId.root == ANSWER_ID
        assert part.records is not None, "handed back for the guard"
        assert part.records[0].name == "Finance Manager"
        told.append(f"told {part.answer}")

    return Deps(
        download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai, tell=tell
    )


def test_bola_tells_go_its_first_sentence_before_the_rest_is_written() -> None:
    ai = Writing(f"{FIRST} {SECOND}\n{OFFER}")
    [done] = assistant_ask.run(chat(), deps_for(ai))
    # A sentence has ended once the next word begins ("10.30am." may go on).
    assert ai.seen.index(f"told {FIRST}") == ai.seen.index("wrote Arif") + 1, (
        "told at once, not when the answer is done"
    )
    assert not any(s.startswith("told") and "DO note" in s for s in ai.seen), "never an offer line"
    answered = AssistantAnsweredJob.model_validate(done.payload.model_dump(mode="json"))
    assert done.kind == JobKind.assistant_answered
    assert answered.answer == f"{FIRST} {SECOND}\n{OFFER}", "the whole answer still follows as before"


def test_other_answers_are_not_sent_in_parts() -> None:
    ai = Writing(f"{FIRST} {SECOND}")
    assistant_ask.run(chat("candidate"), deps_for(ai))
    assert ai.seen == ["whole answer"]


# --- Through the worker, with the server's own provider streaming ---


def sse(*pieces: str) -> bytes:
    chunks = [
        f"data: {json.dumps({'model': 'm', 'choices': [{'index': 0, 'delta': {'content': p}}]})}\n\n"
        for p in pieces
    ]
    chunks.append(
        'data: {"model": "m", "choices": [], "usage": {"prompt_tokens": 9, "completion_tokens": 4}}\n\n'
    )
    chunks.append("data: [DONE]\n\n")
    return "".join(chunks).encode()


class Queue:
    def __init__(self) -> None:
        self.happened: list[tuple[str, FollowUp]] = []

    def enqueue(self, job: ClaimedJob, follow_up: FollowUp) -> None:
        self.happened.append(("told now", follow_up))

    def complete(self, job: ClaimedJob, follow_ups: list[FollowUp]) -> None:
        self.happened.extend(("with the result", f) for f in follow_ups)

    def fail(self, job: ClaimedJob, error: str) -> str:
        raise AssertionError(error)


def test_the_worker_queues_the_parts_at_once_and_the_answer_with_the_result() -> None:
    sent: list[dict[str, object]] = []

    def handle(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(
            200,
            content=sse("Dana Lim is furthest along.", " Arif Rahman", " waits."),
            headers={"content-type": "text/event-stream"},
        )

    ai = OpenAICompatible("http://ai.test/v1", "k", "m", transport=httpx.MockTransport(handle))
    queue = Queue()
    job = ClaimedJob(
        "job_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "tnt_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "assistant.ask",
        chat().model_dump(mode="json"),
        1,
        5,
        "req_test",
    )
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    process(queue, job, deps, gate=ReportGate())  # type: ignore[arg-type]
    assert sent[0]["stream"] is True
    [report] = [f for _, f in queue.happened if f.kind == JobKind.aiprovider_reported]
    assert report.payload.ok is True, "a streamed answer is noted as the provider answering"  # type: ignore[attr-defined]
    kinds = [(when, f.kind) for when, f in queue.happened if f.kind != JobKind.aiprovider_reported]
    assert kinds == [
        ("told now", JobKind.assistant_answer_part),
        ("with the result", JobKind.assistant_answered),
    ]
    part = queue.happened[0][1].payload
    assert isinstance(part, AssistantAnswerPartJob)
    assert part.answer == "Dana Lim is furthest along."
    answered = next(f.payload for _, f in queue.happened if f.kind == JobKind.assistant_answered)
    assert isinstance(answered, AssistantAnsweredJob)
    assert (answered.answer, answered.inputTokens, answered.outputTokens) == (
        "Dana Lim is furthest along. Arif Rahman waits.",
        9,
        4,
    )


def test_a_paused_paid_ai_is_not_asked_for_a_streamed_answer_either() -> None:
    ai = Writing(FIRST)
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    paused = dataclasses.replace(deps, paid_paused=lambda: True)
    provider = Deps.provider  # the job asks it before anything else
    with pytest.raises(PaidAIPausedError):
        provider(paused, None)
    # Paused after the provider was handed out (a long job): refused at the call.
    handed = deps.provider(None)
    assert handed is not None
    stopped = dataclasses.replace(handed, paused=lambda: True)  # type: ignore[type-var]
    with pytest.raises(PaidAIPausedError):
        complete_streaming(stopped, "s", "u", max_tokens=5, on_text=lambda t: None)
    assert ai.seen == []
