"""From the review of 1.62.0 (a gap since AI limits began): the API checks
the allowance when it queues AI work, holding 1,000 tokens a job, and the
worker never asked again: a job queued within the allowance made its paid
calls after the month's, today's or its feature's own limit was reached
meanwhile. The worker asks before each paid call (ai_allowance_reached()),
and a reached limit is handled like paid AI paused. Fake providers only: no
test ever calls a paid AI."""

from __future__ import annotations

import dataclasses
from typing import Any

import psycopg
import pytest

from hiringplug_ai.allowance import FEATURE_OF_KIND, Allowance, AllowanceReachedError
from hiringplug_ai.contracts import (
    AiAccess,
    AssistantAskJob,
    DocumentCvParsedJob,
    DocumentParseCvJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, Deps, ProviderLog, ReportGate, assistant_ask
from hiringplug_ai.jobs import parse_cv as parse_job
from hiringplug_ai.providers import Completion
from hiringplug_ai.worker import process

from .lanes import cut_off
from .test_ai_providers import RecordingQueue, ai_job
from .test_queue_db import database  # noqa: F401 - the real database, as the AI role

OK = Completion(text="OK", model="m", input_tokens=1, output_tokens=1)
ACCESS = AiAccess(provider="claude", model="claude-opus-5-5", sealedKey="v1.synthetic")
TENANT = "tnt_01jbz6w0m0k8q9x2r3s4t5v6w7"


class Fake:
    def __init__(self) -> None:
        self.calls = 0

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls += 1
        return OK


def deps(reached: str | None, company: Fake) -> Deps:
    return Deps(
        download=lambda u, n: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        connect=lambda access: company,
        allowance=lambda: reached,
    )


def test_a_reached_limit_makes_no_paid_call_and_says_which() -> None:
    company = Fake()
    ask = AssistantAskJob(
        answerId="ask_01jbz6w0m0k8q9x2r3s4t5v6w7", kind="fit", question=None, sections=[], ai=ACCESS
    )
    for reached, said in (
        ("month", "this month's AI limit"),
        ("day", "today's AI limit"),
        ("feature", "own monthly AI limit"),
    ):
        [answer] = assistant_ask.run(ask, deps(reached, company))
        assert said in (answer.payload.error or "")  # type: ignore[attr-defined]
    assert company.calls == 0
    with pytest.raises(AllowanceReachedError):
        deps("day", company).provider(ACCESS)
    assistant_ask.run(ask, deps(None, company))
    assert company.calls == 1, "within the allowance: the AI is asked"


def test_a_reached_limit_reads_a_cv_by_the_rules() -> None:
    company = Fake()
    text = "Nur Aisyah binti Rahman\nnur@example.com\nSKILLS\nExcel, SAP\n"
    payload = DocumentParseCvJob(
        documentId="doc_01jbz6w0m0k8q9x2r3s4t5v6w7", text=text, useAi=True, aiText=text, ai=ACCESS
    )
    [result] = parse_job.run(payload, deps("feature", company))
    assert isinstance(result.payload, DocumentCvParsedJob)
    assert result.payload.profile is not None
    assert (result.payload.aiTokens or 0) == 0
    assert company.calls == 0


def test_a_job_of_many_calls_stops_once_a_limit_is_reached() -> None:
    company = Fake()
    reached: list[str | None] = [None]
    log = ProviderLog()
    d = dataclasses.replace(deps(None, company), allowance=lambda: reached[0], log=log)
    ai = d.provider(ACCESS)
    assert ai is not None
    ai.complete("s", "first", max_tokens=8)
    reached[0] = "month"
    with pytest.raises(AllowanceReachedError):
        ai.complete("s", "second", max_tokens=8)
    assert company.calls == 1, "the second call never reached the provider"
    assert log.ok is True, "a limit is not an outage"


def test_the_worker_asks_for_the_jobs_company_and_feature(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[tuple[str, str]] = []
    seen: list[str | None] = []

    def run(payload: Any, d: Deps) -> list[Any]:
        seen.append(d.allowance())
        return []

    handler = HANDLERS[JobKind.aiprovider_check]
    monkeypatch.setitem(HANDLERS, JobKind.aiprovider_check, dataclasses.replace(handler, run=run))

    def allowance_of(t: str, f: str) -> str:
        asked.append((t, f))
        return "day"

    d = dataclasses.replace(deps(None, Fake()), allowance_of=allowance_of)
    process(RecordingQueue(), ai_job(), d, gate=ReportGate())  # type: ignore[arg-type]
    assert asked == [(TENANT, "provider_check")]
    assert seen == ["day"]
    assert FEATURE_OF_KIND["document.parse_cv"] == "cv_reading"


class FakeConn:
    def __init__(self, answers: list[Any]) -> None:
        self.answers, self.autocommit = answers, False
        self.calls: list[tuple[Any, ...]] = []

    def execute(self, query: str, params: tuple[Any, ...]) -> FakeConn:
        self.calls.append(params)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        self.row = (answer,)
        return self

    def fetchone(self) -> tuple[Any]:
        return self.row

    def close(self) -> None:
        pass


def test_the_allowance_is_asked_at_most_every_few_seconds_per_company_and_feature() -> None:
    now = [0.0]
    conn = FakeConn([None, "feature", "day"])
    a = Allowance(
        "postgres://x",
        default_tokens=5000,
        time_zone="Asia/Kuala_Lumpur",
        ttl=5,
        clock=lambda: now[0],
        connect=lambda url: conn,
    )
    assert a.reached(TENANT, "cv_reading") is None
    now[0] = 4.9
    assert a.reached(TENANT, "cv_reading") is None, "kept"
    assert a.reached(TENANT, "assistant") == "feature", "another feature is asked on its own"
    now[0] = 5.0
    assert a.reached(TENANT, "cv_reading") == "day"
    assert conn.calls[0] == (TENANT, "cv_reading", 5000, "Asia/Kuala_Lumpur")


def test_an_allowance_never_read_makes_no_paid_call() -> None:
    a = Allowance(
        "postgres://x",
        default_tokens=1,
        time_zone="UTC",
        connect=lambda url: FakeConn([psycopg.OperationalError("down")]),
    )
    assert a.reached(TENANT, "assistant") == "unknown"


@pytest.mark.db
def test_a_connection_the_database_closed_is_opened_again(database: dict[str, str]) -> None:  # noqa: F811
    """After the database restarted, the first question of a kind this worker
    had not been asked before was refused, and a call sorted roughly."""
    a = Allowance(database["ai"], default_tokens=10_000, time_zone="Asia/Kuala_Lumpur")
    assert a.reached(database["tenant"], "call_notes") is None
    cut_off(database)
    assert a.reached(database["tenant"], "assistant") is None, "asked again, on a new connection"


@pytest.mark.db
def test_the_ai_role_asks_which_limit_is_reached(database: dict[str, str]) -> None:  # noqa: F811
    tenant = database["tenant"]
    a = Allowance(database["ai"], default_tokens=10_000, time_zone="Asia/Kuala_Lumpur", ttl=0)
    assert a.reached(tenant, "cv_reading") is None, "nothing used"
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute(
            "INSERT INTO ai_use (tenant_id, feature, source_id, input_tokens, output_tokens)"
            " VALUES (%s, 'cv_reading', 'doc_a', 800, 200)",
            (tenant,),
        )
        admin.execute(
            "INSERT INTO ai_usage_setting (tenant_id, daily_tokens, feature_tokens)"
            " VALUES (%s, 5000, '{\"cv_reading\": 1000}')",
            (tenant,),
        )
        assert a.reached(tenant, "cv_reading") == "feature"
        assert a.reached(tenant, "assistant") is None, "another feature carries on"
        assert a.reached(tenant, "provider_check") is None, "checking a key is never held back"
        admin.execute("UPDATE ai_usage_setting SET daily_tokens = 1000 WHERE tenant_id = %s", (tenant,))
        assert a.reached(tenant, "assistant") == "day"
        admin.execute(
            "UPDATE ai_usage_setting SET daily_tokens = NULL, limit_tokens = 1000 WHERE tenant_id = %s",
            (tenant,),
        )
        assert a.reached(tenant, "assistant") == "month"
        admin.execute(
            "UPDATE ai_usage_setting SET limit_tokens = NULL, limit_kind = 'money', limit_money = 1.00,"
            " price_input_per_million = 1000, price_output_per_million = 1000 WHERE tenant_id = %s",
            (tenant,),
        )
        assert a.reached(tenant, "assistant") == "month", (
            "1,000 tokens at 1,000 a million cost the whole 1.00"
        )
        admin.execute("UPDATE ai_usage_setting SET limit_money = 2.00 WHERE tenant_id = %s", (tenant,))
        assert a.reached(tenant, "assistant") is None
