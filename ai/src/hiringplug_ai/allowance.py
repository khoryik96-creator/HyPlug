"""The company's AI allowance, asked again before each paid call.

The API checks the allowance when it queues AI work, holding an estimate
for it; a job queued within the allowance may run when another limit was
reached meanwhile (a batch, a long queue). Before each paid call the worker
asks the database which of the company's limits is reached
(ai_allowance_reached(), migration 00220; its role may call only this, the
queue, the paid-AI switch, its heartbeat and cv_budget.py's take): the
month's, today's (all features together) or the job's feature's own. A
reached limit is treated like paid AI paused, for that job: a CV is read by
the rules alone, an assistant question answered with why. Answers are kept a
few seconds.
"""

from __future__ import annotations

import contextlib
import logging
import threading
import time
from collections.abc import Callable
from typing import Any

import psycopg

from .contracts import JobKind
from .paid_switch import PaidAIPausedError

log = logging.getLogger(__name__)

# The feature each paid AI job spends for (as the API's aiusage.featureOfJob).
FEATURE_OF_KIND: dict[str, str] = {
    JobKind.assistant_ask.value: "assistant",
    JobKind.assistant_email.value: "assistant_email",
    JobKind.match_score.value: "fit_score",
    JobKind.talent_rank.value: "talent_search",
    JobKind.document_parse_cv.value: "cv_reading",
    JobKind.jobadder_cv_read.value: "cv_reading",
    JobKind.cv_format_studio.value: "cv_studio",
    JobKind.jd_blind.value: "jd_blind",
    JobKind.job_read_jd.value: "jd_reading",
    JobKind.company_industry.value: "industry_pick",
    JobKind.lead_titles_suggest.value: "lead_finder",
    JobKind.dictation_sort.value: "call_notes",
    JobKind.call_summary_write.value: "call_notes",
    JobKind.talent_write_search.value: "talent_search",
    JobKind.interview_prep_write.value: "interview_prep",
    JobKind.aiprovider_check.value: "provider_check",
    JobKind.companion_suggest_fix.value: "linkedin_fix",
    JobKind.company_read_benefits.value: "assistant",  # Bola reading a client's benefits
    JobKind.company_read_terms.value: "assistant",  # and its terms of business
}

REACHED = {
    "month": "this month's AI limit is reached (Settings > AI usage), so the AI was not asked",
    "day": "today's AI limit is reached (Settings > AI usage), so the AI was not asked",
    "feature": "this feature's own monthly AI limit is reached (Settings > AI usage): the AI was not asked",
    "unknown": "the AI allowance could not be checked, so the AI was not asked",
}


class AllowanceReachedError(PaidAIPausedError):
    """A limit of the company's AI allowance is reached: handled like paid AI
    paused (the rules alone, or the job failed with why), never an outage."""


class Allowance:
    """Which of a company's AI limits is reached, kept `ttl` seconds per
    company and feature; shared by the worker's slots (threads)."""

    def __init__(
        self,
        database_url: str,
        *,
        default_tokens: int,
        time_zone: str,
        ttl: float = 5.0,
        clock: Callable[[], float] = time.monotonic,
        connect: Callable[[str], Any] = psycopg.connect,
    ) -> None:
        self._url = database_url
        self._default = default_tokens
        self._zone = time_zone
        self._ttl = ttl
        self._clock = clock
        self._connect = connect
        self._lock = threading.Lock()
        self._conn: Any = None
        self._known: dict[tuple[str, str], tuple[str | None, float]] = {}

    def reached(self, tenant_id: str, feature: str) -> str | None:
        """'month', 'day' or 'feature' when that limit is reached; None when
        the AI may be asked. Never known (the database cannot be asked; tried
        twice: a connection it closed meanwhile is opened again): 'unknown',
        and no paid call."""
        key = (tenant_id, feature)
        with self._lock:
            now = self._clock()
            known = self._known.get(key)
            if known is not None and now - known[1] < self._ttl:
                return known[0]
            failed: psycopg.Error | None = None
            for _ in range(2):
                try:
                    if self._conn is None:
                        self._conn = self._connect(self._url)
                        self._conn.autocommit = True
                    row = self._conn.execute(
                        "SELECT ai_allowance_reached(%s, %s, %s, %s)",
                        (tenant_id, feature, self._default, self._zone),
                    ).fetchone()
                except psycopg.Error as exc:
                    self._close()
                    failed = exc
                    continue
                answer = None if row is None or row[0] is None else str(row[0])
                self._known[key] = (answer, now)
                return answer
            log.warning("could not check the AI allowance", exc_info=failed)
            return known[0] if known is not None else "unknown"

    def _close(self) -> None:
        conn, self._conn = self._conn, None
        if conn is not None:
            with contextlib.suppress(psycopg.Error):
                conn.close()


def refuse_if_reached(reached: str | None) -> None:
    """Raises AllowanceReachedError when a limit is reached."""
    if reached is not None:
        raise AllowanceReachedError(REACHED.get(reached, REACHED["month"]))
