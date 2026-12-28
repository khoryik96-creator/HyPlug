"""The models the fast reader reads with (parakeet.py), loaded on ONNX Runtime."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

import numpy as np

from .audio import SAMPLE_RATE
from .chinese_reader import Chinese, parts_in
from .fetch_parakeet import chinese_folder, malaysian_folder
from .mixed_words import Tokens
from .second_look import English

# As the check names them (parakeet_check.py): Parakeet; the Malaysian one,
# which knows Malay, and Chinese said among other words; the one for Chinese.
ENGLISH, MALAYSIAN, CHINESE = "English", "Malay and Chinese", "Mandarin and Cantonese"

PROCESSOR = "CPUExecutionProvider"

Model = Callable[[np.ndarray], Tokens]
Load = Callable[[Path, int], Model]


@runtime_checkable
class Stoppable(Protocol):
    """A model that can be told, as it reads, that nobody waits for it."""

    def stop(self) -> None: ...


class Wrote(Tokens, Protocol):
    """What the English one makes of a recording: it can be asked how likely
    a name is where it wrote its own words (second_look.py)."""

    def likelier(self, where: range, words: str) -> float: ...


EnglishModel = Callable[[np.ndarray], Wrote]


def load_english(folder: Path, threads: int, *, alone: bool = False) -> EnglishModel:
    return English(_loaded(folder, threads, "nemo-conformer-tdt", alone=alone).asr)


def load_malaysian(folder: Path, threads: int, *, alone: bool = False) -> Model:
    model = _loaded(malaysian_folder(folder), threads, "kaldi-rnnt", alone=alone)
    return lambda audio: model.recognize(audio, sample_rate=SAMPLE_RATE)


def load_chinese(folder: Path, threads: int, *, alone: bool = False) -> Model:
    import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415 # loaded only where the reader is installed

    there = chinese_folder(folder)
    model = str(there / "model.int8.onnx")
    session = onnxruntime.InferenceSession(model, _options(threads, alone=alone), providers=[PROCESSOR])
    return Chinese(session, parts_in(there / "tokens.txt"))


def _loaded(folder: Path, threads: int, kind: str, *, alone: bool) -> Any:
    import onnx_asr  # noqa: PLC0415 # loaded only where the reader is installed

    return onnx_asr.load_model(
        kind,
        str(folder),
        quantization="int8",
        sess_options=_options(threads, alone=alone),
        providers=[PROCESSOR],
    ).with_timestamps()


def overflows(cpuinfo: Path = Path("/proc/cpuinfo")) -> bool:
    """Whether the sums of 8-bit models overflow on this processor: on Intel's
    and AMD's without VNNI (made before 2019 and 2022), and on newer ones where
    a virtual machine hides it. The English model hears nothing at all there."""
    try:
        lines = cpuinfo.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return False
    flags = next((line for line in lines if line.startswith("flags")), "")  # only theirs are called that
    return bool(flags) and "vnni" not in flags


def _options(threads: int, *, alone: bool) -> Any:
    import onnxruntime  # noqa: PLC0415

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
    # Its threads sleep while they wait, leaving the CPUs to Whisper's.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    if overflows():  # those sums in 16 bits there: a little slower, and right
        options.add_session_config_entry("session.x64quantprecision", "1")
    if alone:  # see parakeet.alone()
        options.enable_cpu_mem_arena = options.enable_mem_pattern = False
        options.add_session_config_entry("session.disable_quant_qdq", "1")
    options.log_severity_level = 3
    return options
