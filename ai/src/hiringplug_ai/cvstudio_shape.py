"""HyPlug's own touches to CV Studio's reading of a CV before it is drawn.
CV Studio's copied files stay as they are (cvstudio/SHA256SUMS.txt).

- A group inside a group (a project label holding named projects, each with
  its own lines) is lifted out as groups one after another, in the same
  order: CV Studio's Word renderer draws two levels (a role's lines, and
  headings with their lines) and printed only the name of a group inside a
  group, dropping its lines; the page editor dropped it whole on Save.
- A school finished on one date ("Completed: March 2019") keeps that date:
  CV Studio asks the AI for a range only, so a single date was left out.
"""

from __future__ import annotations

import copy
import re
from typing import Any

_MONTH = (
    r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|"
    r"Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
)
# "Completed: March 2019", "Graduated in 2019", "Date of completion - 03/2019".
_FINISHED = re.compile(
    r"\b(?:completed|completion|graduated|graduation|conferred)\b[^\n\d]{0,20}?"
    rf"(?P<date>{_MONTH}\.?,?\s+(?:19|20)\d{{2}}|\d{{1,2}}/(?:19|20)\d{{2}}|(?:19|20)\d{{2}})\b",
    re.IGNORECASE,
)
_LOOK_AHEAD = 4  # lines under a school's name or degree where its date may be


def _heading(item: dict[str, Any]) -> str:
    return str(item.get("heading") or item.get("title") or "").strip()


def _lift(group: dict[str, Any], out: list[Any]) -> None:
    """The group with its own lines, then each group inside it, lifted the same
    way. A line after an inner group stays after it, as it was drawn."""
    own = {k: v for k, v in group.items() if k not in ("bullets", "items")}
    own["bullets"] = []
    out.append(own)
    current = own
    for sub in group.get("bullets") or group.get("items") or []:
        if isinstance(sub, dict) and _heading(sub):
            _lift(sub, out)
            current = out[-1]
        elif isinstance(sub, dict):  # a group without a name: its lines
            current["bullets"].extend(
                s for s in sub.get("bullets") or sub.get("items") or [] if isinstance(s, str)
            )
        elif isinstance(sub, str):
            current["bullets"].append(sub)


def flat_groups(cv: dict[str, Any]) -> dict[str, Any]:
    """A copy of the CV whose roles hold lines and named groups of lines only."""
    out = copy.deepcopy(cv)
    for exp in out.get("work_experiences") or []:
        if not isinstance(exp, dict):
            continue
        for role in exp.get("roles") or []:
            if not isinstance(role, dict) or not isinstance(role.get("bullets"), list):
                continue
            flat: list[Any] = []
            for item in role["bullets"]:
                if isinstance(item, dict) and _heading(item):
                    _lift(item, flat)
                else:
                    flat.append(item)
            role["bullets"] = flat
    return out


def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


_MIN_NAME = 2  # a name of one letter says nothing; "BA", "MBA", "UTM" are names (matched as whole words)


def _names(school: dict[str, Any]) -> list[str]:
    names = (_squash(str(school.get(k) or "")) for k in ("degree", "institution"))
    return [n for n in names if len(n) >= _MIN_NAME]


def _named(line: str, names: list[str]) -> int:
    """How many of the names the line has, each as whole words."""
    return sum(1 for n in names if re.search(rf"(?<!\w){re.escape(n)}(?!\w)", line))


def _date_under(lines: list[str], at: int, others: list[str], taken: set[int]) -> str:
    """The finishing date on the line at, or the few lines under it, up to
    the next school; not one another school took already."""
    for k in range(at, min(len(lines), at + 1 + _LOOK_AHEAD)):
        if k > at and _named(lines[k], others):
            break  # another school's lines: its date is its own
        found = None if k in taken else _FINISHED.search(lines[k])
        if found:
            taken.add(k)
            return found.group("date").strip().title()
    return ""


def education_dates(cv: dict[str, Any], source: str) -> dict[str, Any]:
    """A copy of the CV where a school with no dates takes the date the CV says
    it was finished on, found on its degree's or school's line (one naming
    both first) or the few lines under it, before the next school's. A date
    goes to one school only."""
    out = copy.deepcopy(cv)
    lines = [_squash(line) for line in str(source or "").splitlines()]
    schools = [s for s in out.get("education") or [] if isinstance(s, dict)]
    taken: set[int] = set()
    for i, school in enumerate(schools):
        names = _names(school)
        if str(school.get("date_range") or "").strip() or not names:
            continue
        others = [n for j, o in enumerate(schools) if j != i for n in _names(o) if n not in names]
        found = [at for at, line in enumerate(lines) if _named(line, names)]
        starts = sorted(found, key=lambda at: -_named(lines[at], names))
        for at in starts:
            date = _date_under(lines, at, others, taken)
            if date:
                school["date_range"] = date
                break
    return out


def shaped(cv: dict[str, Any], source: str) -> dict[str, Any]:
    """Both touches, after CV Studio's rules read the AI's answer."""
    return education_dates(flat_groups(cv), source)
