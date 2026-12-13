"""hp cv-recheck's reading: the current rules only, never the AI, sent back
with its batch for Go to compare. Every name here is invented."""

from __future__ import annotations

from hiringplug_ai.contracts import DocumentCvRecheckedJob, DocumentRecheckCvJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, Deps, recheck_cv
from hiringplug_ai.providers import Completion

CV = (
    "SITI AISYAH\nsiti@example.com | +60 12-345 6789\n\n"
    "EXPERIENCE\nSenior Accountant | Contoh Sdn Bhd\nJan 2020 - Present\n"
)


class NeverAsked:
    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        raise AssertionError("a re-check never asks the AI")


def test_a_recheck_reads_with_the_rules_alone() -> None:
    assert HANDLERS[JobKind.document_recheck_cv].run is recheck_cv.run
    deps = Deps(
        download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=NeverAsked()
    )
    job = DocumentRecheckCvJob.model_validate(
        {
            "documentId": "doc_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "text": CV,
            "batchId": "ABCDEFGH234567",
            "fileName": "cv.pdf",
        }
    )
    [out] = recheck_cv.run(job, deps)
    assert out.kind == JobKind.document_cv_rechecked
    assert out.queue == "core"
    got = DocumentCvRecheckedJob.model_validate(out.payload.model_dump(mode="json"))
    assert got.batchId == "ABCDEFGH234567", "sent back unchanged"
    assert got.profile is not None
    assert got.profile.parser.startswith("rules@"), "the rules' own reading: no AI"
    assert got.profile.email is not None
    assert got.profile.email.value == "siti@example.com"
