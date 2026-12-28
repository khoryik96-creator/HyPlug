"""What the English reader makes of the known clip on this machine, and how fast each model's sums are."""
import functools, json, multiprocessing as mp, statistics, sys, time
from pathlib import Path

import numpy as np
from hiringplug_ai.dictation import check, parakeet
from hiringplug_ai.dictation.audio import SAMPLE_RATE, decode

folder, name = Path(sys.argv[1]), sys.argv[2]
clip = decode(check.CLIP)
none = lambda name: {"load_malaysian": None} | ({"load_chinese": None} if name == "now" else {})


def reads():
  for how, make in (("alone", parakeet.alone), ("as the worker does", parakeet.Parakeet)):
    reader = make(folder, **none(name))
    model = reader._get_model()
    for n in range(2):
        began = time.monotonic(); got = model(clip); took = time.monotonic() - began
        likely = got.logprobs or [0]
        heard = reader.read(clip)
        print(f"PROBE {name}, {how}: {took:.2f} s, mean {sum(likely)/len(likely):.3f}, least {min(likely):.2f}, sure {heard.sure}, right {check.read_right(heard.text)}: {got.text!r}", flush=True)


def small_sums():
    import onnxruntime
    sys.path.insert(0, "tests")
    from test_dictation_parakeet_models import _multiplies
    from hiringplug_ai.dictation import parakeet_models as pm
    print("PROBE overflows here:", pm.overflows())
    for precise in ("0", "1"):
        o = onnxruntime.SessionOptions(); o.add_session_config_entry("session.x64quantprecision", precise)
        m = onnxruntime.InferenceSession(_multiplies(np.full((64, 16), 127, dtype=np.int8)), o, providers=["CPUExecutionProvider"])
        (got,) = m.run(None, {"heard": np.full((3, 64), 255, dtype=np.uint8)})
        print(f"PROBE small sums, precise {precise}: {sorted(set(got.flat.__iter__()))[:4]} (right: {64*255*127})", flush=True)


def ways():
    from hiringplug_ai.dictation import parakeet_models as pm
    made = pm._options
    for precise in ("0", "1"):
        for qdq in ("0", "1"):
            def options(threads, *, alone, precise=precise, qdq=qdq):
                o = made(threads, alone=alone)
                o.add_session_config_entry("session.x64quantprecision", precise)
                o.add_session_config_entry("session.disable_quant_qdq", qdq)
                return o
            pm._options = options
            for what, load in (("english", pm.load_english), ("malaysian", pm.load_malaysian), ("chinese", pm.load_chinese)):
                began = time.monotonic(); m = load(folder, 1, alone=True); loaded = time.monotonic() - began
                m(clip); began = time.monotonic(); got = m(clip); took = time.monotonic() - began
                likely = got.logprobs or [0]
                print(f"PROBE way precise {precise}, disable_quant_qdq {qdq}, {what}: loaded {loaded:.1f} s, {took:.2f} s, mean {sum(likely)/len(likely):.4f}: {got.text!r}", flush=True)
                del m
    pm._options = made


def session(file, threads=1):
    import onnxruntime
    o = onnxruntime.SessionOptions(); o.intra_op_num_threads = threads; o.inter_op_num_threads = 1
    o.enable_cpu_mem_arena = o.enable_mem_pattern = False
    o.add_session_config_entry("session.disable_quant_qdq", "1")
    from hiringplug_ai.dictation import parakeet_models as pm
    if getattr(pm, "overflows", lambda: False)():
        o.add_session_config_entry("session.x64quantprecision", "1")
    return onnxruntime.InferenceSession(str(file), o, providers=["CPUExecutionProvider"])


def english():
    m = session(folder / "encoder-model.int8.onnx"); frames = 2001
    x = {"audio_signal": np.random.default_rng(0).normal(size=(1, 128, frames)).astype(np.float32), "length": np.array([frames], dtype=np.int64)}
    return lambda: m.run(None, x)


def chinese():
    from hiringplug_ai.dictation.parakeet_models import load_chinese
    m = load_chinese(folder, 1, alone=True); piece = np.tile(clip, 2)[: 20 * SAMPLE_RATE]
    return lambda: m(piece)


def malaysian():
    from hiringplug_ai.dictation.parakeet_models import load_malaysian
    m = load_malaysian(folder, 1, alone=True); piece = np.tile(clip, 2)[: 20 * SAMPLE_RATE]
    return lambda: m(piece)


def one(make, gate, out, times):
    run = make(); run(); gate.wait(); took = []
    for _ in range(times):
        began = time.monotonic(); run(); took.append(time.monotonic() - began)
    out.put(took)


def at_once(make, many, times=3):
    gate, out = mp.Barrier(many), mp.Queue()
    ps = [mp.Process(target=one, args=(make, gate, out, times)) for _ in range(many)]
    [p.start() for p in ps]; got = [out.get() for _ in ps]; [p.join() for p in ps]
    every = [t for ts in got for t in ts]
    return min(every), statistics.median(every)


if __name__ == "__main__":
    if name == "now":
        small_sums()
        ways()
        mp.set_start_method("spawn")
        for make in (english, chinese, malaysian):
            print("PROBE sums", make.__name__, "; ".join(f"{n} at once: least {a:.2f} middle {b:.2f}" for n in (1, 2, 3) for a, b in [at_once(make, n)]), flush=True)
