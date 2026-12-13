"""The name, email and phone: asked in the AI's one question about the work
history, compared with the rules' readings, and a disagreement kept beside
the rules' reading for Review details to show ("Read two ways: check").
Every name here is invented."""

from __future__ import annotations

from hiringplug_ai.contracts import DocumentCvParsedJob, DocumentParseCvJob, TwoWayField
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, cv_contacts, cv_history, parse_cv
from hiringplug_ai.parsing import parse_cv as rules

from .test_cv_ai import FakeAI

DOC = "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"
CV = (
    "SITI AISYAH\nsiti@example.com | +60 12-345 6789\n\n"
    "EXPERIENCE\nSenior Accountant | Contoh Sdn Bhd\nJan 2020 - Present\n\n"
    "Personal: siti.aisyah@example.com\n"
)
JOB = {
    "company": "Contoh Sdn Bhd",
    "title": "Senior Accountant",
    "dates": "Jan 2020 - Present",
    "start": "2020-01",
    "end": None,
    "current": True,
}


def read(contacts: dict[str, object]) -> tuple[DocumentCvParsedJob, FakeAI]:
    ai = FakeAI({"jobs": [JOB], "industry": None, "contacts": contacts})
    deps = Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    payload = {"documentId": DOC, "text": CV, "aiText": CV, "useAi": True}
    [out] = parse_cv.run(DocumentParseCvJob.model_validate(payload), deps)
    return DocumentCvParsedJob.model_validate(out.payload.model_dump(mode="json")), ai


def test_the_ai_is_asked_for_the_contacts_in_the_one_question_it_is_asked() -> None:
    assert cv_contacts.FIELDS == ("fullName", "email", "phone")
    got, ai = read({"fullName": "Siti Aisyah", "email": "SITI@example.com", "phone": "012-345 6789"})
    assert len(ai.calls) == 1, "the rules found the core details: no second (fill) call, contacts or not"
    system, prompt = ai.calls[0]
    assert system == cv_history.SYSTEM
    for asked in ('"contacts"', '"fullName"', '"email"', '"phone"'):
        assert asked in prompt
    assert got.profile is not None
    assert got.profile.readTwoWays is None, "the same name, email and phone, written another way: one reading"
    assert got.profile.fullName is not None, "the rules' reading stands"
    assert got.profile.fullName.quote == "SITI AISYAH", "the rules' reading stands"


def test_a_disagreement_keeps_the_rules_reading_and_the_ais_beside_it() -> None:
    got, _ = read({"fullName": "Siti Aisyah", "email": "siti.aisyah@example.com", "phone": "+60 12-345 6789"})
    assert got.profile is not None
    assert got.profile.email is not None
    assert got.profile.email.value == "siti@example.com", "the rules' reading stays"
    assert got.profile.readTwoWays is not None
    [two] = got.profile.readTwoWays
    assert two.field == TwoWayField.email
    assert two.other.value == "siti.aisyah@example.com"
    assert two.other.quote == "siti.aisyah@example.com", "quoted from the CV, for Go to check again"
    assert got.profile.parser.endswith("+ai-history")
    assert "+ai-contacts" in got.profile.parser


def test_a_value_the_cv_does_not_have_is_never_offered() -> None:
    got, _ = read(
        {"fullName": "Siti Aisyah binti Ahmad", "email": "made.up@example.com", "phone": "+60 19-999 0000"}
    )
    assert got.profile is not None
    assert got.profile.readTwoWays is None, "not copied from the CV: no second reading"


def test_what_the_rules_missed_is_filled_from_the_ai() -> None:
    thin = "Profile\nI keep the books at Contoh Sdn Bhd.\nCall me on 012-345 6789\n"
    profile = rules(thin)
    assert profile.fullName is None
    got = cv_contacts.reconcile(profile, {"contacts": {"fullName": "Profile"}}, thin)
    assert got.fullName is not None
    assert got.fullName.value == "Profile", "empty: filled (Go checks it as a name)"
    assert got.readTwoWays is None, "filled, not read two ways"


def test_phones_and_names_are_compared_as_they_are_written() -> None:
    assert cv_contacts.same("phone", "+60 12-345 6789", "012 345 6789")
    assert not cv_contacts.same("phone", "+60 12-345 6789", "+60 12-345 6780")
    assert cv_contacts.same("fullName", "Koh, Siew Yee", "SIEW YEE KOH")
    assert not cv_contacts.same("fullName", "Siew Yee", "Siew Yee Koh")
    assert cv_contacts.same("email", "Siti@Example.com ", "siti@example.com")
