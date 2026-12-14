"""The learning jobs (cv_reader.features, cv_reader.fit) and what the learned
scorer saves: the paid AI does not double-check the name, email or phone it
is sure of, while the work history is still read. Every name, address and
number is invented."""

from __future__ import annotations

import json

from hiringplug_ai.contracts import (
    CvReaderFeaturedJob,
    CvReaderFeaturesJob,
    CvReaderFitJob,
    CvReaderFittedJob,
    CvReaderModel,
    CvReaderRowsByField,
    CvReaderWeights,
    CvReaderWeightsByField,
    DocumentCvParsedJob,
    DocumentParseCvJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, cv_contacts, cv_history, learn_cv_reader, parse_cv
from hiringplug_ai.learned.features import FEATURES, NAMES
from hiringplug_ai.learned.model import Learned
from hiringplug_ai.parsing import parse_cv as rules

from .learned_cvs import cv, examples, model_of, person
from .test_cv_ai import FakeAI

DEPS = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1)
DOC = "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"


def test_training_jobs_send_numbers_only_and_fit_weights_that_read_better() -> None:
    batches = [examples(60, start) for start in (0, 60)]
    featured = []
    for n, batch in enumerate(batches):
        [out] = learn_cv_reader.run_features(
            CvReaderFeaturesJob(runId="Run0000001", batch=n, examples=batch), DEPS
        )
        assert out.queue == "core"
        assert out.kind == JobKind.cv_reader_featured
        assert isinstance(out.payload, CvReaderFeaturedJob)
        assert out.payload.features == FEATURES
        sent = json.dumps(out.payload.model_dump(mode="json"))
        for ex in batch[:10]:
            p = person(ex.group)
            for value in (p["name"], p["name"].upper(), p["email"], p["personal"], p["mobile"], "Maju"):
                assert value not in sent, "numbers only leave the worker"
        featured.append(out.payload)

    # Go puts every batch's rows into one fit (documents/learning.go).
    rows: dict[str, list[object]] = {}
    for payload in featured:
        for field, found in payload.rows.model_dump(exclude_none=True).items():
            rows.setdefault(field, []).extend(found)
    [out] = learn_cv_reader.run_fit(
        CvReaderFitJob(runId="Run0000001", features=FEATURES, rows=CvReaderRowsByField.model_validate(rows)),
        DEPS,
    )
    assert out.queue == "core"
    assert out.kind == JobKind.cv_reader_fitted
    fitted = out.payload
    assert isinstance(fitted, CvReaderFittedJob)
    phone = fitted.fields.phone
    assert phone is not None
    assert phone.use
    assert phone.learnedRight > phone.fixedRight
    assert all(isinstance(w, float) for w in phone.weights)

    # The next reading brings the weights and reads the seeded layout right.
    text, right = cv(777, "tel_both")
    reading = DocumentParseCvJob.model_validate(
        {"documentId": DOC, "text": text, "learned": model_of(dict(fitted.fields), version=2).model_dump()}
    )
    [read] = parse_cv.run(reading, DEPS)
    profile = DocumentCvParsedJob.model_validate(read.payload.model_dump(mode="json")).profile
    assert profile is not None
    assert profile.phone is not None
    assert profile.phone.value == right.phone
    assert profile.parser == "rules@17+learned@2"


def test_rows_for_other_clues_are_not_fitted() -> None:
    [out] = learn_cv_reader.run_fit(
        CvReaderFitJob(runId="Run0000002", features="features@0", rows=CvReaderRowsByField()), DEPS
    )
    assert isinstance(out.payload, CvReaderFittedJob)
    assert out.payload.fields.model_dump(exclude_none=True) == {}


CV = (
    "SITI AISYAH\nsiti.aisyah@example.com\nMobile: +60 12-345 6789\n\n"
    "EXPERIENCE\nSenior Accountant | Contoh Sdn Bhd\nJan 2020 - Present\n"
)
JOB = {
    "company": "Contoh Sdn Bhd",
    "title": "Senior Accountant",
    "dates": "Jan 2020 - Present",
    "start": "2020-01",
    "end": None,
    "current": True,
}


def sure_of(*fields: str, sure_from: float = 0.6) -> CvReaderModel:
    """Weights that make the reader's only value for each field likely right."""
    weights = {
        f: CvReaderWeights(weights=[0.0] * len(NAMES[f]), bias=3.0, sureFrom=sure_from) for f in fields
    }
    return CvReaderModel(version=6, features=FEATURES, fields=CvReaderWeightsByField(**weights))


def read_with(learned: CvReaderModel | None) -> tuple[DocumentCvParsedJob, FakeAI]:
    ai = FakeAI({"jobs": [JOB], "industry": None, "contacts": {"fullName": "Siti Aisyah"}})
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    payload: dict[str, object] = {"documentId": DOC, "text": CV, "aiText": CV, "useAi": True}
    if learned is not None:
        payload["learned"] = learned.model_dump()
    [out] = parse_cv.run(DocumentParseCvJob.model_validate(payload), deps)
    return DocumentCvParsedJob.model_validate(out.payload.model_dump(mode="json")), ai


def test_what_the_learned_scorer_is_sure_of_the_ai_does_not_double_check() -> None:
    plain, ai = read_with(None)
    [(_, asked)] = ai.calls[:1]
    assert '"email": "the candidate\'s own email' in asked
    assert plain.aiChecksSaved == 0

    got, ai = read_with(sure_of("email", "phone"))
    [(_, asked)] = ai.calls[:1]
    assert '"fullName"' in asked, "the name is still checked"
    assert '"email"' not in asked
    assert '"phone"' not in asked
    assert "copy the candidate's own name." in asked
    assert "Senior Accountant" in asked, "the work history is still read"
    assert '"jobs"' in asked
    assert got.aiChecksSaved == 2
    assert got.profile is not None
    assert got.profile.email is not None
    assert got.profile.phone is not None

    unsure, ai = read_with(sure_of("email", "phone", sure_from=2.0))
    assert unsure.aiChecksSaved == 0, "weights never sure enough: everything double-checked"
    [(_, asked)] = ai.calls[:1]
    assert '"email": "the candidate\'s own email' in asked


def test_asked_for_every_contact_the_question_is_word_for_word_as_before() -> None:
    assert cv_contacts.asking_only(cv_history.TASK, frozenset()) == cv_history.TASK
    none = cv_contacts.asking_only(cv_history.TASK, frozenset(cv_contacts.FIELDS))
    assert '"contacts"' not in none
    assert "industry.\n" in none.split("\n\n")[0] + "\n"
    assert "never a referee's" not in none, "no email or phone asked: no rule about them"
    assert cv_history.prompt(CV, []) == cv_history.prompt(CV, [], frozenset())


def test_a_learned_scorer_is_sure_of_a_field_only_from_its_threshold() -> None:
    learned = Learned.of(sure_of("email", "phone", sure_from=0.9))
    assert learned is not None
    text, _ = cv(5, "mobile_only")
    profile = rules(text, learned=learned)
    assert profile.confidence is not None
    assert learned.sure(profile.confidence, cv_contacts.FIELDS) == frozenset({"email", "phone"})
    assert learned.sure(None, cv_contacts.FIELDS) == frozenset()
    stricter = Learned.of(sure_of("email", "phone", sure_from=0.99))
    assert stricter is not None
    assert stricter.sure(profile.confidence, cv_contacts.FIELDS) == frozenset()
