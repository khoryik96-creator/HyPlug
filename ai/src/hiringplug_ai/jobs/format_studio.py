"""cv.format_studio: format a candidate's CV CV Studio's way, and send the
Word file back to Go (cv.studio_formatted), which saves it with their
documents.

The order is CV Studio's own: the CV's text (lines stating the candidate's
pay removed first, so they never reach the AI); the AI reads it into CV
Studio's structure with its prompt; CV Studio's rules tidy and check it
against the text (a warning when something may be lost or changed), and the
candidate's phone, email and profile links are taken out; for a blind CV the
AI anonymises it and CV Studio's checks run again; its renderer writes the
Word file with its template, and the file is read once more for them. Anything
that fails is sent back as the reason, never raised, so the person waiting
sees why.
"""

from __future__ import annotations

import base64
import logging
from collections.abc import Callable
from typing import TYPE_CHECKING

from .. import cvstudio, cvstudio_summary
from ..contracts import CvFormatStudioJob, CvStudioFormattedJob, JobKind, StudioCvBulletLevel
from ..extraction import extract
from ..providers import ProviderError
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_SOURCE_CHARS = 60_000
PARSE_TOKENS = 16_000  # a long CV's structure
BLIND_TOKENS = 16_000
# A CV's parts as CV Studio names them (contract/cv.schema.json).
CV_PARTS = ("candidate", "work_experiences", "education", "certifications", "skills", "summary_bullets")


class _FailedError(Exception):
    """A reason to send back instead of a file."""


def run(payload: CvFormatStudioJob, deps: Deps) -> list[FollowUp]:
    tokens = {"in": 0, "out": 0}
    model: list[str] = []
    result = CvStudioFormattedJob(
        studioCvId=payload.studioCvId,
        docxBase64=None,
        error=None,
        warning=None,
        payStatementsRemoved=0,
        model=None,
        inputTokens=0,
        outputTokens=0,
    )
    try:
        docx, warning, removed, cv, levels = _format(payload, deps, tokens, model)
        result.docxBase64 = base64.b64encode(docx).decode("ascii")
        # Kept by Go, so the CV can be edited on the page and laid out again.
        result.cv = cv
        result.bulletLevels = kept_levels(levels)
        result.warning = warning[:4000] if warning else None
        result.payStatementsRemoved = removed
    except _FailedError as exc:
        result.error = str(exc)[:2000]
    except ProviderError as exc:
        result.error = str(exc)[:2000]
    result.model = model[-1] if model else None
    result.inputTokens, result.outputTokens = tokens["in"], tokens["out"]
    log.info(
        "studio cv",
        extra={
            "studio_cv_id": payload.studioCvId.root,
            "ok": result.error is None,
            "warning": result.warning is not None,
            "tokens": tokens["in"] + tokens["out"],
        },
    )
    return [FollowUp(queue=RESULT_QUEUE, kind=JobKind.cv_studio_formatted, payload=result)]


def _format(
    payload: CvFormatStudioJob, deps: Deps, tokens: dict[str, int], model: list[str]
) -> tuple[bytes, str | None, int, dict[str, object], list[object]]:
    ai = deps.provider(payload.ai, long=True)  # a whole CV as JSON: minutes for a long one
    if ai is None:
        raise _FailedError("no AI provider is set up")
    data = deps.download(payload.downloadUrl, deps.max_download_bytes)
    read = extract(data, ocr=deps.ocr, limits=deps.limits)
    if not read.text or not read.text.strip():
        raise _FailedError(read.error or "no text was found in the CV")
    text, removed = cvstudio.without_pay(read.text[:MAX_SOURCE_CHARS])
    source = cvstudio.prepare_source(text)

    def ask_text(system: str, user: str, max_tokens: int) -> str:
        deps.keep_alive()  # this job stays ours for the call: no second worker pays for it again
        done = ai.complete(system, user, max_tokens=max_tokens)
        tokens["in"] += done.input_tokens
        tokens["out"] += done.output_tokens
        model.append(done.model)
        return done.text

    def ask(system: str, user: str, max_tokens: int) -> dict[str, object]:
        value = cvstudio.answer_json(ask_text(system, user, max_tokens), *CV_PARTS)
        if value is None:
            raise _FailedError("the AI's answer could not be read")
        return value

    parsed = ask(cvstudio.parse_prompt(payload.correctLanguage), source, PARSE_TOKENS)
    try:
        checked = cvstudio.after_parse(
            parsed, source, correct_language=payload.correctLanguage, keep_source_summary=payload.blind
        )
    except Exception as exc:
        log.exception("cv studio rules failed")
        raise _FailedError("CV Studio's rules could not use the AI's reading") from exc
    cv = checked["data"]
    warning = checked.get("warning") if checked.get("degraded") else None
    removed += _with_summary(payload, cv, checked, ask_text, text)
    cv = cvstudio.without_contacts(cv, text)  # the summary just written too, before anything is blinded

    levels = checked.get("bullet_levels") or []
    if payload.contentType.endswith("wordprocessingml.document"):  # the Word file's own list depth first
        levels = cvstudio.merge_levels(cvstudio.docx_bullet_levels(data), levels)
    levels = cvstudio.settled_levels(cv, levels)

    identity: dict[str, object] | None = None
    if payload.blind:
        prepared, pay = cvstudio.prepare_blind(cv)
        removed += pay
        identity = dict(prepared.get("candidate") or {})
        cv = _blind(
            prepared,
            ask(cvstudio.blind_prompt(payload.neutralGender), cvstudio.blind_request(prepared), BLIND_TOKENS),
        )
        # Blinding changes some bullets' words: each keeps its source bullet's depth.
        levels = cvstudio.blind_levels(list(levels), prepared, cv)
    deps.keep_alive()
    try:
        docx = cvstudio.render(cv, alignment=payload.alignment.value, bullet_levels=list(levels))
    except Exception as exc:
        log.exception("cv studio renderer failed")
        raise _FailedError("the Word file could not be made") from exc
    _check_file(docx, cv, text, identity)
    return docx, str(warning) if warning else None, removed, cv, list(levels)


def _check_file(docx: bytes, cv: dict[str, object], text: str, identity: dict[str, object] | None) -> None:
    """The file itself, as the client would open it, never only the data: no
    way round the agency in any CV, nothing of who they are in a blind one."""
    reached = cvstudio.contacts_left(docx, cv, text, identity)
    if reached:
        shown = " and ".join(reached)
        raise _FailedError(f"This CV would still show the candidate's {shown}, so it was not saved.")
    left = cvstudio.identity_left(docx, identity) if identity is not None else []
    if left:
        shown = " and ".join(left)
        raise _FailedError(f"This blind CV would still show the candidate's {shown}, so it was not saved.")


def kept_levels(levels: list[object]) -> list[StudioCvBulletLevel]:
    """CV Studio's bullet depths, as kept with the CV: one per bullet, within
    the renderer's range; a bullet at the top needs none."""
    out: list[StudioCvBulletLevel] = []
    for entry in levels:
        if not isinstance(entry, dict):
            continue
        text, level = str(entry.get("text") or "")[:20000], entry.get("level")
        if text and isinstance(level, int) and level > 0:
            out.append(StudioCvBulletLevel(text=text, level=min(level, 8)))
    return out


def _blind(prepared: dict[str, object], answer: dict[str, object]) -> dict[str, object]:
    """CV Studio's checks of the AI's anonymised CV; its own reason when it refuses one."""
    try:
        return cvstudio.after_blind(answer, prepared)
    except Exception as exc:
        reason = cvstudio.blind_refusal(exc)
        if reason is None:
            log.exception("cv studio blind checks failed")
            reason = "CV Studio's blind checks could not use the AI's answer"
        raise _FailedError(reason) from exc


def _with_summary(
    payload: CvFormatStudioJob,
    cv: dict[str, object],
    checked: dict[str, object],
    ask_text: Callable[[str, str, int], str],
    cv_text: str,
) -> int:
    """CV Studio's About Him / Her, written from the CV (its pay already
    removed), replacing the summary read from it. A blind CV gets the same
    bullets (the blind step then anonymises them, one for one), so it reads
    like the formatted CV rather than as the CV's own paragraph.
    Returns the lines stating pay removed from the summary."""
    if payload.summary.value == "none":
        return int(str(checked.get("summary_pay_removed") or 0))
    focus = payload.summaryFocus.value if payload.summaryFocus else "general"
    cv["summary_bullets"], pay = _summary(
        ask_text, cv_text, length=payload.summary.value, focus=focus, direction=payload.summaryDirection or ""
    )
    cvstudio_summary.without_repeated_profile(cv)  # said once, in About Him / Her
    return pay


def _summary(
    ask_text: Callable[[str, str, int], str], cv_text: str, *, length: str, focus: str, direction: str
) -> tuple[list[str], int]:
    """CV Studio's About Him / Her: its prompt sent alone, its reading of the
    answer, then lines stating the candidate's pay removed. An answer with no
    bullets fails the run (as CV Studio's does), unless pay was all it said."""
    try:
        prompt = cvstudio_summary.prompt(cv_text, length=length, focus=focus, direction=direction)
        answer = ask_text("", prompt, cvstudio_summary.MAX_TOKENS)
        bullets, pay = cvstudio_summary.bullets(answer)
    except cvstudio_summary.SummaryError as exc:
        log.exception("cv studio summary helpers failed")
        raise _FailedError("CV Studio's summary could not be written") from exc
    if not bullets and not pay:
        raise _FailedError("the AI wrote no About Him / Her summary")
    return bullets, pay
