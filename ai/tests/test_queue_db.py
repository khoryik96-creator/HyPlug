"""The queue client against a real database, connected as the AI worker's own
restricted role: exactly the permissions it has in production."""

from __future__ import annotations

import contextlib
import json
import os
import re
import secrets
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest
from psycopg import sql

from hiringplug_ai.contracts import DocumentTextExtractedJob, ExtractionStatus, JobKind
from hiringplug_ai.queue import BACKGROUND, UPKEEP, FollowUp, LeaseLostError, Queue

pytestmark = pytest.mark.db

MIGRATIONS = Path(__file__).resolve().parents[2] / "backend" / "db" / "migrations"
ADMIN_URL = os.environ.get("HP_TEST_ADMIN_URL", "postgresql://postgres:postgres@localhost:5432/postgres")
AI_LOGIN = ("hp_ai_pytest", "hp_ai_pytest")


def _with_db(url: str, db: str, user: tuple[str, str] | None = None) -> str:
    parts = urlsplit(url)
    netloc = parts.netloc
    if user:
        netloc = f"{user[0]}:{user[1]}@{netloc.split('@')[-1]}"
    return urlunsplit((parts.scheme, netloc, "/" + db, parts.query, parts.fragment))


def _up_sql(path: Path) -> str:
    """The `-- +goose Up` part of a migration, as one script."""
    text = path.read_text(encoding="utf-8")
    up = text.split("-- +goose Up", 1)[1].split("-- +goose Down", 1)[0]
    return re.sub(r"^-- \+goose Statement(Begin|End)\s*$", "", up, flags=re.M)


@contextlib.contextmanager
def made_from(migrations: Path) -> Iterator[dict[str, str]]:
    """A database of its own, as these migrations make it, with one company in it."""
    name = "hp_pytest_" + secrets.token_hex(4)
    try:
        root = psycopg.connect(ADMIN_URL, autocommit=True)
    except psycopg.OperationalError as exc:
        pytest.fail(
            f"database tests need PostgreSQL ({exc}); start it with `task db:up` or set HP_SKIP_DB_TESTS=1"
        )
    root.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    admin_url = _with_db(ADMIN_URL, name)
    try:
        with psycopg.connect(admin_url, autocommit=True) as admin:
            for migration in sorted(migrations.glob("*.sql")):
                admin.execute(_up_sql(migration).encode())
            admin.execute("SELECT pg_advisory_lock(424243)")
            exists = admin.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (AI_LOGIN[0],)).fetchone()
            verb = "ALTER" if exists else "CREATE"
            admin.execute(
                sql.SQL(verb + " ROLE {} LOGIN PASSWORD {}").format(
                    sql.Identifier(AI_LOGIN[0]), sql.Literal(AI_LOGIN[1])
                )
            )
            admin.execute(sql.SQL("GRANT hiringplug_ai TO {}").format(sql.Identifier(AI_LOGIN[0])))
            admin.execute("SELECT pg_advisory_unlock(424243)")
            tenant = admin.execute("INSERT INTO tenant (name) VALUES ('pytest') RETURNING id").fetchone()
        assert tenant is not None
        yield {"admin": admin_url, "ai": _with_db(ADMIN_URL, name, AI_LOGIN), "tenant": str(tenant[0])}
    finally:
        root.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))
        root.close()


@pytest.fixture(scope="module")
def database() -> Iterator[dict[str, str]]:
    if os.environ.get("HP_SKIP_DB_TESTS") == "1":
        pytest.skip("HP_SKIP_DB_TESTS=1")
    with made_from(MIGRATIONS) as made:
        yield made


def enqueue_ai_job(admin_url: str, tenant: str, priority: int = 5) -> str:
    payload = {
        "documentId": "doc_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "downloadUrl": "http://x",
        "contentType": "application/pdf",
        "fileName": "cv.pdf",
        "sizeBytes": 1,
    }
    with psycopg.connect(admin_url, autocommit=True) as conn:
        row = conn.execute(
            "SELECT job_enqueue(%s, 'ai', 'document.extract_text', %s::jsonb, 'req_pytest',"
            " now() - interval '1 hour', p_priority => %s::smallint)",
            (tenant, json.dumps(payload), priority),
        ).fetchone()
    assert row is not None
    return str(row[0])


def result_payload(status: str = "extracted") -> DocumentTextExtractedJob:
    return DocumentTextExtractedJob(
        documentId="doc_01jbz6w0m0k8q9x2r3s4t5v6w7",
        status=ExtractionStatus(status),
        text="CV text",
        pageCount=1,
        extractor="test@1",
        errorMessage=None,
        warnings=[],
    )


def job_row(admin_url: str, job_id: str) -> tuple[str, int, str | None]:
    with psycopg.connect(admin_url) as conn:
        row = conn.execute("SELECT status, attempts, last_error FROM job WHERE id = %s", (job_id,)).fetchone()
    assert row is not None
    return row[0], row[1], row[2]


def test_claim_then_complete_queues_the_result_for_go(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    assert job.id == job_id
    assert job.request_id == "req_pytest"

    queue.complete(job, [FollowUp("core", JobKind.document_text_extracted, result_payload())])
    assert job_row(database["admin"], job_id)[0] == "done"
    with psycopg.connect(database["admin"]) as conn:
        follow_up = conn.execute(
            "SELECT queue, request_id, payload->>'status' FROM job WHERE kind = 'document.text_extracted'"
        ).fetchone()
    assert follow_up == ("core", "req_pytest", "extracted"), "the result carries the original request ID"
    queue.close()


def test_urgent_jobs_go_first_and_their_results_inherit_it(database: dict[str, str]) -> None:
    with psycopg.connect(database["admin"], autocommit=True) as admin:  # a queue of only these two
        admin.execute("DELETE FROM job")
    enqueue_ai_job(database["admin"], database["tenant"], priority=9)
    urgent = enqueue_ai_job(database["admin"], database["tenant"], priority=1)
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    assert (job.id, job.priority) == (urgent, 1), "queued later, but someone is waiting for it"
    queue.complete(job, [FollowUp("core", JobKind.document_text_extracted, result_payload())])
    with psycopg.connect(database["admin"]) as conn:
        result = conn.execute("SELECT priority FROM job WHERE kind = 'document.text_extracted'").fetchone()
        done = conn.execute("SELECT payload FROM job WHERE id = %s", (urgent,)).fetchone()
    assert result == (1,)
    assert done == ({},), "a finished job keeps none of the CV it carried"
    queue.close()


def test_a_failure_is_recorded_for_a_later_retry(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    assert queue.fail(job, "RuntimeError: provider timeout") == "pending"
    status, attempts, error = job_row(database["admin"], job_id)
    assert (status, attempts, error) == ("pending", 1, "RuntimeError: provider timeout")
    queue.close()


def test_a_job_given_up_ends_at_once(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    assert queue.give_up(job, "FileTooLargeError: file is larger than 10 bytes") == "dead"
    assert job_row(database["admin"], job_id) == (
        "dead",
        1,
        "FileTooLargeError: file is larger than 10 bytes",
    )
    queue.close()


def test_a_job_given_back_by_a_stopping_worker_is_taken_again_at_once(database: dict[str, str]) -> None:
    # Not left to wait out its lease, and its attempt not spent (a last
    # attempt would have gone dead): the worker was stopped by an update.
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-stopping")
    job = queue.claim(lease_seconds=600)
    assert job is not None
    assert job.id == job_id
    assert Queue(database["ai"], "pytest-other").give_back(job) is False, (
        "only the worker running it gives it back"
    )
    assert queue.give_back(job) is True
    status, attempts, _ = job_row(database["admin"], job_id)
    assert (status, attempts) == ("pending", 0)
    again = Queue(database["ai"], "pytest-next").claim(lease_seconds=60)
    assert again is not None
    assert again.id == job_id, "taken again at once by the next worker"
    assert queue.give_back(job) is False, "no longer ours"
    queue.close()


def test_a_job_that_cannot_be_done_yet_waits_the_seconds_said(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-not-yet")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    assert queue.give_back(job, 5) is True
    assert job_row(database["admin"], job_id) == ("pending", 0, None), "its attempt is not spent"
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        waits = admin.execute("SELECT run_after - now() FROM job WHERE id = %s", (job_id,)).fetchone()
        admin.execute("DELETE FROM job")
    assert waits is not None
    assert 3 < waits[0].total_seconds() <= 5
    queue.close()


def test_what_a_reader_that_ended_held_waits_again_at_once(database: dict[str, str]) -> None:
    # Its next one, of the same name, asks before its first claim; nobody
    # else's work is touched.
    ours, others = (enqueue_ai_job(database["admin"], database["tenant"]) for _ in range(2))
    ended, other = Queue(database["ai"], "py:speech:speech-1"), Queue(database["ai"], "py:speech:speech-2")
    held = [ended.claim(lease_seconds=600), other.claim(lease_seconds=600)]
    assert [j.id for j in held if j] == [ours, others]
    ended.close()
    after = Queue(database["ai"], "py:speech:speech-1")
    assert after.release() == 1
    assert job_row(database["admin"], ours)[:2] == ("pending", 1), "its try counts: it may be what ended it"
    assert job_row(database["admin"], others)[0] == "running"
    assert after.release() == 0
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute("DELETE FROM job")
    after.close()
    other.close()


def test_what_nobody_has_taken_for_so_long_may_be_claimed_by_another(database: dict[str, str]) -> None:
    waited, new = (enqueue_ai_job(database["admin"], database["tenant"]) for _ in range(2))
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        for job_id, seconds in ((waited, 46), (new, 44)):
            admin.execute(
                "UPDATE job SET created_at = now() - make_interval(secs => %s) WHERE id = %s",
                (seconds, job_id),
            )
        queue = Queue(database["ai"], "pytest-whisper")
        assert queue.claim_waiting(60, ["dictation.transcribe"], 45) is None, "another kind"
        job = queue.claim_waiting(60, ["document.extract_text"], 45)
        assert job is not None
        assert (job.id, job.attempts) == (waited, 1)
        assert queue.claim_waiting(60, ["document.extract_text"], 45) is None, (
            "the other has not waited so long"
        )
        admin.execute("DELETE FROM job")
    queue.close()


def test_after_losing_the_lease_nothing_is_committed(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute("UPDATE job SET locked_by = 'someone-else' WHERE id = %s", (job_id,))
        before = admin.execute("SELECT count(*) FROM job").fetchone()
    with pytest.raises(LeaseLostError):
        queue.complete(job, [FollowUp("core", JobKind.document_text_extracted, result_payload())])
    with psycopg.connect(database["admin"]) as admin:
        assert admin.execute("SELECT count(*) FROM job").fetchone() == before, "the follow-up was rolled back"
    queue.close()


def test_the_ai_role_cannot_read_candidate_data(database: dict[str, str]) -> None:
    with psycopg.connect(database["ai"]) as conn, pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute("SELECT count(*) FROM candidate")


def test_a_long_job_keeps_its_claim_until_another_worker_takes_it(database: dict[str, str]) -> None:
    job_id = enqueue_ai_job(database["admin"], database["tenant"])
    queue = Queue(database["ai"], "pytest-worker")
    job = queue.claim(lease_seconds=60)
    assert job is not None

    def lease_left() -> float:
        with psycopg.connect(database["admin"]) as admin:
            row = admin.execute(
                "SELECT extract(epoch FROM locked_until - now()) FROM job WHERE id = %s", (job_id,)
            ).fetchone()
        assert row is not None
        return float(row[0])

    queue.extend(job, 600)
    assert lease_left() > 500, "the worker's own role may extend its lease"
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute("UPDATE job SET locked_by = 'someone-else' WHERE id = %s", (job_id,))
    with pytest.raises(LeaseLostError):
        queue.extend(job, 600)
    queue.close()


def test_the_meaning_slot_takes_only_meaning_jobs_searches_first(database: dict[str, str]) -> None:
    with psycopg.connect(database["admin"], autocommit=True) as admin:  # a queue of only these three
        admin.execute("DELETE FROM job")
        long_job = enqueue_ai_job(database["admin"], database["tenant"], priority=1)
        ids = []
        for kind, payload, priority in (
            (
                "meaning.read_candidates",
                {"candidates": [{"candidateId": "c", "fingerprint": "f", "roles": []}]},
                9,
            ),
            ("meaning.read_query", {"queryId": "mnq_x", "body": "recruiter"}, 1),
        ):
            row = admin.execute(
                "SELECT job_enqueue(%s, 'ai', %s, %s::jsonb, NULL, now() - interval '1 minute',"
                " p_priority => %s::smallint)",
                (database["tenant"], kind, json.dumps(payload), priority),
            ).fetchone()
            assert row is not None
            ids.append(str(row[0]))
    queue = Queue(database["ai"], "pytest-meaning")
    kinds = ["meaning.read_query", "meaning.read_candidates"]
    first, second = queue.claim_kinds(60, kinds), queue.claim_kinds(60, kinds)
    assert first is not None
    assert second is not None
    assert (first.kind, second.kind) == ("meaning.read_query", "meaning.read_candidates"), "a search first"
    assert queue.claim_kinds(60, kinds) is None, "never another kind of job, however urgent"
    other = queue.claim(60)
    assert other is not None
    assert other.id == long_job
    queue.close()


def test_the_other_slots_never_take_search_by_meanings_jobs(database: dict[str, str]) -> None:
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute("DELETE FROM job")
        row = admin.execute(
            "SELECT job_enqueue(%s, 'ai', 'meaning.read_candidates', %s::jsonb, NULL,"
            " now() - interval '1 minute', p_priority => 1::smallint)",
            (database["tenant"], json.dumps({"candidates": []})),
        ).fetchone()
        assert row is not None
        other = enqueue_ai_job(database["admin"], database["tenant"], priority=5)
    queue = Queue(database["ai"], "pytest-slot")
    kinds = ["meaning.read_query", "meaning.read_candidates"]
    job = queue.claim_except(60, kinds)
    assert job is not None
    assert job.id == other, (
        "the CV first, though the meaning read is more urgent: it waits for the meaning slot"
    )
    assert queue.claim_except(60, kinds) is None, "and never the meaning read"
    queue.close()


def test_a_slot_kept_for_peoples_own_work_never_takes_an_imports(database: dict[str, str]) -> None:
    with psycopg.connect(database["admin"], autocommit=True) as admin:
        admin.execute("DELETE FROM job")
    imported = enqueue_ai_job(database["admin"], database["tenant"], priority=BACKGROUND)
    upkeep = enqueue_ai_job(database["admin"], database["tenant"], priority=UPKEEP)
    queue = Queue(database["ai"], "pytest-slot")
    assert queue.claim_except(60, [], lowest=UPKEEP - 1) is None, "neither is its work"
    uploaded = enqueue_ai_job(database["admin"], database["tenant"], priority=5)
    own = queue.claim_except(60, [], lowest=UPKEEP - 1)
    assert own is not None
    assert own.id == uploaded, "a CV someone uploaded is"
    rest = [queue.claim_except(60, []), queue.claim_except(60, [])]
    assert [j.id for j in rest if j is not None] == [upkeep, imported], "HyPlug's upkeep, then the import's"
    queue.close()
