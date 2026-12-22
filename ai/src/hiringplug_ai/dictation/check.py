"""The speech model's arithmetic, chosen for this server's processor.

CTranslate2 (the engine under faster-whisper) picks its processor code by
itself: Intel MKL on Intel processors, its own and oneDNN's on others, with
the widest instructions there are (AVX-512 where the processor has them). On
some processors that choice computes wrong numbers: the model writes "!!!!"
(its token 0) for words, in 8-bit and in full arithmetic alike, and keeps
writing to its length limit, minutes a piece (seen on an 8-CPU AMD server
with AVX-512, while an Intel one with AVX-512 reads right).

So before the model is first loaded, a known clip (check.webm: 11 seconds of
a 1961 speech in the public domain, "ask not what your country can do for
you") is read twice in a fresh process with each setting in turn (they
take effect only when CTranslate2 starts; their order depends on the
processor's maker: settings_for), 8-bit arithmetic then full: both
readings must be right (the code without MKL once read it wrong here, and
right again after, so one right reading proves little). The first that does,
at no more than twice the clip's length, is kept for this worker's life: its
environment is set here before CTranslate2 is first imported. One slower is
kept only if none is faster. When every
setting was tried and read it wrong, dictation says so at once instead of
reading for minutes. A setting whose process did not finish (too slow, or
crashed) is tried once more with longer; when one still has not and none read
right, nothing is decided: the model reads as it always has.

whisper.cpp (cpp.py), when it is built, is two settings more: its processor
code of every kind (the best this processor has), then none wider than AVX2.
On an Intel processor they come after Intel MKL (fast and right there); on
any other, first (no MKL there: GGML and OpenBLAS run at full speed). Once
whisper.cpp reads the clip right it is kept, however slow it looked: a check
made while the server is busy (an update building, a call being read) reads
everything slower, and must not leave whisper.cpp for CTranslate2's settings,
which have read wrong on other makers' processors. A whisper.cpp setting that
did not finish is tried again for longer before another setting is kept.
remember.py keeps the choice across restarts.

    python -m hiringplug_ai.dictation.check <model folder>
        reads the clip with this process's environment and prints the result
"""

from __future__ import annotations

import dataclasses
import functools
import json
import logging
import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

from .audio import decode
from .cpp import CODE as CPP_CODE
from .cpp import COMPUTE as CPP_COMPUTE
from .cpp import Cpp, cpus, reading_threads

log = logging.getLogger(__name__)

CLIP = Path(__file__).with_name("check.webm")
CLIP_SECONDS = 11.0
# What the clip says (any model, tiny to turbo, reads at least this right).
SAID = "your country"
# A wrong reading writes marks to the model's limit, slowly: the check stops
# it soon (the clip's words are about 30 of the model's tokens).
MAX_TOKENS = 48
# A fresh process loads the model (the first time from disk: about a minute).
PROBE_TIMEOUT_SECONDS = 300
# A setting that did not finish in that is tried once more, for this long
# (full arithmetic on a slow processor reads the clip twice in minutes).
PROBE_RETRY_SECONDS = 900
# Read in at most this many seconds per second of speech: fast enough to keep it.
FAST_ENOUGH = 2.0
# whisper.cpp keeping up with speech: its other processor code is still read
# (the narrower can be the faster), then the search ends. Read right but
# slower, it is kept all the same (a busy server reads everything slower).
KEEPS_UP = 1.0
READINGS = 2  # each must be right
COMPUTES = ("int8", "float32")

# name, the environment CTranslate2 and its maths libraries read when they
# start. Without Intel MKL (other makers' processors get that by itself),
# 8-bit maths is oneDNN's, with the widest instructions the processor has
# (AVX-512 with VNNI on an AMD server, where it came back as "!!!!"):
# CT2_FORCE_CPU_ISA does not reach it, ONEDNN_MAX_CPU_ISA does.
MKL = ("Intel MKL", {"CT2_USE_MKL": "1"})
ONEDNN_AVX2 = (
    "oneDNN no wider than AVX2",
    {"CT2_USE_MKL": "0", "CT2_FORCE_CPU_ISA": "AVX2", "ONEDNN_MAX_CPU_ISA": "AVX2"},
)
ONEDNN_AVX512 = (
    "oneDNN AVX-512 without VNNI",
    {"CT2_USE_MKL": "0", "ONEDNN_MAX_CPU_ISA": "AVX512_CORE"},
)
OWN: tuple[str, dict[str, str]] = ("its own choice", {})
MKL_AVX2 = (
    "AVX2 with Intel MKL",
    {"CT2_USE_MKL": "1", "CT2_FORCE_CPU_ISA": "AVX2", "MKL_ENABLE_INSTRUCTIONS": "AVX2"},
)
# Last: no wide instructions at all (slower, about half the speed).
NARROW = (
    "no wide instructions",
    {
        "CT2_USE_MKL": "1",
        "CT2_FORCE_CPU_ISA": "GENERIC",
        "MKL_ENABLE_INSTRUCTIONS": "SSE4_2",
        "ONEDNN_MAX_CPU_ISA": "SSE41",
    },
)
# whisper.cpp (when built): every kind of its processor code, then none wider than AVX2.
CPP_ALL = ("whisper.cpp", {CPP_CODE: "all"})
CPP_AVX2 = ("whisper.cpp no wider than AVX2", {CPP_CODE: "avx2"})
# An Intel processor: MKL first, what it gets by itself and has always read
# right with. Any other: whisper.cpp first, then oneDNN capped at AVX2 (MKL
# read right on the AMD server in full precision only, at a quarter of the
# speed of speech).
SETTINGS: tuple[tuple[str, dict[str, str]], ...] = (
    MKL,
    OWN,
    CPP_ALL,
    CPP_AVX2,
    ONEDNN_AVX2,
    ONEDNN_AVX512,
    MKL_AVX2,
    NARROW,
)
OTHER_SETTINGS: tuple[tuple[str, dict[str, str]], ...] = (
    CPP_ALL,
    CPP_AVX2,
    ONEDNN_AVX2,
    ONEDNN_AVX512,
    MKL,
    MKL_AVX2,
    OWN,
    NARROW,
)


def settings_for(vendor: str) -> tuple[tuple[str, dict[str, str]], ...]:
    """The settings to try, in turn, on this maker's processor."""
    return SETTINGS if vendor == "GenuineIntel" else OTHER_SETTINGS


def vendor(cpuinfo: Path = Path("/proc/cpuinfo")) -> str:
    """The processor's maker (vendor_id), or "" when it cannot be told."""
    try:
        for line in cpuinfo.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith("vendor_id"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return ""


NOT_ON_THIS_PROCESSOR = (
    "Dictation cannot read on this server's processor (the speech model's arithmetic goes wrong there): "
    "type it for now, and tell your administrator."
)


@dataclass(frozen=True)
class Probe:
    """One setting tried: the arithmetic that read the clip right (None: none did), and how fast."""

    compute: str | None
    speed: float | None = None  # seconds to read per second of speech
    ran: bool = True  # False: its process did not finish (crashed, or too slow): nothing learnt


@dataclass(frozen=True)
class Choice:
    """The setting kept: its environment and arithmetic (compute None: nothing reads right here)."""

    name: str
    env: dict[str, str] = field(default_factory=dict)
    compute: str | None = None
    # False: a setting that might have been kept did not finish (too slow, or
    # crashed): good for now, not to remember (remember.py).
    sure: bool = field(default=True, compare=False)


def choose(
    folder: Path,
    probe: Callable[[Path, Mapping[str, str]], Probe] | None = None,
    settings: tuple[tuple[str, dict[str, str]], ...] | None = None,
    stop: threading.Event | None = None,
    retry: Callable[[Path, Mapping[str, str]], Probe] | None = None,
    *,
    cpp: Cpp | None = None,
) -> Choice:
    """The first setting reading the clip right, faster than spoken; else the
    fastest reading it right. stop: the worker is stopping (nothing decided).
    cpp: whisper.cpp, when it is built (else its settings are passed over)."""
    retry = retry or probe or functools.partial(_probe, timeout=PROBE_RETRY_SECONDS, cpp=cpp)
    probe = probe or functools.partial(_probe, cpp=cpp)
    tried = [s for s in (settings or settings_for(vendor())) if cpp is not None or CPP_CODE not in s[1]]
    chosen, unfinished = _first_right(folder, tried, probe, stop)
    # Tried again, for longer: what did not finish when nothing read right, or
    # whisper.cpp (preferred) when it did not finish and another setting did.
    again = (
        unfinished if chosen is None else [s for s in unfinished if _is_cpp(s[1]) and not _is_cpp(chosen.env)]
    )
    if again and not (stop and stop.is_set()):
        log.warning(
            "speech model check: trying again, for longer, what did not finish",
            extra={"settings": len(again)},
        )
        better, unfinished_again = _first_right(folder, again, retry, stop)
        if better is not None and (chosen is None or _is_cpp(better.env)):
            chosen = better
        unfinished = [s for s in unfinished if s not in again] + unfinished_again
    if chosen is not None:
        return dataclasses.replace(chosen, sure=not unfinished)
    if unfinished:
        log.warning("the speech model check did not finish: the model reads with its own choice, unchecked")
        return Choice("unchecked", {}, COMPUTES[0])
    log.error("the speech model reads wrong with every setting on this processor: dictation is off")
    return Choice("none")


def _is_cpp(env: Mapping[str, str]) -> bool:
    return CPP_CODE in env


def _first_right(
    folder: Path,
    settings: list[tuple[str, dict[str, str]]],
    probe: Callable[[Path, Mapping[str, str]], Probe],
    stop: threading.Event | None,
) -> tuple[Choice | None, list[tuple[str, dict[str, str]]]]:
    """The setting kept of these, and those whose process did not finish. The
    settings are read in turn until one is right and fast enough (its other
    processor code read too when whisper.cpp keeps up: the narrower can be the
    faster); the fastest read right so far is kept, and whisper.cpp read right
    at any speed before any of CTranslate2's (nothing after it is tried)."""
    best: tuple[Choice, float] | None = None
    best_cpp: tuple[Choice, float] | None = None
    enough = False
    unfinished: list[tuple[str, dict[str, str]]] = []
    for name, env in settings:
        if (enough or best_cpp is not None) and not _is_cpp(env):
            break
        if stop is not None and stop.is_set():
            unfinished.append((name, env))
            continue
        started = time.monotonic()
        got = probe(folder, env)
        log.info(
            "speech model checked",
            extra={
                "setting": name,
                "compute": got.compute,
                "speed": got.speed,
                "duration_ms": int((time.monotonic() - started) * 1000),
            },
        )
        if not got.ran:
            unfinished.append((name, env))
            continue
        if got.compute is None:
            continue
        speed = got.speed if got.speed is not None else float("inf")
        choice = (Choice(name, dict(env), got.compute), speed)
        if _is_cpp(env):
            if best_cpp is None or speed < best_cpp[1]:
                best_cpp = choice
        elif best is None or speed < best[1]:
            best = choice
        if speed <= (KEEPS_UP if _is_cpp(env) else FAST_ENOUGH):
            enough = True
            if not _is_cpp(env):
                break
    kept = best_cpp or best
    return (kept[0] if kept is not None else None), unfinished


def _probe(
    folder: Path, env: Mapping[str, str], timeout: float = PROBE_TIMEOUT_SECONDS, cpp: Cpp | None = None
) -> Probe:
    """Reads the clip with a setting: whisper.cpp's, or CTranslate2's in a fresh process."""
    if CPP_CODE in env:
        return _probe_cpp(cpp, env[CPP_CODE], timeout) if cpp is not None else Probe(None, ran=False)
    return _probe_ct2(folder, env, timeout)


def _probe_ct2(folder: Path, env: Mapping[str, str], timeout: float) -> Probe:
    """Reads the clip in a fresh process with env (CTranslate2 reads it as it starts)."""
    try:
        done = subprocess.run(  # noqa: S603 # this Python, this module, a folder: no shell
            [sys.executable, "-m", "hiringplug_ai.dictation.check", str(folder)],
            env={**os.environ, **env},
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except Exception:  # did not finish (too slow, crashed, could not start): nothing learnt
        log.warning("the speech model check did not finish", exc_info=True)
        return Probe(None, ran=False)
    if done.returncode != 0:
        log.warning(
            "the speech model check stopped",
            extra={"exit_code": done.returncode, "stderr": done.stderr[-500:]},
        )
        return Probe(None, ran=False)
    lines = done.stdout.strip().splitlines()
    try:
        answer = json.loads(lines[-1]) if lines else None
    except json.JSONDecodeError:
        answer = None
    if not isinstance(answer, dict) or "compute" not in answer:
        return Probe(None, ran=False)  # no answer: nothing learnt
    compute = answer["compute"]
    speed = answer.get("speed")
    if compute is None:
        return Probe(None)  # it read the clip, wrong in each arithmetic
    if compute not in COMPUTES:
        return Probe(None, ran=False)
    return Probe(str(compute), float(speed) if isinstance(speed, int | float) else None)


def _probe_cpp(cpp: Cpp, code: str, timeout: float) -> Probe:
    """Reads the clip with whisper.cpp's processor code in code (each reading a process of its own)."""
    try:
        audio = decode(CLIP)
        took = 0.0
        for _ in range(READINGS):
            started = time.monotonic()
            text = cpp.read(audio, "en", "", threads=reading_threads(cpus()), code=code, timeout=timeout)
            took = time.monotonic() - started
            if not read_right(text):
                return Probe(None)  # one wrong reading is enough
    except Exception:  # stopped (its code is not for this processor), or too slow: nothing learnt
        log.warning("the speech model check did not finish", exc_info=True)
        return Probe(None, ran=False)
    return Probe(CPP_COMPUTE, round(took / CLIP_SECONDS, 2))


def read_right(text: str) -> bool:
    return SAID in text.lower()


def main(argv: list[str]) -> int:
    """In the fresh process: reads the clip, 8-bit then full; prints the first arithmetic reading it right."""
    from faster_whisper import WhisperModel  # noqa: PLC0415 # loaded only here, after the environment is set
    from faster_whisper.audio import decode_audio  # noqa: PLC0415

    folder = Path(argv[1])
    audio = decode_audio(str(CLIP), sampling_rate=16000)
    for compute in COMPUTES:
        model = WhisperModel(str(folder), device="cpu", compute_type=compute, cpu_threads=os.cpu_count() or 2)
        right, took = True, 0.0
        for _ in range(READINGS):
            started = time.monotonic()
            segments, _ = model.transcribe(
                audio, language="en", beam_size=1, max_new_tokens=MAX_TOKENS, condition_on_previous_text=False
            )
            text = " ".join(s.text for s in segments)  # read as it is asked for
            took = time.monotonic() - started
            if not read_right(text):
                right = False
                break  # one wrong reading is enough: the next setting, without waiting
        del model
        if right:
            print(json.dumps({"compute": compute, "speed": round(took / CLIP_SECONDS, 2)}))
            return 0
    print(json.dumps({"compute": None}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
