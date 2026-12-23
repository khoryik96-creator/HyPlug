"""The budget the paid AI has for the JobAdder archive's résumés (1.254.15):
taken before each paid call, held across workers and retries, by the rules
alone past it. Fake providers only: no test ever calls a paid AI."""

from __future__ import annotations

import dataclasses
import json
import re
import threading
from pathlib import Path
from typing import Any

import psycopg
import pytest

from hiringplug_ai.contracts import JobadderCvReadDoneJob, JobadderCvReadJob
from hiringplug_ai.cv_budget import CvBudget
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, ReportGate, cv_ai, cv_history, estimate_tokens, jobadder_cv
from hiringplug_ai.queue import ClaimedJob
from hiringplug_ai.worker import process

from .test_ai_providers import RecordingQueue
from .test_cv_ai import THIN_CV, FakeAI
from .test_queue_db import database  # noqa: F401 - the real database, as the AI role

BACKEND = Path(__file__).resolve().parents[2] / "backend"
PERSON = "jap_01jbz6w0m0k8q9x2r3s4t5v6w7"
TENANT = "tnt_01jbz6w0m0k8q9x2r3s4t5v6w7"
RESUME = "DANA LIM\n" + THIN_CV


def deps(ai: FakeAI, **with_: Any) -> Deps:
    d = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    return dataclasses.replace(d, **with_)


def payload(**more: Any) -> dict[str, Any]:
    return {
        "personId": PERSON,
        "text": RESUME,
        "aiText": RESUME,
        "useAi": True,
        "runKey": "RUN-1",
        "ai": None,
        **more,
    }


def read(ai: FakeAI, d: Deps, **more: Any) -> JobadderCvReadDoneJob:
    [out] = jobadder_cv.run_read(JobadderCvReadJob.model_validate(payload(**more)), d)
    return JobadderCvReadDoneJob.model_validate(out.payload.model_dump(mode="json"))


def test_past_the_budget_the_rules_alone_read() -> None:
    ai = FakeAI({"jobs": []})
    asked: list[tuple[str, str, int]] = []

    def refuse(person: str, run: str, tokens: int) -> bool:
        asked.append((person, run, tokens))
        return False

    got = read(ai, deps(ai, cv_budget=refuse))
    assert ai.calls == [], "not covered: no paid call"
    assert got.profile is not None, "still read, by the rules"
    assert got.aiTokens == 0
    assert asked == [(PERSON, "RUN-1", jobadder_cv.most_tokens(RESUME, []))]

    got = read(ai, deps(ai, cv_budget=lambda p, r, n: True))
    assert ai.calls, "covered: the AI is asked"
    assert (got.aiTokens or 0) <= jobadder_cv.most_tokens(RESUME, [])


def test_a_reading_without_the_ai_never_asks_for_the_budget() -> None:
    def never(person: str, run: str, tokens: int) -> bool:
        raise AssertionError("asked")

    ai = FakeAI({})
    got = read(ai, deps(ai, cv_budget=never), useAi=False)
    assert got.profile is not None
    assert ai.calls == []


def test_the_most_a_reading_takes_covers_both_questions_and_their_answers() -> None:
    text = "x" * 50_000
    both = estimate_tokens(cv_history.SYSTEM + cv_history.prompt(text, ["Banking"])) + estimate_tokens(
        cv_ai.FULL_SYSTEM + text[: cv_ai.MAX_CV_CHARS]
    )
    most = jobadder_cv.most_tokens(text, ["Banking"])
    assert most >= both + cv_history.MAX_ANSWER_TOKENS + cv_ai.MAX_ANSWER_TOKENS
    spare = int(_go("AISpare", BACKEND / "internal/modules/jobadder/cvai.go"))
    assert most < spare, "the room a budget has beyond its résumés covers its last, longest one"


def test_what_the_api_says_one_cv_takes_is_what_the_prompts_take() -> None:
    """aiusage.CVTokens (forecast.go) works the estimate out in Go: it must
    follow the prompts. Within a tenth, for short and long CVs."""
    forecast = BACKEND / "internal/modules/aiusage/forecast.go"
    ask, more_tokens, asked, more_chars, share = (
        int(_go(name, forecast))
        for name in ("cvAskTokens", "cvMoreTokens", "cvAskedChars", "cvMoreChars", "cvMoreShare")
    )
    assert (asked, more_chars) == (cv_history.MAX_CV_CHARS, cv_ai.MAX_CV_CHARS)
    labels = [
        x["label"]
        for i in json.loads((BACKEND / "internal/modules/industries/seed.json").read_text())
        for x in (i, *i["subindustries"])
    ]
    for chars in (2_000, 5_000, 9_000, 30_000):
        text = "x" * chars
        first = estimate_tokens(cv_history.SYSTEM) + estimate_tokens(cv_history.prompt(text, labels))
        second = estimate_tokens(cv_ai.FULL_SYSTEM) + estimate_tokens("CV:\n" + text[: cv_ai.MAX_CV_CHARS])
        said = ask + min(chars, asked) / 4 + (more_tokens + min(chars, more_chars) / 4) / share
        assert said == pytest.approx(first + second / share, rel=0.1), chars


def _go(name: str, path: Path) -> str:
    found = re.search(rf"^\s*{name}\s*=\s*([\d_]+)", path.read_text(encoding="utf-8"), re.M)
    assert found is not None, name
    return found.group(1).replace("_", "")


def test_a_database_that_cannot_be_asked_makes_no_paid_call() -> None:
    tries: list[str] = []

    def down(url: str) -> Any:
        tries.append(url)
        raise psycopg.OperationalError("down")

    assert CvBudget("postgres://x", connect=down).take(TENANT, PERSON, "RUN-1", 100) is False
    assert len(tries) == 2, "a connection closed meanwhile is opened again, once"


@pytest.fixture
def archive(database: dict[str, str]) -> dict[str, str]:  # noqa: F811
    """Six archive people being read with one budget of 20,000 tokens."""
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        tenant = database["tenant"]
        admin.execute("DELETE FROM jobadder_cv_reading")
        admin.execute("DELETE FROM jobadder_cv_ai_budget")
        admin.execute("DELETE FROM jobadder_file")
        admin.execute("DELETE FROM jobadder_person")
        budget = admin.execute(
            "INSERT INTO jobadder_cv_ai_budget (tenant_id, cvs, tokens) VALUES (%s, 6, 20000) RETURNING id",
            (tenant,),
        ).fetchone()
        assert budget is not None
        _people(admin, tenant, str(budget[0]))
        ids = [
            str(r[0]) for r in admin.execute("SELECT person_id FROM jobadder_cv_reading ORDER BY person_id")
        ]
    return {**database, "budget": str(budget[0]), "people": " ".join(ids)}


def _people(admin: Any, tenant: str, budget: str) -> None:
    imported = admin.execute(
        "INSERT INTO jobadder_import (tenant_id, snapshot, source)"
        " VALUES (%s, 'pytest', 'pytest') RETURNING id",
        (tenant,),
    ).fetchone()[0]
    for n in range(6):
        person = admin.execute(
            "INSERT INTO jobadder_person (tenant_id, import_id, jobadder_id, record, record_sha256)"
            " VALUES (%s, %s, %s, '{}', repeat('a', 64)) RETURNING id",
            (tenant, imported, str(n)),
        ).fetchone()[0]
        file = admin.execute(
            "INSERT INTO jobadder_file (tenant_id, import_id, person_id, source_key, storage_key, file_name,"
            " content_type, size_bytes, sha256)"
            " VALUES (%s, %s, %s, %s, 'pytest', 'Resume.pdf', 'application/pdf', 1, repeat('b', 64))"
            " RETURNING id",
            (tenant, imported, person, person),
        ).fetchone()[0]
        admin.execute(
            "INSERT INTO jobadder_cv_reading (person_id, tenant_id, file_id, status, run_key, ai_budget_id)"
            " VALUES (%s, %s, %s, 'reading', 'RUN-1', %s)",
            (person, tenant, file, budget),
        )


@pytest.mark.db
def test_the_budget_holds_across_workers_and_retries(archive: dict[str, str]) -> None:
    people, tenant = archive["people"].split(), archive["tenant"]
    took: list[bool] = []
    start = threading.Barrier(len(people))

    def worker(person: str) -> None:
        budget = CvBudget(archive["ai"])  # each its own connection: another worker
        start.wait()
        took.append(budget.take(tenant, person, "RUN-1", 6_000))

    threads = [threading.Thread(target=worker, args=(p,)) for p in people]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(took) == [False, False, False, True, True, True], "three times 6,000 of 20,000, never four"

    one = CvBudget(archive["ai"])
    with psycopg.connect(archive["admin"], autocommit=True) as admin:
        admin.execute("UPDATE jobadder_cv_ai_budget SET tokens = 30000")
        assert one.take(tenant, people[0], "RUN-1", 6_000), (
            "a retry takes again: what it did before may be charged"
        )
        used = admin.execute("SELECT tokens_used FROM jobadder_cv_ai_budget").fetchone()
        assert used == (24_000,)
        assert not one.take(tenant, people[0], "RUN-0", 100), "an earlier run of the same person"
        assert not one.take("tnt_other", people[0], "RUN-1", 100), "another company"
        admin.execute("UPDATE jobadder_cv_reading SET ai_budget_id = NULL")
        assert not one.take(tenant, people[0], "RUN-1", 100), "no budget was given"


@pytest.mark.db
def test_the_workers_paid_calls_stop_at_the_budget(archive: dict[str, str]) -> None:
    """Six résumés queued with the AI, a budget that covers two at a time and
    is not paid back (Go does that): the counting fake is asked for those only."""
    ai = FakeAI({"jobs": []})
    each = jobadder_cv.most_tokens(RESUME, [])
    with psycopg.connect(archive["admin"], autocommit=True) as admin:
        admin.execute("UPDATE jobadder_cv_ai_budget SET tokens = %s", (2 * each + each // 2,))
    d = deps(ai, cv_budget_of=CvBudget(archive["ai"]).take)
    calls_after: list[int] = []
    for person in archive["people"].split():
        job = ClaimedJob(
            id="job_01jbz6w0m0k8q9x2r3s4t5v6w7",
            tenant_id=archive["tenant"],
            kind="jobadder.cv_read",
            payload=payload(personId=person),
            attempts=1,
            max_attempts=5,
            request_id=None,
        )
        queue = RecordingQueue()
        process(queue, job, d, gate=ReportGate())  # type: ignore[arg-type]
        assert queue.failed == []
        done = JobadderCvReadDoneJob.model_validate(queue.completed[0][0].payload.model_dump(mode="json"))
        assert done.profile is not None, "every one of them is read"
        calls_after.append(len(ai.calls))
    assert calls_after[1] > calls_after[0] > 0
    assert calls_after[1:] == [calls_after[1]] * 5, "nothing paid after the budget is used"
