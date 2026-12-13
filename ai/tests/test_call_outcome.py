"""Call outcomes (1.195.0): a call's note read by the meaning model while it
is saved (call_outcome.suggest), and a small classifier learned from the
calls saved with an outcome (call_outcome.train, meaning/outcomes.py): only
numbers go back to Go, and nothing is learned from too few calls."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from hiringplug_ai.contracts import (
    CallOutcomeSuggestedJob,
    CallOutcomeSuggestJob,
    CallOutcomeTrainedJob,
    CallOutcomeTrainJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, MEANING_KINDS, Deps, call_outcome
from hiringplug_ai.meaning.model import DIMENSIONS, WEIGHTS
from hiringplug_ai.meaning.outcomes import FEWEST_PER_OUTCOME, fit, learn, predict, split

SUGGESTION = "cos_01jbz6w0m0k8q9x2r3s4t5v6w7"


def clusters(per: dict[str, int], seed: int = 1, noise: float = 0.6) -> tuple[np.ndarray, list[str]]:
    """Unit rows near one direction per outcome (as the meaning model's are)."""
    rng = np.random.default_rng(seed)
    rows, labels = [], []
    for k, (label, n) in enumerate(per.items()):
        centre = np.zeros(DIMENSIONS)
        centre[k] = 1.0
        for _ in range(n):
            v = centre + noise * rng.normal(size=DIMENSIONS) / np.sqrt(DIMENSIONS) * 4
            rows.append(v / np.linalg.norm(v))
            labels.append(label)
    return np.array(rows, dtype=np.float32), labels


def test_the_classifier_learns_outcomes_and_weighs_numbers_as_they_are() -> None:
    x, y = clusters({"call_back": 120, "interested": 80, "no_answer": 60})
    got = learn(x, y)
    assert got is not None
    assert got.labels == ["call_back", "interested", "no_answer"]
    assert got.weights.shape == (3, DIMENSIONS)
    assert got.bias.shape == (3,)
    assert got.examples == 260
    assert 45 <= got.held_out <= 60, "a fifth of each outcome's calls held out"
    assert got.accuracy > 0.9
    assert abs(got.baseline - 24 / got.held_out) < 0.02, "always call back: its share of those held out"
    # The weights take the meaning as it is (Go multiplies it by them, no scaling).
    picked = predict(x, got.weights, got.bias)
    assert np.mean(np.array(got.labels)[picked] == np.array(y)) > 0.95


def test_noise_learns_nothing_better_than_the_most_common_outcome() -> None:
    rng = np.random.default_rng(3)
    x = rng.normal(size=(300, DIMENSIONS)).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    y = ["interested"] * 200 + ["not_now"] * 100
    got = learn(x, y)
    assert got is not None
    assert got.accuracy < got.baseline + 0.05, "Go shows no suggestion from a model that does not beat it"


def test_an_outcome_with_too_few_calls_is_left_out() -> None:
    x, y = clusters({"interested": 50, "voicemail": FEWEST_PER_OUTCOME - 1})
    assert learn(x, y) is None, "one outcome alone tells nothing apart"
    x, y = clusters({"interested": 50, "not_now": 40, "voicemail": 3})
    got = learn(x, y)
    assert got is not None
    assert got.labels == ["interested", "not_now"]
    assert got.examples == 90


def test_the_split_holds_out_a_fifth_of_each_outcome_the_same_each_time() -> None:
    y = np.array([0] * 50 + [1] * 10)
    learn_rows, held = split(y, 2)
    assert len(set(learn_rows) & set(held)) == 0
    assert len(learn_rows) + len(held) == 60
    assert sum(y[held] == 0) == 10
    assert sum(y[held] == 1) == 2
    again, _ = split(y, 2)
    assert list(again) == list(learn_rows)


def test_fit_separates_two_simple_groups() -> None:
    x = np.array([[1.0, 0.0], [0.9, 0.1], [0.0, 1.0], [0.1, 0.9]])
    w, b = fit(x, np.array([0, 0, 1, 1]), 2)
    assert list(predict(x, w, b)) == [0, 0, 1, 1]


class Model:
    """A stand-in meaning model: each text near the outcome it names."""

    NAMES = ("call me", "keen", "no answer")

    def __init__(self) -> None:
        self.read: list[str] = []

    def embed(self, texts: Sequence[str]) -> np.ndarray:
        self.read.extend(texts)
        rng = np.random.default_rng(len(self.read))
        out = rng.normal(size=(len(texts), DIMENSIONS)).astype(np.float32) * 0.02
        for i, text in enumerate(texts):
            for k, name in enumerate(self.NAMES):
                if name in text:
                    out[i, k] += 1
        unit: np.ndarray = out / np.linalg.norm(out, axis=1, keepdims=True)
        return unit


def deps(model: Model | None, kept: list[int] | None = None) -> Deps:
    return Deps(
        download=lambda u, n: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        meaning=lambda: model,  # type: ignore[arg-type,return-value]
        keep_alive=(lambda: kept.append(1)) if kept is not None else (lambda: None),
    )


def test_a_note_is_read_on_the_meaning_slot_and_only_its_numbers_go_back() -> None:
    assert JobKind.call_outcome_suggest in MEANING_KINDS
    assert JobKind.call_outcome_train not in MEANING_KINDS, "learning never holds up a search"
    assert HANDLERS[JobKind.call_outcome_suggest].payload_model is CallOutcomeSuggestJob
    model = Model()
    job = CallOutcomeSuggestJob(suggestionId=SUGGESTION, text="Busy now, call me on Friday afternoon")
    (f,) = call_outcome.run_suggest(job, deps(model))
    assert (f.queue, f.kind) == ("core", JobKind.call_outcome_suggested)
    assert isinstance(f.payload, CallOutcomeSuggestedJob)
    assert f.payload.model == WEIGHTS, "the same name the model learned from is told"
    assert f.payload.unavailable is False
    assert f.payload.vector is not None
    assert len(f.payload.vector.root) == DIMENSIONS
    assert "Friday" not in f.payload.model_dump_json(), "never the words"

    (off,) = call_outcome.run_suggest(job, deps(None))
    assert isinstance(off.payload, CallOutcomeSuggestedJob)
    assert off.payload.unavailable is True
    assert off.payload.vector is None


def train_job(n: int, minimum: int = 200) -> CallOutcomeTrainJob:
    said = {
        "call_back": "Busy in a meeting, call me tomorrow",
        "interested": "Very keen on the finance role",
        "no_answer": "Rang twice, no answer",
    }
    outcomes = list(said)
    return CallOutcomeTrainJob.model_validate(
        {
            "batch": "B1",
            "minimum": minimum,
            "examples": [
                {"text": f"{said[outcomes[i % 3]]} ({i})", "outcome": outcomes[i % 3]} for i in range(n)
            ],
        }
    )


def test_calls_are_learned_from_in_batches_and_numbers_go_back() -> None:
    model, kept = Model(), list[int]()
    (f,) = call_outcome.run_train(train_job(600), deps(model, kept))
    assert (f.queue, f.kind) == ("core", JobKind.call_outcome_trained)
    got = f.payload
    assert isinstance(got, CallOutcomeTrainedJob)
    assert got.batch == "B1"
    assert got.model == WEIGHTS
    assert [label.value for label in got.labels] == ["call_back", "interested", "no_answer"]
    assert len(got.weights) == 3
    assert all(len(w.root) == DIMENSIONS for w in got.weights)
    assert len(got.bias) == 3
    assert (got.examples, got.unavailable) == (600, False)
    assert got.heldOut == 120
    assert got.accuracy > got.baseline + 0.3
    assert len(kept) >= 3, "the job's claim is kept while the calls are read"
    assert "keen" not in got.model_dump_json(), "never the words"


def test_too_few_calls_or_no_meaning_model_learn_nothing() -> None:
    (few,) = call_outcome.run_train(train_job(150), deps(Model()))
    assert isinstance(few.payload, CallOutcomeTrainedJob)
    assert few.payload.labels == []
    assert few.payload.weights == []
    assert few.payload.examples == 150
    assert few.payload.unavailable is False

    (off,) = call_outcome.run_train(train_job(600), deps(None))
    assert isinstance(off.payload, CallOutcomeTrainedJob)
    assert off.payload.unavailable is True
    assert off.payload.labels == []
