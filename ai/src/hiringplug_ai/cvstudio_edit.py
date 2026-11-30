"""Checks of a CV edited on the page before CV Studio's renderer lays it out
again: the shape of CV Studio's structure (its contract,
ai/cvstudio/contract/cv.schema.json) and bounds on its size, so a broken or
huge edit is refused with a reason a recruiter can act on, not a crash.
Extra fields CV Studio keeps are allowed, as its contract says."""

from __future__ import annotations

from typing import Any

MAX_TEXT = 20_000  # one value (CV Studio bounds a summary bullet so)
MAX_TOTAL = 300_000  # all the words of one CV
MAX_ITEMS = 300  # entries in one list
MAX_DEPTH = 4  # headings with bullets under bullets

_STRING_FIELDS = {
    "candidate": (
        "name",
        "email",
        "phone",
        "linkedin",
        "industry",
        "industry_sub",
        "notice_period",
        "current_position",
        "current_company",
        "languages",
    ),
    "work": ("date_range", "company", "section_heading"),
    "role": ("title", "date_range", "reason_for_leaving"),
    "education": ("date_range", "institution", "degree", "cgpa", "major", "honors", "description"),
}


class _ProblemError(Exception):
    """Where the edited CV is not CV Studio's shape, in words."""


class _Count:
    def __init__(self) -> None:
        self.total = 0

    def text(self, value: object, where: str) -> None:
        if not isinstance(value, str):
            raise _ProblemError(f"{where} must be text")
        if len(value) > MAX_TEXT:
            raise _ProblemError(f"{where} is too long")
        self.total += len(value)
        if self.total > MAX_TOTAL:
            raise _ProblemError("the CV is too long")


def _items(value: object, where: str) -> list[Any]:
    if not isinstance(value, list):
        raise _ProblemError(f"{where} must be a list")
    if len(value) > MAX_ITEMS:
        raise _ProblemError(f"{where} has too many entries")
    return value


def _fields(entry: object, kind: str, where: str, count: _Count) -> dict[str, Any]:
    if not isinstance(entry, dict):
        raise _ProblemError(f"{where} must be an entry")
    for key in _STRING_FIELDS[kind]:
        if key in entry and entry[key] is not None:
            count.text(entry[key], f"{where}: {key.replace('_', ' ')}")
    return entry


def _bullets(value: object, where: str, count: _Count, depth: int = 1) -> None:
    if depth > MAX_DEPTH:
        raise _ProblemError(f"{where} is nested too deep")
    for i, bullet in enumerate(_items(value, where), 1):
        if isinstance(bullet, dict):
            count.text(bullet.get("heading", ""), f"{where}, heading {i}")
            _bullets(bullet.get("bullets", []), f"{where}, under heading {i}", count, depth + 1)
        else:
            count.text(bullet, f"{where}, bullet {i}")


def problem(cv: object) -> str | None:
    """What makes an edited CV impossible to lay out, or None when it is fine."""
    try:
        _check(cv, _Count())
    except _ProblemError as exc:
        return str(exc)
    return None


def _check(cv: object, count: _Count) -> None:
    if not isinstance(cv, dict):
        raise _ProblemError("the CV must be CV Studio's structure")
    candidate = _fields(cv.get("candidate"), "candidate", "the header", count)
    if "address" in candidate and not isinstance(candidate["address"], dict | None):
        raise _ProblemError("the header: address must be an entry")
    if cv.get("summary_bullets") is not None:
        for i, line in enumerate(_items(cv["summary_bullets"], "About Him / Her"), 1):
            count.text(line, f"About Him / Her, bullet {i}")
    for i, work in enumerate(_items(cv.get("work_experiences"), "Work experiences"), 1):
        _fields(work, "work", f"Job {i}", count)
        for j, role in enumerate(_items(work.get("roles", []), f"Job {i}: roles"), 1):
            _fields(role, "role", f"Job {i}, role {j}", count)
            _bullets(role.get("bullets", []), f"Job {i}, role {j}", count)
    for i, school in enumerate(_items(cv.get("education"), "Education"), 1):
        _fields(school, "education", f"Education {i}", count)
    for i, cert in enumerate(_items(cv.get("certifications"), "Certifications"), 1):
        count.text(cert, f"Certification {i}")
    for i, group in enumerate(_items(cv.get("skills"), "Skills"), 1):
        if not isinstance(group, dict):
            raise _ProblemError(f"Skills {i} must be an entry")
        count.text(group.get("category", ""), f"Skills {i}: category")
        items = group.get("items", "")
        for item in items if isinstance(items, list) else [items]:
            count.text(item, f"Skills {i}")
