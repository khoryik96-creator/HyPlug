"""CV Studio's "About Him / Her" summary, written while a CV is formatted
(cv-format.js: requestFormattingSummary): its prompt and its reading of the
answer come from its own candidate-summary.js, run by Node through
summary_cli.cjs; lines stating the candidate's pay are then removed, as its
server does (strip_candidate_pay).
"""

from __future__ import annotations

import json
import re
import subprocess
from typing import Any

import cvstudio_cv_normalize as normal  # type: ignore[import-not-found]

from .cvstudio import ENGINE  # also puts CV Studio's engine on the module path

TIMEOUT_SECONDS = 30
MAX_TOKENS = 1000  # CV Studio's, for the summary written while formatting


class SummaryError(RuntimeError):
    """CV Studio's summary helpers could not run (never carries CV text)."""


def _call(op: str, **request: Any) -> Any:
    done = subprocess.run(  # noqa: S603 - fixed program and script, our own files
        ["node", str(ENGINE / "summary_cli.cjs")],  # noqa: S607 - node from PATH
        input=json.dumps({"op": op, **request}, ensure_ascii=False),
        capture_output=True,
        text=True,
        timeout=TIMEOUT_SECONDS,
        check=False,
    )
    try:
        answer = json.loads(done.stdout or "{}")
    except ValueError as exc:
        raise SummaryError(f"CV Studio's summary helpers ({op}) failed") from exc
    if not isinstance(answer, dict) or not answer.get("ok"):
        raise SummaryError(f"CV Studio's summary helpers ({op}) failed")
    return answer.get("value")


def prompt(cv_text: str, *, length: str = "normal", focus: str = "general", direction: str = "") -> str:
    """CV Studio's prompt: short (4-5 bullets), normal (6-7) or detailed
    (8-10); bringing out its focus (general, technology, leadership or
    commercial) and following the recruiter's direction and tone."""
    return str(_call("prompt", cv=cv_text, detail=length, focus=focus, direction=direction))


def bullets(answer: str) -> tuple[list[str], int]:
    """The summary's bullets from the AI's answer, without lines stating the
    candidate's pay; and how many such lines were removed."""
    lines = [str(x) for x in _call("bullets", text=answer)]
    kept, removed = normal._cv_strip_pay_from_summary_counted(lines)
    return [str(x) for x in kept], int(removed)


# A skills group that is the candidate's own profile, as CV Studio's blind
# checks name one (cvstudio_blind_mask: summary categories), with or without
# "Professional", "Career" or "Executive" in front.
_PROFILE_GROUP = re.compile(
    r"^(?:(?:professional|career|executive)\s+)?(?:summary|profile|overview|objective"
    r"|about(?:\s+him(?:\s*/\s*her)?|\s+her|\s+the\s+candidate)?)$",
    re.IGNORECASE,
)
REPEATS_AT = 0.6  # of a group's words also in the summary: it says the same again


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9+#]{4,}", text.lower()))


def without_repeated_profile(cv: dict[str, Any]) -> int:
    """Leave out a skills group that is the candidate's profile saying again
    what the About Him / Her already says, so the formatted CV does not repeat
    itself under Skills. A group with other words (personal details, a
    different paragraph) stays. Returns how many groups were left out."""
    said = _words(" ".join(str(line) for line in cv.get("summary_bullets") or [] if str(line).strip()))
    skills = cv.get("skills")
    if not said or not isinstance(skills, list):
        return 0
    kept = []
    for group in skills:
        heading = (
            str(group.get("category") or "").strip().rstrip(":").strip() if isinstance(group, dict) else ""
        )
        items = group.get("items") if isinstance(group, dict) else None
        text = " ".join(map(str, items)) if isinstance(items, list) else str(items or "")
        words = _words(text)
        if _PROFILE_GROUP.match(heading) and words and len(words & said) / len(words) >= REPEATS_AT:
            continue
        kept.append(group)
    cv["skills"] = kept
    return len(skills) - len(kept)
