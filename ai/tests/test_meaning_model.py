"""The meaning model reads texts in batches of about the same length (a
batch is padded to its longest): each text reads the same however it is
batched, and comes back in the order asked for."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import numpy as np
import pytest

from hiringplug_ai.meaning import model as meaning_model


@pytest.fixture(scope="module")
def model() -> meaning_model.MeaningModel:
    if os.environ.get("HP_SKIP_MEANING_TESTS") == "1":
        pytest.skip("HP_SKIP_MEANING_TESTS=1")
    loaded = meaning_model.load()
    if loaded is None:
        pytest.fail("the meaning model is not installed: run `task setup` (or set HP_SKIP_MEANING_TESTS=1)")
    return loaded


def test_texts_come_back_in_the_order_asked_whatever_their_length(model: meaning_model.MeaningModel) -> None:
    texts = [
        "Accountant",
        "Ran full sets of accounts for twelve SME clients, month-end closing and audits " * 4,
        "",
        "Recruiter",
        "Hired 120 engineers a year for a bank",
    ] * 9  # more than one batch
    together = model.embed(texts)
    assert together.shape == (len(texts), meaning_model.DIMENSIONS)
    for i, text in enumerate(texts[:5]):
        alone = model.embed([text])[0]
        assert np.allclose(together[i], alone, atol=1e-4), text[:20]
    assert np.allclose(together[0], together[5]), "the same text, the same reading"


def test_reading_the_settings_or_fetching_the_model_never_loads_the_onnx_runtime() -> None:
    import subprocess  # noqa: PLC0415

    code = (
        "import sys, hiringplug_ai.config, hiringplug_ai.meaning.fetch; print('onnxruntime' in sys.modules)"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)  # noqa: S603
    assert out.stdout.strip() == "False"


def test_without_the_onnx_runtime_search_by_meaning_is_off_not_the_worker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in meaning_model.FILES:
        (tmp_path / name).write_bytes(b"x")
    assert meaning_model.installed(tmp_path)
    monkeypatch.setitem(sys.modules, "onnxruntime", None)  # importing it raises ImportError
    assert meaning_model.load(tmp_path) is None


def test_a_model_without_its_weights_beside_it_is_not_installed(tmp_path: Path) -> None:
    """model.onnx reads its weights from model.onnx_data beside it: without
    them (an older model's folder, a download cut short) it is not there."""
    (tmp_path / "model.onnx").write_bytes(b"x")
    (tmp_path / "tokenizer.json").write_text("{}")
    assert not meaning_model.installed(tmp_path)
    assert meaning_model.load(tmp_path) is None


def test_what_is_searched_for_is_read_with_the_models_instruction(model: meaning_model.MeaningModel) -> None:
    asked = model.embed(["headhunter for finance roles", "Accountant"], query=True)
    assert np.allclose(asked[1], model.embed([meaning_model.QUERY + "Accountant"])[0], atol=1e-4)
    assert not np.allclose(asked[1], model.embed(["Accountant"])[0], atol=1e-2), "a CV is read as it is"
    assert asked.shape == (2, meaning_model.DIMENSIONS)


def test_a_text_is_read_as_the_mean_of_its_tokens(model: meaning_model.MeaningModel) -> None:
    """The model's tokens' mean (384 numbers), unit length, not its finished
    reading through the last layer (768 numbers): measured on a recruiter
    bench held out from tuning, the mean ranked the right people first more
    often (0.875 against 0.86) and needs no cutting to the database's 384."""
    import onnxruntime as ort  # type: ignore[import-untyped]  # noqa: PLC0415
    from tokenizers import Tokenizer  # noqa: PLC0415

    from hiringplug_ai.meaning.folder import default_folder  # noqa: PLC0415

    texts = [meaning_model.QUERY + "software engineer", "Backend developer writing Go services"]
    folder = default_folder()
    tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
    tokenizer.enable_padding()
    session = ort.InferenceSession(str(folder / "model.onnx"), providers=["CPUExecutionProvider"])
    encoded = tokenizer.encode_batch(texts)
    ids = np.array([e.ids for e in encoded], dtype=np.int64)
    mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
    feed = {"input_ids": ids, "attention_mask": mask}
    if "token_type_ids" in {i.name for i in session.get_inputs()}:
        feed["token_type_ids"] = np.zeros_like(ids)
    [hidden] = session.run(["last_hidden_state"], feed)
    mean = (hidden * mask[..., None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
    want = mean / np.linalg.norm(mean, axis=1, keepdims=True)
    got = np.vstack([model.embed(["software engineer"], query=True), model.embed([texts[1]])])
    assert np.allclose(got, want, atol=1e-4)
    chef = model.embed(["Pastry chef baking cakes"])[0]
    assert float(got[0] @ got[1]) > float(got[0] @ chef), "a backend developer is nearer a software engineer"
