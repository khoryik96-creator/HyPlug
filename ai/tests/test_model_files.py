"""The models' downloads (model_files.py), for the three lists of them:
Hugging Face busy or a connection broken is tried again after longer and
longer pauses; a file that is not the pinned one never is."""

from __future__ import annotations

import contextlib
import hashlib
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from hiringplug_ai import model_files
from hiringplug_ai.dictation import fetch as dictation
from hiringplug_ai.dictation import fetch_parakeet
from hiringplug_ai.meaning import fetch as meaning
from hiringplug_ai.model_files import PAUSES_SECONDS, fetch_file

GOOD = b"the pinned model"
WANT = hashlib.sha256(GOOD).hexdigest()


class Broken(httpx.SyncByteStream):
    """An answer whose connection breaks after its first bytes."""

    def __iter__(self) -> Iterator[bytes]:
        yield GOOD[:5]
        raise httpx.RemoteProtocolError("peer closed connection")


@pytest.fixture
def hugging_face(monkeypatch: pytest.MonkeyPatch) -> Callable[..., tuple[list[str], list[float]]]:
    """Answers in turn (the last one again and again); gives the URLs asked for and the pauses made."""

    def answers(*given: Any) -> tuple[list[str], list[float]]:
        turns = list(given)
        asked: list[str] = []
        pauses: list[float] = []

        @contextlib.contextmanager
        def stream(_how: str, url: str, **_kw: Any) -> Iterator[httpx.Response]:
            asked.append(url)
            turn = turns.pop(0) if len(turns) > 1 else turns[0]
            if isinstance(turn, Exception):
                raise turn
            code, headers, content = turn if isinstance(turn, tuple) else (turn, {}, GOOD)
            body = {"stream": content} if isinstance(content, Broken) else {"content": content}
            yield httpx.Response(code, headers=headers, request=httpx.Request("GET", url), **body)

        monkeypatch.setattr(httpx, "stream", stream)
        monkeypatch.setattr("time.sleep", pauses.append)
        return asked, pauses

    return answers


@pytest.mark.parametrize(
    "passing",
    [
        504,
        429,
        500,
        httpx.ReadTimeout("nothing came"),
        httpx.ConnectError("no route"),
        (200, {}, Broken()),
    ],
    ids=["504", "429", "500", "timeout", "no connection", "broken off"],
)
def test_what_passes_by_itself_is_tried_again(hugging_face: Any, tmp_path: Path, passing: Any) -> None:
    asked, pauses = hugging_face(passing, passing, 200)
    assert fetch_file("maker/model", "abc", "model.bin", WANT, tmp_path / "model.bin")
    assert asked == ["https://huggingface.co/maker/model/resolve/abc/model.bin"] * 3
    assert pauses == list(PAUSES_SECONDS[:2])
    assert pauses == sorted(set(pauses)), "longer and longer"
    assert (tmp_path / "model.bin").read_bytes() == GOOD, "whole, not after what had come before"
    assert not fetch_file("maker/model", "abc", "model.bin", WANT, tmp_path / "model.bin"), "already there"
    assert len(asked) == 3


def test_it_waits_as_long_as_the_server_asks_within_reason(hugging_face: Any, tmp_path: Path) -> None:
    _, pauses = hugging_face(
        (429, {"retry-after": "42"}, b""),
        (429, {"retry-after": "86400"}, b""),
        (503, {"retry-after": "Fri, 25 Dec 2026 10:00:00 GMT"}, b""),
        200,
    )
    assert fetch_file("maker/model", "abc", "model.bin", WANT, tmp_path / "model.bin")
    assert pauses == [42, model_files.LONGEST_PAUSE_SECONDS, PAUSES_SECONDS[2]]


def test_it_gives_up_after_a_few_tries(hugging_face: Any, tmp_path: Path) -> None:
    asked, pauses = hugging_face(504)
    with pytest.raises(httpx.HTTPStatusError, match="504"):
        fetch_file("maker/model", "abc", "model.bin", WANT, tmp_path / "model.bin")
    assert len(asked) == len(PAUSES_SECONDS) + 1
    assert pauses == list(PAUSES_SECONDS)


@pytest.mark.parametrize("fetch", [dictation.fetch, fetch_parakeet.fetch, meaning.fetch])
def test_a_file_that_is_not_the_one_pinned_is_not_kept_nor_asked_for_again(
    hugging_face: Any, tmp_path: Path, fetch: Any
) -> None:
    asked, pauses = hugging_face(504, (200, {}, b"another model"))
    with pytest.raises(RuntimeError, match="not the pinned"):
        fetch(tmp_path, "tiny") if fetch is dictation.fetch else fetch(tmp_path)
    assert len(asked) == 2, "the busy answer alone was tried again"
    assert len(pauses) == 1
    assert list(tmp_path.iterdir()) == []


def test_a_file_that_is_not_there_is_not_asked_for_again(hugging_face: Any, tmp_path: Path) -> None:
    asked, _ = hugging_face(404)
    with pytest.raises(httpx.HTTPStatusError, match="404"):
        fetch_file("maker/model", "abc", "model.bin", WANT, tmp_path / "model.bin")
    assert len(asked) == 1
