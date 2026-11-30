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
you") is read twice in a fresh process with each of SETTINGS in turn (they
take effect only when CTranslate2 starts), 8-bit arithmetic then full: both
readings must be right (the code without MKL once read it wrong here, and
right again after, so one right reading proves little). The first that does,
at no more than twice the clip's length, is kept for this worker's life: its
environment is set here before CTranslate2 is first imported. One slower is
kept only if none is faster. When every
setting was tried and none reads it right, dictation says so at once instead
of reading for minutes. When the check itself could not run (no setting's
process finished), nothing is decided: the model reads as it always has.

    python -m hiringplug_ai.dictation.check <model folder>
        reads the clip with this process's environment and prints the result
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

log = logging.getLogger(__name__)

CLIP = Path(__file__).with_name("check.webm")
CLIP_SECONDS = 11.0
# What the clip says (any model, tiny to turbo, reads at least this right).
SAID = "your country"
# A wrong reading writes marks to the model's limit: the check stops it soon.
MAX_TOKENS = 64
# A fresh process loads the model (the first time from disk: about a minute).
PROBE_TIMEOUT_SECONDS = 300
# Read in at most this many seconds per second of speech: fast enough to keep it.
FAST_ENOUGH = 2.0
READINGS = 2  # each must be right
COMPUTES = ("int8", "float32")

# name, the environment CTranslate2 reads when it starts. Intel MKL first:
# what an Intel processor gets by itself and has always read right with
# (others get the code without it, which went wrong on an AMD server); then
# CTranslate2's own choice; then no wider than AVX2, with MKL and without;
# then none wider than SSE4.2.
SETTINGS: tuple[tuple[str, dict[str, str]], ...] = (
    ("Intel MKL", {"CT2_USE_MKL": "1"}),
    ("its own choice", {}),
    (
        "AVX2 with Intel MKL",
        {"CT2_USE_MKL": "1", "CT2_FORCE_CPU_ISA": "AVX2", "MKL_ENABLE_INSTRUCTIONS": "AVX2"},
    ),
    ("AVX2 without Intel MKL", {"CT2_USE_MKL": "0", "CT2_FORCE_CPU_ISA": "AVX2"}),
    # Last: no wide instructions at all (slower, about half the speed).
    (
        "no wide instructions",
        {"CT2_USE_MKL": "1", "CT2_FORCE_CPU_ISA": "GENERIC", "MKL_ENABLE_INSTRUCTIONS": "SSE4_2"},
    ),
)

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


def choose(folder: Path, probe: Callable[[Path, Mapping[str, str]], Probe] | None = None) -> Choice:
    """The first setting reading the clip right, faster than spoken; else the fastest reading it right."""
    probe = probe or _probe
    slow: tuple[Choice, float] | None = None
    ran = False
    for name, env in SETTINGS:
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
        ran = ran or got.ran
        if got.compute is None:
            continue
        chosen = Choice(name, dict(env), got.compute)
        if got.speed is not None and got.speed <= FAST_ENOUGH:
            return chosen
        if slow is None or (got.speed or float("inf")) < slow[1]:
            slow = (chosen, got.speed or float("inf"))
    if slow is not None:
        return slow[0]
    if not ran:
        log.warning("the speech model check could not run: the model reads with its own choice, unchecked")
        return Choice("unchecked", {}, COMPUTES[0])
    log.error("the speech model reads wrong with every setting on this processor: dictation is off")
    return Choice("none")


def _probe(folder: Path, env: Mapping[str, str]) -> Probe:
    """Reads the clip in a fresh process with env (CTranslate2 reads it as it starts)."""
    try:
        done = subprocess.run(  # noqa: S603 # this Python, this module, a folder: no shell
            [sys.executable, "-m", "hiringplug_ai.dictation.check", str(folder)],
            env={**os.environ, **env},
            capture_output=True,
            text=True,
            timeout=PROBE_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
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
            right = right and read_right(text)
        del model
        if right:
            print(json.dumps({"compute": compute, "speed": round(took / CLIP_SECONDS, 2)}))
            return 0
    print(json.dumps({"compute": None}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
