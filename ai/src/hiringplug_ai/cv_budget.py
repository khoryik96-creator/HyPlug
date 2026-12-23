"""The budget an owner or admin gave the paid AI for the JobAdder archive's
résumés (1.254.15).

The free rules read the archive; the AI reads only as many résumés as were
chosen, within a fixed number of tokens. Before a résumé's paid calls the
worker takes the most they could use (jobs/jobadder_cv.py) from its budget
(jobadder_cv_ai_take(), migration 00346, one statement in the database, so
several workers and a job tried again share it), and Go puts back what was
not spent. Not covered, or not known: the rules alone read it.
"""

from __future__ import annotations

import contextlib
import logging
import threading
from collections.abc import Callable
from typing import Any

import psycopg

log = logging.getLogger(__name__)


class CvBudget:
    """Takes a résumé's tokens from its budget; shared by the worker's slots."""

    def __init__(self, database_url: str, connect: Callable[[str], Any] = psycopg.connect) -> None:
        self._url = database_url
        self._connect = connect
        self._lock = threading.Lock()
        self._conn: Any = None

    def take(self, tenant_id: str, person_id: str, run_key: str, tokens: int) -> bool:
        """Whether this reading may ask the AI, its tokens taken; False when
        the budget does not cover them, or cannot be asked (tried twice: a
        connection the database closed meanwhile is opened again)."""
        with self._lock:
            for _ in range(2):
                try:
                    if self._conn is None:
                        self._conn = self._connect(self._url)
                        self._conn.autocommit = True
                    row = self._conn.execute(
                        "SELECT jobadder_cv_ai_take(%s, %s, %s, %s)", (tenant_id, person_id, run_key, tokens)
                    ).fetchone()
                    return bool(row and row[0])
                except psycopg.Error:
                    conn, self._conn = self._conn, None
                    if conn is not None:
                        with contextlib.suppress(psycopg.Error):
                            conn.close()
            log.warning("could not ask the archive's AI budget: the rules alone read the CV")
            return False
