"""Possible candidates when titles mislead (meaning_bench_scope.py): for niche
technology jobs, the people doing the job's work under odd titles come before
those who only share the job's title. Scored as the Go meaning module scores
a job (test_meaning_bench.job_scores). Needs the meaning model."""

from __future__ import annotations

import numpy as np

from hiringplug_ai.meaning import model as meaning_model

from . import meaning_bench_scope as bench
from .test_meaning_bench import grade, job_scores, model, ndcg, read_bench, top

__all__ = ["model"]  # the fixture, shared with test_meaning_bench.py


def test_the_work_counts_more_than_the_title(model: meaning_model.MeaningModel) -> None:
    r = read_bench(bench, model)
    results = []
    for title, needs, wanted, odd in bench.JOBS:
        scores = job_scores(r, model, title, needs)
        results.append(ndcg(scores, [grade(c[3], c[0], wanted) for c in bench.C]))
        first = top(r, scores, 3)
        assert any(cid in first for cid in odd), f"{title}: {odd} not in the top 3 {first}"
    mean = float(np.mean(results))
    assert mean >= 0.95, f"NDCG@10 {mean:.3f}: {[round(x, 2) for x in results]}"
