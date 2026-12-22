"""A job description's details read by the AI: the title told from a
letterhead, the hiring company, the place, the kind of job and how many are
wanted; pay never reaches the AI. Every name here is invented."""

from __future__ import annotations

import time

import pytest

from hiringplug_ai.contracts import JobJdReadJob, JobReadJdJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, jd_ai, read_jd
from hiringplug_ai.providers import ProviderError

from .documents import text_pdf
from .test_cv_ai import FakeAI

JD = (
    "MAJU FOODS BERHAD\nDriving Growth Across Asia\n\n"
    "We are hiring 2 Senior Production Planners for our Shah Alam plant.\n"
    "Senior Production Planner\nPermanent, on-site\n"
    "Pay: RM 7,000 - 8,500 a month\nBudget up to 9k for the right person\n"
)
ANSWER = {
    "title": "Senior Production Planner",
    "companyName": "Maju Foods Berhad",
    "location": "Shah Alam",
    "country": "my",
    "workType": "full_time",
    "workArrangement": "onsite",
    "openings": 2,
}


def test_the_ai_reads_the_details_and_never_sees_pay() -> None:
    ai = FakeAI(ANSWER)
    got = jd_ai.read(JD, ai)
    assert got.details is not None
    d = got.details
    assert (d.title, d.companyName, d.location) == (
        "Senior Production Planner",
        "Maju Foods Berhad",
        "Shah Alam",
    )
    assert d.country is not None
    assert d.country.root == "MY"
    assert d.workType is not None
    assert d.workType.value == "full_time"
    assert d.openings == 2
    assert got.tokens == 460
    _, prompt = ai.calls[0]
    assert "7,000" not in prompt
    assert "9k" not in prompt, "a pay line without a currency is taken out too"
    assert "Senior Production Planner" in prompt


@pytest.mark.parametrize(
    ("line", "kept"),
    [
        ("CHF 9,000 to 10,000 a month", False),
        ("We offer 9,000 swiss francs", False),
        ("Up to AED 25k", False),
        ("NT$ 80,000 each month", False),
        ("3,000,000 won a month", False),
        ("PHP 45,000 monthly", False),
        ("NGN 500,000 a month", False),
        ("MOP 30,000 a month", False),
        ("RON 9,500 net", False),
        ("ILS 20,000", False),
        ("TRY 60,000 a month", False),
        ("BHD 750 a month", False),
        ("RUB 200,000", False),
        ("Rs 45,000", False),
        ("Rp 15.000.000", False),
        ("zł 12,000", False),
        ("PHP 45000 a month", False),
        ("SAR 18000 a month", False),
        ("OMR 850 a month", False),
        ("CNY 2024 a month", False),
        ("3 million won", False),
        ("9,000 QAR", False),
        ("9,000 CAD", False),
        ("45,000 THB", False),
        ("Up to 9,000 AED a month", False),
        ("9,000 francs a month", False),
        ("S$6,000 to S$8,000 a month", False),
        ("Up to S$7k", False),
        ("NT$ 80,000", False),
        ("PHP 8 and Laravel", True),
        ("Office in SEK 13, Petaling Jaya", True),
        ("CPR and AED 2 day course", True),
        ("AED 2023 certified first aider", True),
        ("INR 2-3 monitoring", True),
        ("RS232 and RS485 protocols", True),
        ("Try 360 feedback", True),
        ("Contoh Sdn Bhd 300 staff", True),
        ("Manage 1,200 residential real estate units", True),
        ("AutoCAD 2024 and CAD 2023", True),
        ("In 2019 won an industry award", True),
        ("Able to lift 20 pounds", True),
    ],
)
def test_pay_in_any_currency_never_reaches_the_ai(line: str, kept: bool) -> None:
    assert (line in jd_ai.without_pay("Auditor\n" + line)) == kept
    assert (line in jd_ai.requirements_without_pay("Auditor\n" + line)) == kept


@pytest.mark.parametrize("line", ["Salary: " + "$" * 200 + " negotiable", "Package " + "| $ " * 200 + "x"])
def test_a_row_of_signs_is_read_at_once(line: str) -> None:
    started = time.monotonic()
    assert line in jd_ai.without_pay("Auditor\n" + line)
    assert line in jd_ai.requirements_without_pay("Auditor\n" + line)
    assert time.monotonic() - started < 1


def test_an_address_in_a_seksyen_and_the_lines_under_it_stay() -> None:
    text = (
        "Internal Auditor\nNorthwind Trading Sdn Bhd\nLocation: Sek 7, Shah Alam\n"
        "40000 Shah Alam, Selangor\n2 openings\nFull time"
    )
    assert jd_ai.without_pay(text) == text
    assert jd_ai.requirements_without_pay(text) == text


def test_what_the_description_does_not_say_is_left_out() -> None:
    got = jd_ai.read(
        JD, FakeAI({**ANSWER, "companyName": "Imaginary Sdn Bhd", "workType": "freelance", "openings": True})
    )
    assert got.details is not None
    assert got.details.companyName is None, "not in the description"
    assert got.details.workType is None, "not a known kind of job"
    assert got.details.openings is None
    assert jd_ai.read(JD, FakeAI(ProviderError("busy"))) == jd_ai.Read(None, 0)


def test_the_job_sends_the_ais_details_with_the_text() -> None:
    ai = FakeAI(ANSWER)
    deps = Deps(
        download=lambda _u, _n: text_pdf(JD.split("\n")),
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=10**7,
        ai=ai,
    )
    payload = {
        "jdFileId": "jdf_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "downloadUrl": "http://x",
        "contentType": "application/pdf",
        "fileName": "jd.pdf",
        "sizeBytes": 1,
    }
    [off] = read_jd.run(JobReadJdJob.model_validate(payload), deps)
    assert isinstance(off.payload, JobJdReadJob)
    assert off.payload.aiDetails is None
    assert ai.calls == [], "only when Go says the AI is on"
    [on] = read_jd.run(JobReadJdJob.model_validate({**payload, "useAi": True}), deps)
    assert isinstance(on.payload, JobJdReadJob)
    assert on.payload.aiDetails is not None
    assert on.payload.aiDetails.title == "Senior Production Planner"
    assert on.payload.aiTokens == 460


def test_multiline_salary_table_is_removed_from_the_provider_prompt() -> None:
    ai = FakeAI(ANSWER)
    jd_ai.read(
        "Compensation and Benefits Manager\nMonthly salary (MYR)\nMinimum | Maximum\n"
        "\n8,000 \u2013 10,000 per month\nLocation: Shah Alam",
        ai,
    )
    prompt = ai.calls[0][1]
    assert "8,000" not in prompt
    assert "10,000" not in prompt
    assert "Location: Shah Alam" in prompt
    assert "Compensation and Benefits Manager" in prompt
