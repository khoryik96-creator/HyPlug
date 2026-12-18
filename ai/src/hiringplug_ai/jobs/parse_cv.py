"""document.parse_cv: read profile details out of a CV's text and send them to Go."""

from __future__ import annotations

import logging
import os
import traceback
from dataclasses import dataclass
from typing import TYPE_CHECKING

from ..contracts import (
    DocumentCvParsedJob,
    DocumentParseCvJob,
    JobadderCvReadJob,
    JobKind,
    ParsedProfile,
)
from ..learned.model import Learned
from ..parsing import parse_cv
from ..parsing.names import tidy_case
from ..providers import ProviderError
from ..queue import FollowUp
from . import cv_ai, cv_contacts, cv_history
from .ai_answers import Answers, kept_from

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

# The jobs whose CV text is read alike (the same fields, by the contract).
CvToRead = DocumentParseCvJob | JobadderCvReadJob


@dataclass(frozen=True)
class Reading:
    """What reading a CV's text gave: the profile (None when it failed, with
    why), and the AI it used."""

    profile: ParsedProfile | None
    error: str | None = None
    tokens: int = 0
    ai: Answers | None = None
    saved: int = 0


def run(payload: DocumentParseCvJob, deps: Deps) -> list[FollowUp]:
    got = read(payload, deps, {"document_id": payload.documentId.root})
    return [_result(payload, got)]


def read(payload: CvToRead, deps: Deps, ref: dict[str, str]) -> Reading:
    """Reads a CV's text the way HyPlug reads every CV: the rules first, then
    the AI where the job allows it (aiText never holds salary figures). Also
    reads the archive's résumés (jobadder.cv_read). `ref` names the CV in logs."""
    tokens = saved = 0
    ai: Answers | None = None
    try:
        learned = Learned.of(payload.learned)
        profile = parse_cv(payload.text, file_name=payload.fileName, learned=learned)
        # What the learned scorer is sure of, the AI does not double-check (1.194.0).
        sure = learned.sure(profile.confidence, cv_contacts.FIELDS) if learned else frozenset()
        provider = None
        if payload.useAi and payload.aiText:
            try:
                provider = deps.provider(payload.ai)
            except ProviderError as exc:  # a key that cannot be opened, or paid AI paused
                log.warning("the AI was not used: %s", exc, extra=ref)
        # The same text read before: what the AI answered then is given back,
        # and only a new question goes to the AI (never paid twice).
        kept = kept_from(payload.aiAnswers)
        if payload.aiText and (provider is not None or kept):
            ai = Answers(kept, provider)
        if ai is not None and payload.aiText:
            try:
                # The AI reads the work history whenever it is on (the rules confuse a
                # client or a team with the employer), then fills what is still missing.
                labels = [i.root for i in payload.industries or []]
                # never the salary figures
                history = cv_history.read(profile, payload.aiText, ai, labels, sure)
                filled = cv_ai.fill(history.profile, payload.aiText, ai)
                profile, tokens, saved = filled.profile, history.tokens + filled.tokens, history.saved
            except Exception:  # an AI-step bug must not lose the rules' reading
                log.warning("ai fill failed", exc_info=True, extra=ref)
    except Exception as exc:  # a rule bug must not leave the CV "being read" forever
        # Retrying cannot change the outcome for the same text: report the
        # failure, so the document shows "details could not be read", and where
        # it broke, to be fixed (never the exception's message: it may quote the CV).
        log.warning("cv could not be parsed", exc_info=True, extra=ref)
        return Reading(None, f"The details could not be read from this CV ({where(exc)}).")
    profile = in_normal_capitals(profile)
    # Counts only: CV contents (names, emails) never go in logs.
    log.info(
        "cv parsed",
        extra={
            **ref,
            "parser": profile.parser,
            "jobs": len(profile.experience),
            "schools": len(profile.education),
            "skills": len(profile.skills),
            "ai_tokens": tokens,
            "ai_checks_saved": saved,
        },
    )
    return Reading(profile, None, tokens, ai, saved)


def in_normal_capitals(profile: ParsedProfile) -> ParsedProfile:
    """The profile with the name, and the AI's other reading of it, in normal
    capitals (tidy_case, 1.224.3): the AI may answer "DANA LIM". The quote stays
    as the CV wrote it (the name is found in the CV whatever its case)."""
    two_ways = [t for t in profile.readTwoWays or [] if t.field.value == "fullName"]
    names = [s for s in (profile.fullName, *(t.other for t in two_ways)) if s is not None]
    if all(tidy_case(s.value) == s.value for s in names):
        return profile
    p = profile.model_copy(deep=True)
    if p.fullName is not None:
        p.fullName.value = tidy_case(p.fullName.value)
    for t in p.readTwoWays or []:
        if t.field.value == "fullName":
            t.other.value = tidy_case(t.other.value)
    return p


def where(exc: BaseException) -> str:
    """The error's type and the parser line it came from ("IndexError at experience.py:120"): no CV text."""
    frames = traceback.extract_tb(exc.__traceback__)
    ours = [f for f in frames if "hiringplug_ai" in f.filename] or frames
    if not ours:
        return type(exc).__name__
    last = ours[-1]
    return f"{type(exc).__name__} at {os.path.basename(last.filename)}:{last.lineno}"


def _result(payload: DocumentParseCvJob, got: Reading) -> FollowUp:
    return FollowUp(
        queue=RESULT_QUEUE,
        kind=JobKind.document_cv_parsed,
        payload=DocumentCvParsedJob(
            documentId=payload.documentId,
            profile=got.profile,
            errorMessage=got.error,
            aiTokens=got.tokens,
            runKey=payload.runKey,  # unchanged: the reading's AI use counts once
            aiAnswers=got.ai.to_keep()
            if got.ai is not None
            else None,  # kept with the text for its next reading
            aiChecksSaved=got.saved,
        ),
    )
