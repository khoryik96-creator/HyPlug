"""The 8-bit models' sums, right on every processor (dictation/parakeet_models.py)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import onnxruntime  # type: ignore[import-untyped]
import pytest

from hiringplug_ai.dictation import parakeet_models

PRECISE = "session.x64quantprecision"


@pytest.mark.parametrize(
    ("said", "expected"),
    [
        ("model name\t: AMD EPYC 7763\nflags\t\t: fpu sse4_1 avx avx2 fma\n", True),
        ("model name\t: Intel Xeon 8171M\nflags\t\t: avx2 avx512f avx512bw\n", True),
        ("model name\t: AMD EPYC 9V74\nflags\t\t: avx2 fma\n", True),  # its virtual machine hides it
        ("model name\t: AMD EPYC 9354P\nflags\t\t: avx2 avx512f avx512_vnni\n", False),
        ("model name\t: Intel Core Ultra 7\nflags\t\t: avx2 avx_vnni\n", False),
        ("Features\t: fp asimd asimddp\n", False),  # an ARM one
        (None, False),
    ],
)
def test_the_processors_whose_sums_overflow(tmp_path: Path, said: str | None, expected: bool) -> None:
    cpuinfo = tmp_path / "cpuinfo"
    if said is not None:
        cpuinfo.write_text(said, encoding="utf-8")
    assert parakeet_models.overflows(cpuinfo) is expected


def test_only_there_are_they_done_in_more_bits(monkeypatch: pytest.MonkeyPatch) -> None:
    # Where they do not overflow, it takes twice as long and hears the same.
    monkeypatch.setattr(parakeet_models, "overflows", lambda: True)
    options = parakeet_models._options(1, alone=True)
    assert options.get_session_config_entry(PRECISE) == "1"
    monkeypatch.setattr(parakeet_models, "overflows", lambda: False)
    with pytest.raises(RuntimeError, match=PRECISE):
        parakeet_models._options(1, alone=True).get_session_config_entry(PRECISE)


def test_the_sums_are_right_on_this_processor() -> None:
    # The largest an 8-bit model has: on one without VNNI each two of them
    # overflow (most of GitHub's machines are such).
    model = _multiplies(np.full((64, 16), 127, dtype=np.int8))
    options = parakeet_models._options(1, alone=True)
    session = onnxruntime.InferenceSession(model, options, providers=[parakeet_models.PROCESSOR])
    (sums,) = session.run(None, {"heard": np.full((3, 64), 255, dtype=np.uint8)})
    assert sums.shape == (3, 16)
    assert set(sums.flat) == {64 * 255 * 127}


def _multiplies(weights: np.ndarray) -> bytes:
    """A model (ONNX's own file format) that multiplies what is heard with these."""
    rows, columns = weights.shape
    node = _field(1, "heard") + _field(1, "weights") + _field(2, "sums") + _field(4, "MatMulInteger")
    kept = _field(1, rows) + _field(1, columns) + _field(2, 3) + _field(8, "weights")
    kept += _field(9, weights.tobytes())
    graph = _field(1, node) + _field(2, "multiplies") + _field(5, kept)
    graph += _field(11, _value("heard", 2, (3, rows))) + _field(12, _value("sums", 6, (3, columns)))
    return _field(1, 8) + _field(8, _field(1, "") + _field(2, 13)) + _field(7, graph)


def _value(name: str, kind: int, shape: tuple[int, ...]) -> bytes:
    dims = b"".join(_field(1, _field(1, size)) for size in shape)
    return _field(1, name) + _field(2, _field(1, _field(1, kind) + _field(2, dims)))


def _field(number: int, value: int | str | bytes) -> bytes:
    if isinstance(value, int):
        return _varint(number << 3) + _varint(value)
    held = value.encode() if isinstance(value, str) else value
    return _varint(number << 3 | 2) + _varint(len(held)) + held


def _varint(value: int) -> bytes:
    out = b""
    while value > 0x7F:
        out += bytes([value & 0x7F | 0x80])
        value >>= 7
    return out + bytes([value])
