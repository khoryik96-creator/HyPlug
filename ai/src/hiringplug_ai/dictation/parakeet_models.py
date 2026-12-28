"""The models the fast reader reads with (parakeet.py), loaded on ONNX Runtime."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from .audio import SAMPLE_RATE
from .fetch_parakeet import malaysian_folder
from .mixed_words import Tokens
from .second_look import English

# As the check names them (parakeet_check.py).
ENGLISH, MALAYSIAN = "English", "Malay and Chinese"

Model = Callable[[np.ndarray], Tokens]
Load = Callable[[Path, int], Model]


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


def _loaded(folder: Path, threads: int, kind: str, *, alone: bool) -> Any:
    import onnx_asr  # noqa: PLC0415 # loaded only where the reader is installed
    import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
    # Its threads sleep while they wait, leaving the CPUs to Whisper's.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    if alone:  # see parakeet.alone()
        options.enable_cpu_mem_arena = options.enable_mem_pattern = False
        options.add_session_config_entry("session.disable_quant_qdq", "1")
    options.log_severity_level = 3
    return onnx_asr.load_model(
        kind,
        str(folder),
        quantization="int8",
        sess_options=options,
        providers=["CPUExecutionProvider"],
    ).with_timestamps()
