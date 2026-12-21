"""Dictation read by whisper.cpp (dictation/cpp.py): the same Whisper model
with its own maths, at full speed on AMD processors, where Intel MKL read at
a quarter of the speed of speech and the other settings wrote "!!!!".

whisper-cli is stood in for by a small script that notes how it was run; the
last test reads the known clip with the real one (deploy/whisper-cpp.sh)."""

from __future__ import annotations

import functools
import json
import logging
import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai import worker
from hiringplug_ai.config import load_config
from hiringplug_ai.dictation import audio, check, cpp, fetch, folder
from hiringplug_ai.dictation.check import Choice, Probe
from hiringplug_ai.dictation.cpp import Cpp, CppError
from hiringplug_ai.dictation.engine import SAMPLE_RATE, UNREADABLE, Engine

FAKE_CLI = """#!{python}
import io, json, os, sys, time, wave
args = sys.argv[1:]
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake.json")) as f:
    how = json.load(f)
given = args[args.index("--file") + 1]
data = sys.stdin.buffer.read() if given == "-" else open(given, "rb").read()
with wave.open(io.BytesIO(data)) as w:
    heard = [w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()]
with open(how["record"], "a") as f:
    f.write(json.dumps({{"argv": args, "cwd": os.getcwd(), "pid": os.getpid(), "wav": heard,
        "env": sorted(os.environ), "threads": os.environ.get("OPENBLAS_NUM_THREADS")}}) + "\\n")
time.sleep(how.get("sleep", 0))
sys.stderr.write("whisper_init_from_file: loading model\\n")
# As whisper-cli: reading standard input, it writes its words only as an output asked for.
if given != "-" or "--output-txt" in args:
    sys.stdout.buffer.write(how.get("say", "").encode("utf-8"))
sys.exit(how.get("exit", 0))
"""


class Fake:
    """How the stand-in whisper-cli answers (a file beside it: it gets none of
    the worker's environment), and each time it was run."""

    def __init__(self, folder: Path, record: Path) -> None:
        self.folder, self.record = folder, record
        self.set()

    def set(self, **how: Any) -> None:
        (self.folder / "fake.json").write_text(
            json.dumps({"record": str(self.record), **how}), encoding="utf-8"
        )

    def runs(self) -> list[dict[str, Any]]:
        if not self.record.exists():
            return []
        return [json.loads(line) for line in self.record.read_text(encoding="utf-8").splitlines()]


@pytest.fixture
def built(tmp_path: Path) -> tuple[Cpp, Fake]:
    """whisper.cpp built in a folder (its whisper-cli a stand-in) and the model beside it."""
    home, models = tmp_path / "whisper.cpp", tmp_path / "models"
    for sub in ("bin", "all", "avx2"):
        (home / sub).mkdir(parents=True)
    cli = home / "bin" / "whisper-cli"
    cli.write_text(FAKE_CLI.format(python=sys.executable), encoding="utf-8")
    cli.chmod(0o755)
    models.mkdir()
    (models / fetch.GGML["tiny"][0]).write_bytes(b"model")
    (models / fetch.VAD[0]).write_bytes(b"vad")
    found = Cpp.found(home, models, "tiny")
    assert found is not None
    return found, Fake(home / "bin", tmp_path / "runs.jsonl")


def sound(seconds: float) -> np.ndarray:
    return np.zeros(int(SAMPLE_RATE * seconds), dtype=np.float32)


def nothing_on_disk(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fails whatever writes a temporary file: the recording must not be on disk."""

    def refused(*_a: Any, **_kw: Any) -> Any:
        pytest.fail("the recording was written to disk")

    for name in ("TemporaryDirectory", "NamedTemporaryFile", "mkstemp", "mkdtemp"):
        monkeypatch.setattr(tempfile, name, refused)


def test_a_recording_is_read_by_whisper_cli_as_faster_whisper_reads_it(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    whisper, fake = built
    fake.set(say=" Notice period one month.\n Expected salary negotiable.\n")
    nothing_on_disk(monkeypatch)
    text = whisper.read(sound(3), "ms", "Siti Aisyah", threads=6, code="avx2")
    assert text == "Notice period one month. Expected salary negotiable."
    (run,) = fake.runs()
    args = run["argv"]

    def value(flag: str) -> str:
        return str(args[args.index(flag) + 1])

    assert (value("--language"), value("--threads"), run["threads"]) == ("ms", "6", "6")
    assert (value("--beam-size"), value("--best-of"), value("--max-context")) == ("1", "1", "0")
    assert value("--prompt") == "Siti Aisyah", "the hints, as faster-whisper's initial prompt"
    assert value("--model") == str(whisper.model)
    assert value("--vad-model") == str(whisper.vad)
    assert {"--vad", "--suppress-nst", "--no-timestamps", "--no-prints"} <= set(args), (
        "silences skipped and nothing but speech written, as faster-whisper does"
    )
    assert (value("--vad-min-silence-duration-ms"), value("--vad-speech-pad-ms")) == ("2000", "400"), (
        "faster-whisper's margins: no word's edge cut at a short pause"
    )
    assert value("--file") == "-", "the recording on its standard input, never on disk"
    assert value("--audio-ctx") == "768", "heard as 12 s (10 at least, 2 to spare) in blocks of 256, not 30 s"
    assert run["cwd"] == str(whisper.home / "avx2"), "the processor code is the folder it runs in"
    assert run["wav"] == [1, 2, SAMPLE_RATE, SAMPLE_RATE * 3], "16-bit mono at 16 kHz, all of it"
    assert Path(value("--model")).is_absolute()
    assert Path(whisper.command("en", "", 1)[0]).is_absolute(), "it runs in another folder"

    whisper.read(sound(1), "en", "", threads=2, code="all")
    assert "--prompt" not in fake.runs()[1]["argv"], "no hints, no prompt"
    with pytest.raises(ValueError, match="processor code"):
        whisper.read(sound(1), "en", "", threads=2, code="../bin")


def test_whisper_cli_gets_none_of_the_workers_settings(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    whisper, fake = built
    monkeypatch.setenv("HP_AI_PROVIDER_KEY", "sk-not-for-whisper")
    monkeypatch.setenv("HP_AI_DATABASE_URL", "postgres://hp_ai:secret@db/hiringplug")
    whisper.read(sound(1), "en", "", threads=3, code="all")
    (run,) = fake.runs()
    assert not [k for k in run["env"] if k.startswith("HP_")], "no key or password reaches it"
    assert {"OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "OPENBLAS_THREAD_TIMEOUT"} <= set(run["env"]), (
        "its threads, and OpenBLAS's sleeping as soon as their sum is done"
    )


def test_a_piece_is_heard_at_its_own_length_and_a_long_recording_whole(built: tuple[Cpp, Fake]) -> None:
    whisper, fake = built
    for seconds in (3, 13.5, 20, 23, 24, 60):
        whisper.read(sound(seconds), "en", "", threads=2, code="all")
    heard = [
        r["argv"][r["argv"].index("--audio-ctx") + 1] if "--audio-ctx" in r["argv"] else None
        for r in fake.runs()
    ]
    # 50 steps a second, from 10 s, 2 s to spare (the speech finder's margins never cut a word), in
    # whisper.cpp's blocks of 256 (its attention reads whole blocks: no empty steps in the last one).
    assert heard == ["768", "1024", "1280", "1280", None, None], "past 1280: Whisper's whole 30 s window"
    assert cpp.audio_context(60) is None


def test_whisper_cpp_leaves_one_cpu_to_the_rest_of_the_server(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    # Its threads wait for each other at every step: one held up elsewhere holds up all.
    assert [cpp.reading_threads(n) for n in (1, 2, 3, 4, 8, 16)] == [1, 2, 2, 3, 7, 15]
    whisper, fake = built
    fake.set(say="ask what you can do for your country")
    monkeypatch.setattr(os, "process_cpu_count", lambda: 8, raising=False)  # the CPUs this process may use
    monkeypatch.setattr(os, "cpu_count", lambda: 64)  # the host's: not these
    assert check._probe_cpp(whisper, "all", 60).compute == cpp.COMPUTE
    assert {r["threads"] for r in fake.runs()} == {"7"}, "the speech check reads as recordings are read"


def test_its_words_are_read_as_utf8(built: tuple[Cpp, Fake]) -> None:
    whisper, fake = built
    fake.set(say=" 通知期一个月。\n Tempoh notis sebulan.\n")
    assert whisper.read(sound(1), "zh", "", threads=2, code="all") == "通知期一个月。 Tempoh notis sebulan."


def test_a_lease_lost_while_whisper_cli_reads_stops_it(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    whisper, fake = built
    fake.set(sleep=60)
    monkeypatch.setattr(cpp, "POLL_SECONDS", 0.1)
    monkeypatch.setattr(cpp, "ALIVE_SECONDS", 0.2)
    kept: list[float] = []

    def alive() -> None:
        kept.append(time.monotonic())
        if len(kept) == 3:
            raise RuntimeError("lease lost")

    started = time.monotonic()
    with pytest.raises(RuntimeError, match="lease lost"):
        whisper.read(sound(2), "en", "", alive, threads=2, code="all")
    assert time.monotonic() - started < 10, "stopped at once, not read to the end"
    assert len(kept) == 3, "the lease was kept while it read"
    with pytest.raises(ProcessLookupError):
        os.kill(fake.runs()[0]["pid"], 0)  # gone


def test_the_lease_is_renewed_now_and_then_not_at_every_look(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    whisper, fake = built
    fake.set(sleep=1.2)
    monkeypatch.setattr(cpp, "POLL_SECONDS", 0.05)
    monkeypatch.setattr(cpp, "ALIVE_SECONDS", 0.5)
    kept: list[float] = []
    whisper.read(sound(1), "en", "", lambda: kept.append(time.monotonic()), threads=2, code="all")
    assert 1 <= len(kept) <= 3, (
        f"a write to the database every half second here, not at each look ({len(kept)})"
    )


def test_a_reading_that_takes_too_long_is_stopped(
    built: tuple[Cpp, Fake], monkeypatch: pytest.MonkeyPatch
) -> None:
    whisper, fake = built
    fake.set(sleep=60)
    monkeypatch.setattr(cpp, "POLL_SECONDS", 0.2)
    with pytest.raises(CppError, match="took over 1 seconds"):
        whisper.read(sound(1), "en", "", threads=2, code="all", timeout=0.5)
    with pytest.raises(ProcessLookupError):
        os.kill(fake.runs()[0]["pid"], 0)


def test_whisper_cli_stopping_is_an_error_and_what_was_said_is_never_logged(
    built: tuple[Cpp, Fake], caplog: pytest.LogCaptureFixture
) -> None:
    whisper, fake = built
    fake.set(exit=132, say="her salary is eight thousand")  # 132: an instruction this processor lacks
    with caplog.at_level(logging.DEBUG), pytest.raises(CppError, match="exit code 132"):
        whisper.read(sound(1), "en", "", threads=2, code="all")
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "whisper.cpp stopped" in logged
    assert "salary" not in logged
    assert "eight thousand" not in logged


def test_whisper_cpp_is_used_only_when_it_is_built_with_its_model(tmp_path: Path) -> None:
    assert Cpp.found(None, tmp_path, "turbo") is None, "not built"
    assert Cpp.found(tmp_path, tmp_path, "turbo") is None, "nothing in its folder"
    for name in ("turbo", "small", "tiny"):
        files = {f for _repo, _revision, f, _sha in fetch.sources(name)}
        assert {fetch.GGML[name][0], fetch.VAD[0], "model.bin"} <= files, "fetched with the model, pinned"


def test_turbo_is_read_by_whisper_cpp_with_8_bit_weights() -> None:
    """8-bit turbo read a 22-second recording in 5.8 s where 5-bit took 9.2
    (AVX-512, as on the owner's server), and as fast with AVX2: words come
    back sooner, as accurately."""
    name, _sha = fetch.GGML["turbo"]
    assert name == "ggml-large-v3-turbo-q8_0.bin"


def test_the_recording_is_decoded_as_faster_whisper_decodes_it() -> None:
    from faster_whisper.audio import decode_audio  # noqa: PLC0415 # the reference

    ours = audio.decode(check.CLIP.read_bytes())
    theirs = decode_audio(str(check.CLIP), sampling_rate=SAMPLE_RATE)
    assert abs(len(ours) - len(theirs)) <= SAMPLE_RATE // 100
    n = min(len(ours), len(theirs))
    assert np.allclose(ours[:n], theirs[:n], atol=1e-3)
    with pytest.raises(Exception):  # noqa: B017, PT011 # whatever FFmpeg raises: not a recording
        audio.decode(b"not a recording")


class Probes:
    def __init__(self, *answers: Probe) -> None:
        self.answers = list(answers)
        self.asked: list[str] = []

    def __call__(self, _folder: Path, env: Any) -> Probe:
        self.asked.append(env.get(cpp.CODE, "ct2"))
        return self.answers.pop(0) if self.answers else Probe(None)


def test_on_an_amd_processor_whisper_cpp_is_tried_first_and_its_faster_code_kept(
    built: tuple[Cpp, Fake],
) -> None:
    whisper, _ = built
    probes = Probes(Probe(cpp.COMPUTE, 0.9), Probe(cpp.COMPUTE, 0.6))
    got = check.choose(Path("/m"), probes, check.OTHER_SETTINGS, cpp=whisper)
    assert got == Choice("whisper.cpp no wider than AVX2", {cpp.CODE: "avx2"}, cpp.COMPUTE)
    assert probes.asked == ["all", "avx2"], "both its codes read; CTranslate2's settings not needed"

    wrong_then_right = Probes(Probe(None), Probe(None), Probe("int8", 0.4))
    got = check.choose(Path("/m"), wrong_then_right, check.OTHER_SETTINGS, cpp=whisper)
    assert (got.name, got.compute) == ("oneDNN no wider than AVX2", "int8"), "it read wrong: the next setting"


def test_a_busy_check_never_leaves_whisper_cpp_for_being_slow(built: tuple[Cpp, Fake]) -> None:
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
    built: tuple[Cpp, Fake],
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


def test_on_an_intel_processor_mkl_is_kept_before_whisper_cpp_is_tried(built: tuple[Cpp, Fake]) -> None:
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


class Says:
    """A stand-in for whisper.cpp: what it answers, and how it was asked."""

    def __init__(self, answer: str | Exception, clip: str | None = None) -> None:
        self.answer, self.clip = answer, clip
        self.asked: list[tuple[str, int, str]] = []
        self.at_once = self.most_at_once = 0

    def read(self, sound_: np.ndarray, language: str, hints: str, alive: Any = None, **kw: Any) -> str:
        self.at_once += 1
        self.most_at_once = max(self.most_at_once, self.at_once)
        try:
            time.sleep(0.05)
            self.asked.append((language, kw["threads"], kw["code"]))
            is_clip = len(sound_) == int(check.CLIP_SECONDS * SAMPLE_RATE)
            answer = self.clip if is_clip and self.clip is not None else self.answer
            if isinstance(answer, Exception):
                raise answer
            return answer
        finally:
            self.at_once -= 1


def never_loads(*_args: Any) -> Any:
    pytest.fail("whisper.cpp was chosen: faster-whisper's model is never loaded")


def decoded(data: bytes) -> np.ndarray:
    return sound(check.CLIP_SECONDS if data == check.CLIP.read_bytes() else 3)


def test_with_whisper_cpp_chosen_recordings_are_read_by_it_one_at_a_time_all_threads_but_one() -> None:

    says = Says("Notice period one month.")
    eng = Engine(
        Path("/m"),
        threads=8,
        readers=2,
        load=never_loads,
        decode=decoded,
        prepare=lambda _f: Choice("whisper.cpp", {cpp.CODE: "all"}, cpp.COMPUTE),
        cpp=says,  # type: ignore[arg-type]
    )
    eng.warm()
    got: list[Any] = []

    def speak() -> None:
        got.append(eng.read(b"webm", "zh", "", 600))

    readers = [threading.Thread(target=speak) for _ in range(3)]
    for r in readers:
        r.start()
    for r in readers:
        r.join()
    assert [g.text for g in got] == ["Notice period one month."] * 3
    assert says.asked == [("zh", 7, "all")] * 3, "one of the 8 CPUs left to the rest of the server"
    assert says.most_at_once == 1, "one at a time, each with all the threads but one"
    assert not eng.loaded


@pytest.mark.parametrize("answer", ["!" * 25, CppError("whisper.cpp stopped (exit code 132)")])
def test_when_whisper_cpp_goes_wrong_on_the_clip_too_the_check_is_made_again_without_it(
    answer: str | Exception,
) -> None:
    says = Says(answer)
    asked: list[dict[str, Any]] = []
    loads: list[str] = []

    def prepare(_folder: Path, **kw: Any) -> Choice:
        asked.append(kw)
        if "cpp" in kw:
            return Choice("Intel MKL", {}, "int8")
        return Choice("whisper.cpp", {cpp.CODE: "all"}, cpp.COMPUTE)

    class Model:
        def transcribe(self, *_a: Any, **_kw: Any) -> tuple[list[Any], None]:
            return [type("S", (), {"text": " Read again. "})()], None

    def load(_folder: Path, _threads: int, compute: str) -> Model:
        loads.append(compute)
        return Model()

    eng = Engine(Path("/m"), load=load, decode=decoded, prepare=prepare, cpp=says)  # type: ignore[arg-type]
    got = eng.read(b"webm", "en", "", 600)
    assert got.text == "Read again.", "read again, with what the check chose without whisper.cpp"
    assert asked == [{}, {"cpp": None}]
    assert loads == ["int8"]
    assert eng.read(b"webm", "en", "", 600).text == "Read again.", "kept for the worker's life"
    assert len(says.asked) == 2, "the recording and the clip; never again"


def test_an_answer_gone_wrong_while_whisper_cpp_still_reads_the_clip_is_the_recordings() -> None:
    says = Says("!!!!!!!!!!!!!!!!!!!!!!!!!", clip="ask not what your country can do for you")
    eng = Engine(
        Path("/m"),
        load=never_loads,
        decode=decoded,
        prepare=lambda _f: Choice("whisper.cpp", {cpp.CODE: "all"}, cpp.COMPUTE),
        cpp=says,  # type: ignore[arg-type]
    )
    got = eng.read(b"webm", "en", "", 600)
    assert (got.text, got.error) == (None, UNREADABLE)
    assert eng.cpp_code == "all", "kept: the recording was the trouble, not whisper.cpp"


def test_whisper_cpp_reads_the_known_clip_right() -> None:
    """The real whisper-cli (deploy/whisper-cpp.sh) with the tiny model."""
    if os.environ.get("HP_SKIP_DICTATION_TESTS") == "1":
        pytest.skip("HP_SKIP_DICTATION_TESTS=1")
    where = folder.default_folder({"HP_AI_DICTATION_MODEL": "tiny"})
    home = folder.cpp_home()
    whisper = Cpp.found(home, where, "tiny")
    if whisper is None:
        pytest.fail(
            f"whisper.cpp or the tiny model's GGML files are missing (whisper.cpp: {home}, model: {where}): "
            "run `task setup` (it builds whisper.cpp into ai/.whisper.cpp and fetches the files)"
        )
    for code in cpp.CODES:
        assert check.read_right(whisper.read(audio.decode(check.CLIP), "en", "", threads=2, code=code)), code
    assert whisper.read(sound(5), "en", "", threads=2, code="all") == "", "silence: nothing made up"
    # A longer piece is heard to its end: the clip twice, 3 s apart (25 s in all).
    clip = audio.decode(check.CLIP)
    once = whisper.read(clip, "en", "", threads=2, code="all").lower().count(check.SAID)
    twice = whisper.read(np.concatenate([clip, sound(3), clip]), "en", "", threads=2, code="all")
    assert twice.lower().count(check.SAID) > once, "its second half read too"
    got = check.choose(where, settings=check.OTHER_SETTINGS, cpp=whisper)
    assert got.name.startswith("whisper.cpp")
    assert got.compute == cpp.COMPUTE


def test_the_worker_gives_whisper_cpp_to_the_check_and_to_the_engine(
    built: tuple[Cpp, Fake], tmp_path: Path
) -> None:
    whisper, _ = built
    (whisper.model.parent / "model.bin").write_bytes(b"faster-whisper's")
    env = {
        "HP_AI_DATABASE_URL": "postgresql://ai@localhost/hp",
        "HP_AI_DICTATION_MODEL": "tiny",
        "HP_AI_DICTATION_MODEL_DIR": str(whisper.model.parent),
        "HP_AI_DICTATION_CPP": str(whisper.home),
    }
    stop = threading.Event()
    eng = worker.speech_engine(load_config(env), stop)
    assert eng is not None
    assert eng.cpp == whisper, "the engine reads with it once chosen"
    assert isinstance(eng._prepare, functools.partial)
    assert eng._prepare.keywords == {"stop": stop, "cpp": whisper}, "the check may choose it"

    eng = worker.speech_engine(load_config({**env, "HP_AI_DICTATION_CPP": str(tmp_path / "none")}), stop)
    assert eng is not None
    assert eng.cpp is None
    assert eng._prepare.keywords["cpp"] is None  # type: ignore[union-attr]
    empty = tmp_path / "empty"
    empty.mkdir()
    assert worker.speech_engine(load_config({**env, "HP_AI_DICTATION_MODEL_DIR": str(empty)}), stop) is None
