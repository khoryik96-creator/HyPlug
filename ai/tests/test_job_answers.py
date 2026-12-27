"""Every job that asks an AI for JSON reads the answer the same way
(providers/answers.py), checked through its own run(): a bracket too many, more
keys or words around it and a line break as it is change nothing, and an answer
cut off is no answer. Each job used to read it in its own way, and one bracket
too many threw the whole answer away (1.261.10). Wherever that bracket stands,
nobody gets a part of the answer as if it were all. A fake AI; made-up people."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

import pytest

from hiringplug_ai.contracts import DocumentParseCvJob, JobKind, JobReadJdJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, Deps
from hiringplug_ai.providers import Completion

from . import documents
from .test_blind_jd import FRESH
from .test_blind_jd import job as blind_job
from .test_call_summary import job as call
from .test_companion_fix import job as gone_place
from .test_cv_history import CV
from .test_cv_history import answer as history
from .test_dictation_sort import job as notes
from .test_format_studio import PARSED, SOURCE, a_docx
from .test_format_studio import job as cv_to_format
from .test_interview_prep import ITEM
from .test_interview_prep import payload as interview
from .test_jd_ai import ANSWER as JD_DETAILS
from .test_jd_ai import JD
from .test_lead_titles import job as leads
from .test_match import payload as match
from .test_read_benefits import ANSWER as BENEFITS
from .test_read_benefits import PASTED_BYTES
from .test_read_benefits import job as benefits
from .test_read_terms import ANSWER as TERMS_ANSWER
from .test_read_terms import DATA as TERMS_BYTES
from .test_read_terms import job as terms
from .test_talent_rank import payload as search
from .test_talent_write_search import job as search_said

CV_JOB = DocumentParseCvJob.model_validate(
    {"documentId": "doc_01jbz6w0m0k8q9x2r3s4t5v6w7", "text": CV, "useAi": True, "aiText": CV}
)
JD_JOB = JobReadJdJob.model_validate(
    {
        "jdFileId": "jdf_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "downloadUrl": "http://files.test/jd",
        "contentType": "application/pdf",
        "fileName": "jd.pdf",
        "sizeBytes": 1,
        "useAi": True,
    }
)

CONTACTS = {"fullName": "NUR AINA BINTI KAMAL", "email": "nur.aina@example.com", "phone": None}
SEARCH = {"availability": ["looking"], "nationality": ["MY"], "location": "Johor Bahru", "noticeMaxDays": 30}

# What each job is asked, a good answer to it, and the file it reads.
JOBS: dict[JobKind, tuple[Any, dict[str, Any], bytes]] = {
    JobKind.dictation_sort: (notes(), {"sections": {"rfl": "No growth."}, "other": "Has a cat."}, b""),
    JobKind.call_summary_write: (call(), {"situation": ["Payroll lead"], "next_steps": ["Send the CV"]}, b""),
    JobKind.lead_titles_suggest: (leads(), {"titles": ["Finance Manager"], "keywords": ["MFRS"]}, b""),
    JobKind.talent_write_search: (search_said(), {"boolean": "ACCA", "filters": SEARCH}, b""),
    JobKind.companion_suggest_fix: (gone_place(), {"fixes": {"hr.card": ['[role="listitem"]']}}, b""),
    JobKind.match_score: (
        match(),
        {"requirements": [{"requirement": "Degree in Accounting", "verdict": "met"}], "summary": "A fit."},
        b"",
    ),
    JobKind.talent_rank: (search(), {"results": [{"ref": "C1", "fit": 88}], "summary": "One."}, b""),
    JobKind.interview_prep_write: (interview(), {"summary": "Depth.", "softSkills": [ITEM]}, b""),
    JobKind.company_read_benefits: (benefits(), BENEFITS, PASTED_BYTES),
    JobKind.company_read_terms: (terms(), TERMS_ANSWER, TERMS_BYTES),
    JobKind.jd_blind: (blind_job(), FRESH, b""),
    JobKind.job_read_jd: (JD_JOB, JD_DETAILS, documents.text_pdf(JD.split("\n"))),
    JobKind.document_parse_cv: (CV_JOB, {"contacts": CONTACTS, **history()}, b""),
    JobKind.cv_format_studio: (cv_to_format(), PARSED, a_docx(SOURCE)),
}


def closed_early(said: str) -> str:
    """The answer closed before its last key, a key nobody asked for after it."""
    *most, last = json.loads(said).items()
    return json.dumps(dict(most)) + ", " + json.dumps(dict([last, ("note", "")]))[1:]


CLEAR: dict[str, Callable[[str], str]] = {
    "a bracket too many": lambda said: said + "}",
    "more keys after the end": closed_early,
    "words and a fence, a line break as it is": lambda said: (
        "For {company}, as asked:\n```json\n" + said[:-1] + ', "note": "\n"}}\n```\nAnything else?'
    ),
}
NO_ANSWER: dict[str, Callable[[str], str]] = {
    "cut off in the middle": lambda said: said[: len(said) // 2],
    "its last bracket missing": lambda said: said[:-1],
    "cut off after a bracket too many": lambda said: closed_early(said)[:-1],
}


class Says:
    """An AI that answers with these words, however often it is asked."""

    def __init__(self, words: str) -> None:
        self.words = words

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        return Completion(text=self.words, model="test-model", input_tokens=900, output_tokens=60)


def done(kind: JobKind, words: str) -> dict[str, Any]:
    """What the job sends back when the AI answers this, but for the file made
    (new each time) and the answer itself, kept as the AI wrote it."""
    asked, _, data = JOBS[kind]
    deps = Deps(
        download=lambda _u, _m: data,
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=10**7,
        ai=Says(words),
    )
    [follow_up] = HANDLERS[kind].run(asked, deps)
    out: dict[str, Any] = follow_up.payload.model_dump(mode="json", exclude={"docxBase64", "aiAnswers"})
    (out.get("cv") or {}).pop("note", None)  # a CV keeps a key of the AI's own, wherever that stood
    return out


@pytest.mark.parametrize("kind", JOBS, ids=lambda kind: kind.value)
def test_a_clear_answer_is_read_and_an_unfinished_one_is_none(kind: JobKind) -> None:
    said = json.dumps(JOBS[kind][1], ensure_ascii=False)
    read, none = done(kind, said), done(kind, "I cannot help with that.")
    assert read != none
    for shape, written in CLEAR.items():
        assert done(kind, written(said)) == read, shape
    for shape, written in NO_ANSWER.items():
        assert done(kind, written(said)) == none, shape


# Where a string (a name has its colon), a bracket or a bare word ends.
ENDS = re.compile(r'"(?:[^"\\]|\\.)*"(\s*:)?|[\]}]|[^\s"\[\]{}:,]+')


@pytest.mark.parametrize("kind", JOBS, ids=lambda kind: kind.value)
def test_a_part_of_the_answer_never_passes_for_all_of_it(kind: JobKind) -> None:
    """One bracket too many after any value closes an inner part early, and the
    rest of it stands where no job looks: half a CV came out, with no error."""
    said = json.dumps(JOBS[kind][1], ensure_ascii=False)
    all_or_none = (done(kind, said), done(kind, "I cannot help with that."))
    for value in ENDS.finditer(said):
        if not value[1]:
            at = value.end()
            assert done(kind, f"{said[:at]}}}{said[at:]}") in all_or_none, f"after {said[:at][-40:]}"
    assert done(kind, said[1:]) in all_or_none, "without its first bracket"
