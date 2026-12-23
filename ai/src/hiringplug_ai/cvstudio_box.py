"""The box at the top of a formatted CV (the last or current position and
company), told again from the first real job where CV Studio had it from a line
of contact details read as the first job (cvstudio_contacts takes that out)."""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any


def _first_job(jobs: Any) -> dict[str, Any]:
    return jobs[0] if isinstance(jobs, list) and jobs and isinstance(jobs[0], dict) else {}


def _first_role(jobs: Any) -> dict[str, Any]:
    roles = _first_job(jobs).get("roles")
    first = roles[0] if isinstance(roles, list) and roles else None
    return first if isinstance(first, dict) else {}


_BOX: dict[str, Callable[[Any], str]] = {
    "current_position": lambda jobs: str(_first_role(jobs).get("title") or ""),
    "current_company": lambda jobs: str(_first_job(jobs).get("company") or ""),
}
# A job they are still in: "Jan 2019 to Present", "Mac 2019 to Kini", "Since 2019", "2019 -".
_GOES_ON = re.compile(
    r"\b(?:present|current(?:ly)?|now|ongoing|(?:to|till)\s*date|kini|sekarang)\b|\u81f3\u4eca|\u73b0\u5728|\u73fe\u5728"
    r"|^\W*(?:since|sejak)\b|\d\s*(?:[-\u2013\u2014]|\bto)\s*$",
    re.I,
)


def box_from_jobs(cv: dict[str, Any], before: dict[str, Any], *, line_taken_out: bool) -> None:
    """Where a contact line said the last position or company, the first real
    job's, as the renderer does with an empty one. And once such a line is
    taken out of the jobs, whether the candidate is still in the first: CV
    Studio had "last" from the line's figures. Dates that do not say leave it."""
    box, was, jobs = cv.get("candidate"), before.get("candidate"), cv.get("work_experiences")
    if not isinstance(box, dict):
        return
    if isinstance(was, dict) and any(was.get(name) and not box.get(name) for name in _BOX):
        for name, first in _BOX.items():
            box[name] = box.get(name) or first(jobs)
    dates = str(_first_role(jobs).get("date_range") or _first_job(jobs).get("date_range") or "")
    if line_taken_out and re.search(r"\d", dates):
        box["is_employed"] = bool(_GOES_ON.search(dates))
