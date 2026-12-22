"""The speech check with whisper.cpp built (dictation/check.py): on an AMD
processor whisper.cpp is tried first, and one that reads right is never left
for being slow on a busy server (an update building, a call being read); on
an Intel processor MKL comes first."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from hiringplug_ai.dictation import check, cpp
from hiringplug_ai.dictation.check import Choice, Probe
from hiringplug_ai.dictation.cpp import Cpp

from .test_dictation_cpp import Fake, built  # noqa: F401 - whisper.cpp built, its whisper-cli a stand-in


class Probes:
    def __init__(self, *answers: Probe) -> None:
        self.answers = list(answers)
        self.asked: list[str] = []

    def __call__(self, _folder: Path, env: Any) -> Probe:
        self.asked.append(env.get(cpp.CODE, "ct2"))
        return self.answers.pop(0) if self.answers else Probe(None)


def test_on_an_amd_processor_whisper_cpp_is_tried_first_and_its_faster_code_kept(
    built: tuple[Cpp, Fake],  # noqa: F811
) -> None:
    whisper, _ = built
    probes = Probes(Probe(cpp.COMPUTE, 0.9), Probe(cpp.COMPUTE, 0.6))
    got = check.choose(Path("/m"), probes, check.OTHER_SETTINGS, cpp=whisper)
    assert got == Choice("whisper.cpp no wider than AVX2", {cpp.CODE: "avx2"}, cpp.COMPUTE)
    assert probes.asked == ["all", "avx2"], "both its codes read; CTranslate2's settings not needed"

    wrong_then_right = Probes(Probe(None), Probe(None), Probe("int8", 0.4))
    got = check.choose(Path("/m"), wrong_then_right, check.OTHER_SETTINGS, cpp=whisper)
    assert (got.name, got.compute) == ("oneDNN no wider than AVX2", "int8"), "it read wrong: the next setting"


def test_a_busy_check_never_leaves_whisper_cpp_for_being_slow(built: tuple[Cpp, Fake]) -> None:  # noqa: F811
    whisper, _ = built
    # Checked while the server is busy (an update building, a call being
    # read): whisper.cpp reads right but slower than speech. It is kept, the
    # faster of its two codes, and CTranslate2's settings (which read wrong on
    # other makers' processors) are not tried at all.
    probes = Probes(Probe(cpp.COMPUTE, 1.7), Probe(cpp.COMPUTE, 1.6), Probe("int8", 0.4))
    got = check.choose(Path("/m"), probes, check.OTHER_SETTINGS, cpp=whisper)
    assert got == Choice("whisper.cpp no wider than AVX2", {cpp.CODE: "avx2"}, cpp.COMPUTE)
    assert got.sure
    assert probes.asked == ["all", "avx2"]

    # One code read wrong, the other right but slowly: still whisper.cpp.
    probes = Probes(Probe(None), Probe(cpp.COMPUTE, 3.0), Probe("int8", 0.4))
    assert (
        check.choose(Path("/m"), probes, check.OTHER_SETTINGS, cpp=whisper).name
        == "whisper.cpp no wider than AVX2"
    )


def test_a_whisper_cpp_too_busy_to_finish_is_tried_again_before_another_is_kept(
    built: tuple[Cpp, Fake],  # noqa: F811
) -> None:
    whisper, _ = built
    # Both of its readings timed out on a busy server; oneDNN read right. The
    # longer try reads whisper.cpp right: it is kept.
    first = Probes(Probe(None, ran=False), Probe(None, ran=False), Probe("int8", 0.4))
    longer = Probes(Probe(cpp.COMPUTE, 1.2))
    got = check.choose(Path("/m"), first, check.OTHER_SETTINGS, retry=longer, cpp=whisper)
    assert got.name == "whisper.cpp"
    assert longer.asked == ["all", "avx2"]
    assert got.sure, "every setting finished on the longer try"

    # Still not finishing: oneDNN for now, not remembered either.
    first = Probes(Probe(None, ran=False), Probe(None, ran=False), Probe("int8", 0.4))
    still = Probes(Probe(None, ran=False), Probe(None, ran=False))
    got = check.choose(Path("/m"), first, check.OTHER_SETTINGS, retry=still, cpp=whisper)
    assert got.name == "oneDNN no wider than AVX2"
    assert not got.sure


def test_on_an_intel_processor_mkl_is_kept_before_whisper_cpp_is_tried(
    built: tuple[Cpp, Fake],  # noqa: F811
) -> None:
    whisper, _ = built
    probes = Probes(Probe("int8", 0.3))
    assert check.choose(Path("/m"), probes, check.SETTINGS, cpp=whisper).name == "Intel MKL"
    assert probes.asked == ["ct2"]


def test_whisper_cpps_settings_are_passed_over_when_it_is_not_built() -> None:
    probes = Probes()
    check.choose(Path("/m"), probes, check.OTHER_SETTINGS)
    assert "all" not in probes.asked
    assert "avx2" not in probes.asked
    assert check._probe(Path("/m"), {cpp.CODE: "all"}) == Probe(None, ran=False)
