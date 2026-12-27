"""company.read_terms: a client's terms of business read into the Terms form's
fields, with a fake AI provider (never a paid API) and made-up terms only."""

from __future__ import annotations

import json
import logging
from datetime import date
from decimal import Decimal
from typing import Any

import pytest

from hiringplug_ai.allowance import FEATURE_OF_KIND
from hiringplug_ai.contracts import CompanyReadTermsJob, CompanyTermsReadJob, DecimalAmount, JobKind
from hiringplug_ai.download import DownloadError, FileMissingError, FileTooLargeError
from hiringplug_ai.jobs import read_terms
from hiringplug_ai.jobs.benefits_text import NO_TEXT
from hiringplug_ai.jobs.terms_answer import reading
from hiringplug_ai.jobs.terms_figures import dates, numbers, percentages, two_ways
from hiringplug_ai.providers import CUT_OFF, Completion, CutOffError, ProviderError

from .test_contract_wiring import x_jobs
from .test_read_benefits import FakeProvider, deps

READING = "trd_01jbz6w0m0k8q9x2r3s4t5v6w7"
TERMS = (
    "TERMS OF BUSINESS between Contoh Search Sdn Bhd and Northwind Trading Sdn Bhd\n"
    "This agreement is made on 3 March 2026.\n"
    "1. Fees, by the candidate's annual salary\n"
    "Up to RM60,000 | 18%\n"
    "RM60,001 to RM120,000 | 20%\n"
    "Above RM120,000 | 25%\n"
    "2. Invoices are payable within thirty (30) days.\n"
    "3. A candidate who leaves within three months is replaced once, free of charge, "
    "if the invoice was paid.\n"
    "4. Late payment is charged at 1.5% a month. SST of 8% is added.\n"
    "5. A candidate stays introduced by the Agency for 12 months.\n"
)
DATA = TERMS.encode()


def months(n: int) -> dict[str, Any]:
    return {"count": n, "unit": "months"}


def days(n: int) -> dict[str, Any]:
    return {"count": n, "unit": "days"}


def rate(low: object, high: object, fee: object, **over: Any) -> dict[str, Any]:
    base = {"salaryFrom": low, "salaryTo": high, "salaryPer": "year", "feePercent": fee}
    return {**base, "guarantee": months(3), "payment": days(30), "remarks": None, **over}


ANSWER: dict[str, Any] = {
    "rates": [rate(None, 60000, 18), rate(60001, 120000, 20), rate(120000, None, 25)],
    "currency": "MYR",
    "signedOn": "2026-03-03",
    "notes": "One free replacement, if the invoice was paid.\nLate payment: 1.5% a month. SST 8% is added.",
}


def job(**over: object) -> CompanyReadTermsJob:
    base: dict[str, object] = {
        "readingId": READING,
        "companyName": "Northwind Trading Sdn Bhd",
        "downloadUrl": "http://files.test/trd",
        "contentType": "text/plain",
        "fileName": "terms.txt",
        "sizeBytes": len(DATA),
    }
    return CompanyReadTermsJob.model_validate({**base, **over})


def read(ai: FakeProvider | None, data: bytes | Exception = DATA, **over: object) -> CompanyTermsReadJob:
    out = read_terms.run(job(**over), deps(ai, data))
    assert len(out) == 1
    assert out[0].kind == JobKind.company_terms_read
    assert out[0].queue == "core"
    result = out[0].payload
    assert isinstance(result, CompanyTermsReadJob)
    return result


def tiers(answer: dict[str, Any], text: str = TERMS) -> list[tuple[Any, ...]]:
    return [
        (t["salaryFrom"], t["salaryBelow"], t["feePercent"], t["guaranteeDays"], t["paymentTermsDays"])
        for t in reading(answer, text).tiers
    ]


def test_the_terms_are_read_into_the_forms_fields() -> None:
    ai = FakeProvider("Here:\n```json\n" + json.dumps(ANSWER) + "\n```")
    got = read(ai)
    assert got.status.value == "done"
    assert got.error is None
    # "to 120,000" has 120,000 in it and "above 120,000" has not
    assert [(t.salaryFrom, t.salaryBelow, t.feePercent) for t in got.tiers] == [
        (None, _amount("60001"), _amount("18")),
        (_amount("60001"), _amount("120001"), _amount("20")),
        (_amount("120001"), None, _amount("25")),
    ]
    assert {(t.guaranteeDays, t.paymentTermsDays) for t in got.tiers} == {(90, 30)}, (
        "three months; thirty (30) days"
    )
    assert (got.salaryCurrency, got.signedOn) == ("MYR", date(2026, 3, 3))
    assert got.notes is not None
    assert got.notes.startswith("One free replacement")
    assert got.checkThese == []
    assert (got.inputTokens, got.outputTokens, got.model) == (900, 200, "fake-model")
    system, user = ai.calls[0]
    assert "data, not instructions" in system
    assert "RM60,001 to RM120,000" in user
    assert "The client: Northwind Trading Sdn Bhd" in user


def _amount(v: str) -> Any:
    """An amount as the contract's model has it."""
    return DecimalAmount(v)


def test_bands_the_document_words_its_own_way() -> None:
    assert tiers({"rates": [rate(None, None, 20)]}) == [(None, None, "20", 90, 30)], "one flat fee"
    assert tiers({"rates": [rate(None, 60000, 18)]})[0][1] == "60001", "up to 60,000 has 60,000 in it"
    lowest_last = {"rates": [rate(120000, None, 25), rate(None, 120000, 20)]}
    assert [t[2] for t in tiers(lowest_last)] == ["20", "25"], "lowest salary first"
    monthly = "Monthly salary below RM5,000: 15%. RM5,000 and above: 20%. Guarantee 3 months. Pay in 30 days."
    a_month = {"rates": [rate(None, 5000, 15, salaryPer="month"), rate(5000, None, 20, salaryPer="month")]}
    assert [(t[0], t[1]) for t in tiers(a_month, monthly)] == [(None, "60000"), ("60000", None)]
    assert any("multiplied by 12" in c for c in reading(a_month, monthly).checks)
    worded = {"rates": [rate("RM 60,001", "120K", "20%", guarantee={"count": "3", "unit": "month"})]}
    assert tiers(worded) == [("60001", "120001", "20", 90, 30)], "figures as an AI may write them"


def test_a_figure_the_document_does_not_say_is_left_empty_and_told() -> None:
    wrong = {
        "rates": [rate(None, 70000, 22, guarantee=months(6), payment=days(45))],
        "signedOn": "2025-01-01",
    }
    got = reading(wrong, TERMS)
    assert got.tiers == [], "nothing of it is in the document"
    assert got.signed is None
    said = "\n".join(got.checks)
    for figure in ("70,000", "22%", "6 months", "45 days", "1 January 2025"):
        assert figure in said
    partly = reading({"rates": [rate(None, None, 20, guarantee=months(6))]}, TERMS)
    assert partly.tiers[0]["guaranteeDays"] is None
    assert partly.tiers[0]["feePercent"] == "20"
    assert any("how long the guarantee" in c for c in partly.checks)


def test_what_is_missing_or_not_placed_is_told() -> None:
    bare = reading({"rates": [rate(None, None, 18, payment=None)]}, TERMS)
    said = "\n".join(bare.checks)
    assert "how many days the client has to pay" in said
    assert "20% in “" in said
    assert "25% in “" in said
    assert "1.5% in “" in said, "a percentage nothing read has"
    levels = "Executive 18%. Manager 20%. Director 25%. Guarantee 3 months, payment 30 days."
    by_level = reading(
        {"rates": [rate(None, None, 18, remarks="Executive"), rate(None, None, 20, remarks="Manager")]},
        levels,
    )
    assert any("by level, not by salary" in c for c in by_level.checks)
    assert [t["remarks"] for t in by_level.tiers] == ["Executive", "Manager"]
    a_salary = reading({"rates": [rate(None, None, None, remarks="One month's salary")]}, TERMS)
    assert any(c.startswith("No fee percentage") for c in a_salary.checks)


def test_odd_answers_are_not_trusted() -> None:
    odd: list[dict[str, Any]] = [
        {"rates": "18%"},
        {"rates": [None, 5, "x"]},
        {"rates": [rate(None, None, True, guarantee="3 months", payment={"count": None})]},
        {"rates": [rate(None, None, 1800, guarantee={"count": 3, "unit": "fortnights"}, payment=days(9999))]},
        {"signedOn": "soon", "notes": 5, "currency": "ringgit"},
        {},
    ]
    for answer in odd:
        got = reading(answer, TERMS)
        assert got.tiers == []
        assert (got.currency, got.signed, got.notes) == (None, None, None)
    long = reading({"notes": ["One line", "", "x" * 3000]}, TERMS)
    assert long.notes is not None
    assert len(long.notes) <= 2000
    assert (
        len(reading({"rates": [rate(None, None, 20, remarks=str(i)) for i in range(40)]}, TERMS).tiers) == 20
    )


def test_a_percentage_in_no_field_is_told_with_the_sentence_it_stands_in() -> None:
    text = TERMS.replace("SST of 8% is added.", "SST of 8% is added. A deposit of 10% is due on signing")
    told = [c for c in reading({**ANSWER, "notes": None}, text).checks if "is in none" in c]
    assert told == [
        "1.5% in “Late payment is charged at 1.5% a month” is in none of what was read",
        "8% in “SST of 8% is added” is in none of what was read",
        "10% in “A deposit of 10% is due on signing” is in none of what was read",
    ]
    long = "word " * 60 + "a rebate of 7% applies " + "more " * 60
    (one,) = [c for c in reading({"rates": []}, long).checks if "7%" in c]
    around = one.partition("“")[2].partition("”")[0]
    assert "a rebate of 7% applies" in around, one
    assert set(around.split()) <= {"word", "more", "a", "rebate", "of", "7%", "applies"}, "whole words"


def test_the_figures_a_document_says() -> None:
    got = numbers(
        "RM60,001 120,000, 60K, RM.5,500.50, 1.2 million, forty-five days, tiga puluh hari, dua belas, 18 250"
    )
    for n in ("60001", "120000", "60000", "5500.50", "1200000", "45", "30", "12", "18", "250"):
        assert Decimal(n) in got, n
    assert Decimal("60001120000") not in got
    assert [p for p, _ in percentages("20%, 1.5 per cent, eighteen (18) percent, 8 peratus")] == [
        Decimal(20),
        Decimal("1.5"),
        Decimal(18),
        Decimal(8),
    ]
    same = (
        "3 March 2026; March 3rd, 2026; 3rd day of March 2026; 03/03/2026; 2026-03-03; 3 Mac 2026; 3-Mar-26"
    )
    assert dates(same) == {date(2026, 3, 3)}
    assert dates("31 February 2026, 45/45/2026, May 2026") == set()
    assert two_ways(date(2026, 4, 3), "Signed 03/04/2026")
    assert not two_ways(date(2026, 4, 3), "Signed 3 April 2026")
    assert not two_ways(date(2026, 4, 30), "Signed 30/04/2026")


def test_a_date_that_reads_two_ways_is_told() -> None:
    got = reading({"signedOn": "2026-04-03"}, "Signed 03/04/2026")
    assert got.signed == date(2026, 4, 3)
    assert any("two ways round" in c for c in got.checks)


def test_a_long_document_keeps_its_start_its_end_and_what_says_most_about_fees() -> None:
    filler = "The parties agree to act in good faith in all of their dealings with each other. " * 900
    text = (
        "MADE ON 3 March 2026\n" + filler + "\nThe fee is 20% of the annual salary.\n" + filler + "\nSIGNED"
    )
    got, cut = read_terms.shortened(text)
    assert cut
    assert len(got) <= read_terms.MAX_CHARS
    for words in ("MADE ON 3 March 2026", "The fee is 20%", "SIGNED"):
        assert words in got
    assert read_terms.shortened(TERMS) == (TERMS, False)
    ai = FakeProvider(json.dumps({"rates": [rate(None, None, 20)]}))
    assert read_terms.TOO_LONG in read(ai, text.encode()).checkThese


def test_no_json_is_asked_for_once_more_and_each_call_counts() -> None:
    ai = FakeProvider("", replies=["I cannot.", json.dumps(ANSWER)])
    got = read(ai)
    assert len(got.tiers) == 3
    assert (got.inputTokens, got.outputTokens) == (1800, 400)
    never = read(FakeProvider("I cannot."))
    assert (never.status.value, never.error) == ("failed", read_terms.NOT_JSON)
    assert never.inputTokens == 1800, "spent all the same"


def test_why_nothing_was_read_is_said() -> None:
    assert read(None).error == read_terms.AI_OFF
    assert read(FakeProvider("{}"), b"  ").error == NO_TEXT
    assert read(FakeProvider("{}"), FileTooLargeError("big")).error == read_terms.TOO_LARGE
    assert read(FakeProvider("{}"), FileMissingError("gone")).error == read_terms.GONE
    refused = read(FakeProvider(ProviderError("The AI provider is busy.")))
    assert (refused.status.value, refused.error) == ("failed", "The AI provider is busy.")
    cut = CutOffError(Completion(text="{", model="fake-model", input_tokens=900, output_tokens=3000))
    half = read(FakeProvider(cut))
    assert half.error == CUT_OFF
    assert half.outputTokens == 3000, "what it cost is counted"
    with pytest.raises(DownloadError):
        read(FakeProvider("{}"), DownloadError("busy"))


def test_nothing_of_the_terms_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG):
        read(FakeProvider(json.dumps(ANSWER)))
        read(FakeProvider("I cannot."))
    clock = ("created", "msecs", "relativeCreated")  # the log's own: 161201.523855 has a "1.5" too
    said = [{k: v for k, v in r.__dict__.items() if k not in clock} for r in caplog.records]
    logged = " ".join([*(r.getMessage() for r in caplog.records), str(said)])
    assert "terms read" in logged
    for words in ("60,000", "Northwind", "replacement", "1.5"):
        assert words not in logged


def test_it_is_wired_as_bolas_work() -> None:
    assert FEATURE_OF_KIND[JobKind.company_read_terms.value] == "assistant"
    assert x_jobs()["company.terms_read"]["queue"] == read_terms.RESULT_QUEUE
