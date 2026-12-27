"""A provider that has no room for a request, or cannot be reached, is asked
again until it takes it, for up to a minute, when someone waits for the answer
(it has a time by which it must be in): twenty calls that end at once are more
than it may take at once. Any other request is tried three times, for others
wait behind it. A request it may have read is never sent again.
And an answer has a time by which it must be in, even when the provider keeps
the line alive meanwhile. Stand-ins only; no real API is called."""

from __future__ import annotations

import json
import threading
import time
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import httpx
import httpx2
import pytest

from hiringplug_ai.providers import (
    Completion,
    OpenAICompatible,
    Provider,
    ProviderError,
    ProviderTimeoutError,
    messages,
    qwen,
    responses,
)
from hiringplug_ai.providers.messages import Messages
from hiringplug_ai.providers.qwen import Qwen
from hiringplug_ai.providers.responses import Responses
from hiringplug_ai.providers.retry import PATIENCE, TRIES
from hiringplug_ai.providers.stream import complete_streaming

from .test_ai_providers import message
from .test_provider_streams import EVENTS, KEY, WORDS, chat_stream, messages_stream, responses_stream

SAID = "".join(WORDS)
BUSY, REFUSED, NEVER_ANSWERED, READ_AND_SILENT = 429, "refused", "never answered", "read, then silent"

WAITED = 300.0  # seconds until an answer someone waits for must be in

every_way = pytest.mark.parametrize("streamed", [False, True], ids=["whole", "streamed"])
# The server's own provider, then each a company can choose.
every_provider = pytest.mark.parametrize("name", ["server", "deepseek", "claude", "qwen", "chatgpt"])


def answer(name: str, streamed: bool) -> bytes:
    """The answer SAID, as this provider sends it."""
    if name in ("deepseek", "claude"):
        return (messages_stream() if streamed else message(SAID)).content
    if name == "chatgpt":
        return responses_stream() if streamed else json.dumps({"output_text": SAID}).encode()
    whole = {"choices": [{"message": {"content": SAID}, "finish_reason": "stop"}]}
    return chat_stream() if streamed else json.dumps(whole).encode()


class Line:
    """A provider at the end of a line that replies as told, one reply a try (the last again and again)."""

    def __init__(
        self, name: str, streamed: bool, *replies: int | str, headers: dict[str, str] | None = None
    ) -> None:
        self.name, self.streamed, self.replies, self.headers = name, streamed, replies, headers
        self.lib: Any = httpx2 if name in ("deepseek", "claude") else httpx
        self.tries: list[dict[str, float]] = []  # the limits of each try, in seconds
        self.pauses: list[float] = []
        self.said: list[str] = []

    def __call__(self, request: Any) -> Any:
        self.tries.append(request.extensions["timeout"])
        reply = self.replies[min(len(self.tries), len(self.replies)) - 1]
        if reply == REFUSED:
            raise self.lib.ConnectError("[Errno 111] Connection refused")
        if reply == NEVER_ANSWERED:
            raise self.lib.ConnectTimeout("timed out")
        if reply == READ_AND_SILENT:
            raise self.lib.ReadTimeout("timed out")
        if isinstance(reply, int):
            return self.lib.Response(reply, json={"error": {"message": KEY}}, headers=self.headers)
        kind = EVENTS if self.streamed else {"content-type": "application/json"}
        return self.lib.Response(200, content=answer(self.name, self.streamed), headers=kind)

    def ask(self, seconds: float = 90.0, until: float | None = None) -> Completion:
        line = self.lib.MockTransport(self)
        sleep = self.pauses.append
        ai: Provider
        if self.name == "server":
            ai = OpenAICompatible("http://ai.test/v1", KEY, "m", seconds, line, sleep, until)
        elif self.name == "qwen":
            ai = Qwen(KEY, "qwen-plus", seconds, line, sleep, until)
        elif self.name == "chatgpt":
            ai = Responses(KEY, "gpt-5", seconds, line, sleep, until)
        else:
            client = httpx2.Client(transport=line)
            ai = Messages(self.name, KEY, "claude-opus-5-5", seconds, client, sleep, until)
        return asked(ai, self.streamed, self.said.append)


def asked(ai: Provider, streamed: bool, on_text: Callable[[str], None]) -> Completion:
    if streamed:
        return complete_streaming(ai, "s", "u", max_tokens=50, on_text=on_text)
    return ai.complete("s", "u", max_tokens=50)


@every_way
@every_provider
def test_a_provider_without_room_is_asked_until_it_answers(name: str, streamed: bool) -> None:
    line = Line(name, streamed, 429, 503, 529, REFUSED, NEVER_ANSWERED, "an answer")
    assert line.ask(until=time.monotonic() + WAITED).text == SAID
    assert len(line.tries) == 6
    longer = [0.5, 1, 2, 4, 8]
    for pause, about in zip(line.pauses, longer, strict=True):
        assert about * 0.5 <= pause <= about * 1.5
    assert line.pauses != longer, "each call its own: turned away together, they do not come back together"
    assert line.said == (WORDS if streamed else []), "nothing is said twice"


@pytest.mark.parametrize(
    ("reply", "why"),
    [(429, "is busy"), (503, "is busy"), (REFUSED, "not be reached"), (NEVER_ANSWERED, "not be reached")],
)
@every_way
@every_provider
def test_it_is_given_up_after_a_minute(name: str, streamed: bool, reply: int | str, why: str) -> None:
    line = Line(name, streamed, reply)
    with pytest.raises(ProviderError, match=why) as exc:
        line.ask(until=time.monotonic() + WAITED)
    assert not isinstance(exc.value, ProviderTimeoutError), "it did no work: no tokens are counted for it"
    assert KEY not in str(exc.value)
    assert PATIENCE - 12 <= sum(line.pauses) <= PATIENCE == 60
    assert len(line.tries) == len(line.pauses) + 1 >= 9


@pytest.mark.parametrize("reply", [429, 503, REFUSED, NEVER_ANSWERED])
@every_way
@every_provider
def test_what_nobody_waits_for_holds_up_no_other(name: str, streamed: bool, reply: int | str) -> None:
    line = Line(name, streamed, reply)
    with pytest.raises(ProviderError):
        line.ask()
    assert len(line.tries) == TRIES == 3
    assert sum(line.pauses) <= 2.25, "a CV's reading gives up in seconds, and the next one behind it starts"
    line = Line(name, streamed, reply, reply, "an answer")
    assert line.ask().text == SAID


@every_way
@every_provider
def test_the_pause_it_asks_for_is_kept(name: str, streamed: bool) -> None:
    line = Line(name, streamed, 429, 503, "an answer", headers={"retry-after": "7"})
    assert line.ask().text == SAID
    assert line.pauses == [7.0, 7.0]
    line = Line(name, streamed, 429, headers={"retry-after": "3600"})
    with pytest.raises(ProviderError, match="is busy"):
        line.ask(until=time.monotonic() + WAITED)
    assert line.pauses == [30.0, 30.0], "never longer than half a minute, nor a minute in all"


@every_way
@every_provider
def test_a_request_it_may_have_read_is_never_sent_again(name: str, streamed: bool) -> None:
    for reply, why in ((500, "HTTP 500"), (READ_AND_SILENT, "did not answer in time")):
        line = Line(name, streamed, reply, "an answer")
        with pytest.raises(ProviderError, match=why):
            line.ask()
        assert (len(line.tries), line.pauses) == (1, []), "it might be paid for twice"


@every_way
@every_provider
def test_each_try_has_ten_seconds_to_connect(name: str, streamed: bool) -> None:
    line = Line(name, streamed, "an answer")
    line.ask()
    line.ask(seconds=4)
    assert [(t["connect"], t["read"]) for t in line.tries] == [(10, 90), (4, 4)]


@every_way
@every_provider
def test_no_try_starts_past_the_time_an_answer_must_be_in(name: str, streamed: bool) -> None:
    line = Line(name, streamed, 429)
    with pytest.raises(ProviderError, match="is busy"):
        line.ask(until=time.monotonic() + 3)
    assert all(pause <= 3 for pause in line.pauses)
    assert 2 <= len(line.tries) <= 6, "a pause that ends past it is not made"
    assert all(t["read"] <= 3 for t in line.tries), "no try may take longer than what is left"
    line = Line(name, streamed, "an answer")
    with pytest.raises(ProviderTimeoutError):
        line.ask(until=time.monotonic() - 1)
    assert line.tries == []


class KeepsAlive(BaseHTTPRequestHandler):
    """What DeepSeek does while a request waits for its turn: a blank line now
    and then (a comment, to one that is streamed), and no answer."""

    protocol_version = "HTTP/1.1"

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        blank = b": keep-alive\n\n" if body.get("stream") else b"\n"
        self.send_response(200)
        self.send_header("content-type", "text/event-stream" if body.get("stream") else "application/json")
        self.send_header("transfer-encoding", "chunked")
        self.end_headers()
        try:
            for _ in range(100):
                self.wfile.write(b"%x\r\n%s\r\n" % (len(blank), blank))
                time.sleep(0.05)
        except OSError:  # the client went away
            self.close_connection = True

    def log_message(self, format: str, *args: Any) -> None:
        pass


@pytest.fixture(scope="module")
def keeps_alive() -> Iterator[str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), KeepsAlive)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


@every_way
@every_provider
def test_an_answer_that_never_comes_ends_at_its_time(
    name: str, streamed: bool, keeps_alive: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    for variable in ("NO_PROXY", "no_proxy"):
        monkeypatch.setenv(variable, "127.0.0.1")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", keeps_alive)
    monkeypatch.setattr(messages, "DEEPSEEK_URL", keeps_alive)
    monkeypatch.setattr(qwen, "QWEN_URL", keeps_alive)
    monkeypatch.setattr(responses, "OPENAI_URL", keeps_alive)
    began = time.monotonic()
    until = began + 0.5
    providers: dict[str, Provider] = {
        "server": OpenAICompatible(keeps_alive, KEY, "m", until=until),
        "deepseek": Messages("deepseek", KEY, "deepseek-flash", until=until),
        "claude": Messages("claude", KEY, "claude-opus-5-5", until=until),
        "qwen": Qwen(KEY, "qwen-plus", until=until),
        "chatgpt": Responses(KEY, "gpt-5", until=until),
    }
    with pytest.raises(ProviderTimeoutError, match="did not answer in time"):
        asked(providers[name], streamed, lambda text: None)
    assert 0.5 <= time.monotonic() - began < 2, "each blank line starts its other limit anew"
