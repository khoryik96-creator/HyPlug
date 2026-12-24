"""Downloads a model's files from Hugging Face, each pinned by its revision
and SHA-256 (the lists: meaning/fetch.py, dictation/fetch.py and
dictation/fetch_parakeet.py). Run by `task setup` and when the AI worker's
image is built, which fetches gigabytes: one busy moment there must not stop a
server's update. So a busy answer (429, 5xx), a broken connection and a
timeout are tried again, a few times, after longer and longer pauses; a file
that is not the pinned one never is, and is not kept."""

from __future__ import annotations

import hashlib
import time
from pathlib import Path

import httpx

PAUSES_SECONDS = (5.0, 20.0, 60.0, 120.0)  # before each try after the first
LONGEST_PAUSE_SECONDS = 300.0  # that the server itself may ask for
SILENT_SECONDS = 60.0  # nothing came for so long: the connection is dead


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_file(repo: str, revision: str, file: str, want: str, target: Path) -> bool:
    """Puts the repository's file at target; False when it was there already.
    Kept only when its SHA-256 is the one wanted."""
    if target.is_file() and sha256(target) == want:
        return False
    url = f"https://huggingface.co/{repo}/resolve/{revision}/{file}"
    partial = target.with_suffix(target.suffix + ".part")
    for pause in PAUSES_SECONDS:
        try:
            _download(url, partial)
            break
        except httpx.HTTPError as error:
            if not _may_pass(error):
                raise
            wait = max(pause, _asked_for(error))
            print(f"{file}: {error or type(error).__name__}; trying again in {wait:.0f} seconds", flush=True)
            time.sleep(wait)
    else:
        _download(url, partial)
    got = sha256(partial)
    if got != want:
        partial.unlink(missing_ok=True)
        raise RuntimeError(f"{file}: SHA-256 {got} is not the pinned {want}; not kept")
    partial.replace(target)
    return True


def _download(url: str, to: Path) -> None:
    with httpx.stream("GET", url, follow_redirects=True, timeout=SILENT_SECONDS) as response:
        response.raise_for_status()
        with to.open("wb") as out:
            for chunk in response.iter_bytes(1 << 20):
                out.write(chunk)


def _may_pass(error: httpx.HTTPError) -> bool:
    """Whether the same request may work in a while: not a file that is not there."""
    if isinstance(error, httpx.HTTPStatusError):
        code = error.response.status_code
        return code in (httpx.codes.REQUEST_TIMEOUT, httpx.codes.TOO_MANY_REQUESTS) or code >= 500
    return isinstance(error, httpx.TransportError)


def _asked_for(error: httpx.HTTPError) -> float:
    """The seconds the server asked to wait (Retry-After), up to LONGEST_PAUSE_SECONDS."""
    after = error.response.headers.get("retry-after", "") if isinstance(error, httpx.HTTPStatusError) else ""
    return min(float(after), LONGEST_PAUSE_SECONDS) if after.isdigit() else 0.0
