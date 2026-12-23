"""The archive's résumés are read like every CV: the same reader, the same
AI rules (never the salary), with the person's id and run key sent back."""

from __future__ import annotations

from hiringplug_ai.allowance import FEATURE_OF_KIND
from hiringplug_ai.contracts import (
    ExtractionStatus,
    JobadderCvExtractedJob,
    JobadderCvExtractJob,
    JobadderCvReadDoneJob,
    JobadderCvReadJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, Deps, jobadder_cv

from .documents import CV_LINES, text_pdf
from .test_cv_ai import THIN_CV, FakeAI

PERSON = "jap_01jbz6w0m0k8q9x2r3s4t5v6w7"
CV = "Nur Aisyah binti Rahman\nnur.aisyah@example.com\n+60 12-345 6789\nSKILLS\nExcel, SAP\n"


def deps(data: bytes = b"", ai: FakeAI | None = None) -> Deps:
    return Deps(
        download=lambda u, n: data,
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=10_000_000,
        ai=ai,
        cv_budget=lambda person, run, tokens: True,  # its budget covers it (test_cv_budget.py)
    )


def test_the_archive_jobs_are_handled_and_count_as_cv_reading() -> None:
    assert HANDLERS[JobKind.jobadder_cv_extract].payload_model is JobadderCvExtractJob
    assert HANDLERS[JobKind.jobadder_cv_read].payload_model is JobadderCvReadJob
    assert FEATURE_OF_KIND[JobKind.jobadder_cv_read.value] == "cv_reading"
    assert JobKind.jobadder_cv_extract.value not in FEATURE_OF_KIND, "reading a file is free"


def test_a_resume_file_is_read_into_text_for_go() -> None:
    payload = JobadderCvExtractJob(
        personId=PERSON,
        runKey="RUN-7",
        downloadUrl="http://api.test/internal/files/x?sig=1",
        contentType="application/pdf",
        fileName="Resume.pdf",
        sizeBytes=100,
    )
    [out] = jobadder_cv.run_extract(payload, deps(text_pdf(CV_LINES)))
    assert (out.queue, out.kind) == ("core", JobKind.jobadder_cv_extracted)
    got = JobadderCvExtractedJob.model_validate(out.payload.model_dump(mode="json"))
    assert got.personId.root == PERSON
    assert got.runKey == "RUN-7", "the run it was read for, so Go drops an earlier run's text"
    assert got.status == ExtractionStatus.extracted
    assert got.text is not None
    assert CV_LINES[0] in got.text


def test_a_resume_is_read_by_the_rules_without_the_ai_unless_allowed() -> None:
    ai = FakeAI({"industry": {"value": "Professional Services", "quote": "Contoh Sdn Bhd"}})
    payload = JobadderCvReadJob.model_validate({"personId": PERSON, "text": CV, "runKey": "RUN-9"})
    [out] = jobadder_cv.run_read(payload, deps(ai=ai))
    assert ai.calls == [], "Go did not allow the AI"
    assert (out.queue, out.kind) == ("core", JobKind.jobadder_cv_read_done)
    got = JobadderCvReadDoneJob.model_validate(out.payload.model_dump(mode="json"))
    assert got.personId.root == PERSON
    assert got.runKey == "RUN-9", "Go counts the reading's AI use once by it"
    assert got.errorMessage is None
    assert got.profile is not None
    assert got.profile.fullName is not None
    assert got.profile.fullName.value == "Nur Aisyah binti Rahman"
    assert got.aiTokens == 0


def test_the_ai_reads_only_the_salary_free_copy() -> None:
    ai = FakeAI({"industry": {"value": "Professional Services", "quote": "Contoh Sdn Bhd"}})
    payload = JobadderCvReadJob.model_validate(
        {
            "personId": PERSON,
            "text": THIN_CV + "Expected salary: RM 9,100\n",
            "useAi": True,
            "aiText": THIN_CV + "Expected [salary removed]\n",
        }
    )
    [out] = jobadder_cv.run_read(payload, deps(ai=ai))
    got = JobadderCvReadDoneJob.model_validate(out.payload.model_dump(mode="json"))
    assert ai.calls, "the AI was allowed"
    assert all("9,100" not in prompt for _, prompt in ai.calls), "salary never goes to the AI"
    assert got.aiTokens is not None
    assert got.aiTokens > 0
    assert got.aiAnswers, "kept for the same text's next reading"
