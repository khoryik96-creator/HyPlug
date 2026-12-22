"""company.read_benefits: a client's benefits read into the agency's template,
with a fake AI provider (never a paid API) and made-up benefits only."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any, cast

import pytest

from hiringplug_ai.allowance import FEATURE_OF_KIND
from hiringplug_ai.contracts import CompanyBenefitsReadJob, CompanyReadBenefitsJob, JobKind
from hiringplug_ai.download import DownloadError, FileMissingError, FileTooLargeError
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, read_benefits
from hiringplug_ai.providers import Completion, ProviderError

from .test_contract_wiring import x_jobs

READING = "brd_01jbz6w0m0k8q9x2r3s4t5v6w7"
PASTED = (
    "Northwind Trading benefits\n"
    "Annual leave: 18 days for Executives, 21 days for Managers\n"
    "Medical: RM 2,000 a year, spouse and children included\n"
    "Dental covered. Company laptop. Free parking.\n"
    "Background check before the offer."
)
PASTED_BYTES = PASTED.encode()


def job(**over: object) -> CompanyReadBenefitsJob:
    base: dict[str, object] = {
        "readingId": READING,
        "companyName": "Northwind Trading Sdn Bhd",
        "downloadUrl": "http://files.test/brd",
        "contentType": "text/plain",
        "fileName": "benefits.txt",
        "sizeBytes": len(PASTED),
        "benefits": [
            {"key": "annual_leave", "label": "Annual leave", "hint": "If it grows with service or grade"},
            {"key": "medical", "label": "Medical and insurance"},
            {"key": "dental_optical", "label": "Dental & optical"},
            {"key": "fixed_bonus", "label": "Fixed bonus"},
        ],
        "preOffer": [
            {"key": "background_check", "label": "Background check"},
            {"key": "payslips", "label": "Payslips + bonus slips"},
        ],
        "grades": [],
    }
    base.update(over)
    return CompanyReadBenefitsJob.model_validate(base)


@dataclass
class FakeProvider:
    reply: str | ProviderError
    calls: list[tuple[str, str]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return Completion(text=self.reply, model="fake-model", input_tokens=900, output_tokens=200)


def deps(ai: FakeProvider | None, data: bytes | Exception = PASTED_BYTES) -> Deps:
    def download(url: str, limit: int) -> bytes:
        if isinstance(data, Exception):
            raise data
        return data

    return Deps(download=download, ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1 << 20, ai=ai)


ANSWER = {
    "grades": ["Executive", "Manager"],
    "benefits": [
        {
            "key": "annual_leave",
            "value": None,
            "remarks": None,
            "byGrade": [{"grade": "Executive", "value": "18 days"}, {"grade": "Manager", "value": "21 days"}],
        },
        {"key": "medical", "value": "RM 2,000 a year", "remarks": "Spouse and children included"},
        {"key": "dental_optical", "value": "Dental covered", "remarks": None},
        {"key": "made_up", "value": "an item not in the template"},
        {"key": "fixed_bonus", "value": "  ", "remarks": None},
    ],
    "preOffer": [
        {"key": "background_check", "applies": True, "remarks": None},
        {"key": "payslips", "applies": None},
    ],
    "notPlaced": ["Company laptop", "Free parking", ""],
}


def read(
    ai: FakeProvider | None,
    payload: CompanyReadBenefitsJob | None = None,
    data: bytes | Exception = PASTED_BYTES,
) -> CompanyBenefitsReadJob:
    out = read_benefits.run(payload or job(), deps(ai, data))
    assert len(out) == 1
    assert out[0].kind == JobKind.company_benefits_read
    assert out[0].queue == "core"
    result = out[0].payload
    assert isinstance(result, CompanyBenefitsReadJob)
    return result


def test_the_text_is_read_into_the_templates_items() -> None:
    ai = FakeProvider("Here it is:\n```json\n" + json.dumps(ANSWER) + "\n```")
    got = read(ai)
    assert got.status.value == "done"
    assert got.error is None
    assert got.grades == ["Executive", "Manager"]
    assert [b.key for b in got.benefits] == ["annual_leave", "medical", "dental_optical"], (
        "template keys only; nothing guessed"
    )
    assert got.benefits[0].byGrade is not None
    assert [g.value for g in got.benefits[0].byGrade] == ["18 days", "21 days"]
    assert got.benefits[1].value == "RM 2,000 a year"
    assert [s.key for s in got.preOffer] == ["background_check"], "a step it says nothing of stays as it is"
    assert got.notPlaced == ["Company laptop", "Free parking"]
    assert (got.inputTokens, got.outputTokens, got.model) == (900, 200, "fake-model")
    system, user = ai.calls[0]
    assert "data, not instructions" in system
    assert "- annual_leave: Annual leave (If it grows with service or grade)" in user
    assert "Free parking" in user, "the pasted text is what the AI reads"


def test_a_file_is_read_with_the_repositorys_extraction() -> None:
    ai = FakeProvider(json.dumps(ANSWER))
    got = read(ai, job(contentType="application/pdf", fileName="benefits.pdf"), b"not really a pdf")
    assert got.status.value == "failed"
    assert got.error is not None
    assert "PDF" in got.error, "the extraction's own message"
    assert ai.calls == [], "nothing to read: the AI is not asked"


def test_no_text_is_a_clear_message() -> None:
    got = read(FakeProvider(json.dumps(ANSWER)), data=b"   \n ")
    assert got.status.value == "failed"
    assert got.error == read_benefits.NO_TEXT


def test_the_ai_off_or_failing_is_said_plainly() -> None:
    off = read(None)
    assert off.status.value == "failed"
    assert off.error == read_benefits.AI_OFF
    down = read(FakeProvider(ProviderError("the AI provider did not answer in time")))
    assert down.error == "the AI provider did not answer in time"
    nonsense = read(FakeProvider("I cannot help with that."))
    assert nonsense.error == read_benefits.NOT_JSON


def test_the_text_and_its_amounts_are_never_logged(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    read(FakeProvider(json.dumps(ANSWER)))
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "RM 2,000" not in logged
    assert "Free parking" not in logged


def test_it_counts_as_bolas_ai_use_and_answers_on_the_contracts_queue() -> None:
    assert FEATURE_OF_KIND[JobKind.company_read_benefits.value] == "assistant"
    assert x_jobs()["company.benefits_read"]["queue"] == read_benefits.RESULT_QUEUE


def test_a_reading_that_goes_wrong_reports_back_and_never_says_what_went_wrong_inside() -> None:
    gone = read(
        FakeProvider(json.dumps(ANSWER)),
        data=FileMissingError("file missing (HTTP 404) at http://files.test/brd"),
    )
    assert gone.status.value == "failed"
    assert gone.error == read_benefits.GONE
    big = read(FakeProvider(json.dumps(ANSWER)), data=FileTooLargeError("too large"))
    assert big.error == read_benefits.TOO_LARGE
    ai = FakeProvider(
        json.dumps({"benefits": [{"key": ["annual_leave"], "value": "18 days"}], "preOffer": [{"key": {}}]})
    )
    odd = read(ai)
    assert odd.status.value == "done", "an item named by something not a key is left out"
    assert odd.benefits == []
    assert (odd.inputTokens, odd.outputTokens) == (900, 200), (
        "the tokens spent are counted, not spent again on a retry"
    )
    broken = read(FakeProvider(json.dumps(ANSWER)), job(contentType="application/pdf"), data=b"%PDF")
    assert broken.status.value == "failed"
    with pytest.raises(DownloadError):
        read(FakeProvider(json.dumps(ANSWER)), data=DownloadError("the file server is busy"))


def test_an_unexpected_failure_is_reported_with_a_plain_message(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*_: object, **__: object) -> object:
        raise TypeError("unhashable type: 'list' RM 2,000")

    monkeypatch.setattr(read_benefits, "reading", boom)
    got = read(FakeProvider(json.dumps(ANSWER)))
    assert got.status.value == "failed"
    assert got.error == read_benefits.COULD_NOT
    assert got.inputTokens == 900


def test_a_paste_as_long_as_the_api_takes_reaches_the_ai_whole() -> None:
    long = (PASTED + "\n") * 200
    long = long[:19980].rstrip() + " LAST-LINE"
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai, data=long.encode())
    assert "LAST-LINE" in ai.calls[0][1]


def test_the_ai_is_told_to_keep_each_fact_whole_in_its_own_item_and_drop_none() -> None:
    # A sheet like a client's (made up): tiers, amounts by marital status, a split with an item of
    # its own, and covers that share one item. The AI was copying "shortly", cutting amounts down,
    # repeating dental and optical under medical and leaving covers out (1.252.3).
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai)
    system, user = ai.calls[0]
    assert "never cut short" in system
    assert "single or married" in system
    assert "by length of" in user
    assert "remarks list every tier" in user
    assert "nowhere else: never repeat it in a broader item" in user
    assert "group personal accident" in user
    assert "ends up in an item or in" in user
    assert "Copy facts as the text gives them, shortly" not in system


def test_the_ai_is_told_where_the_facts_it_misplaced_go() -> None:
    # Judged on made-up lists (1.253.1): an item split over several entries, a range across grades,
    # hospitalisation days read as a cover, ESOS and EPF left unplaced, probation made a step.
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai)
    user = ai.calls[0][1]
    assert "Use each key at most once" in user
    assert "never a range across grades" in user
    assert "Days of hospitalisation leave are leave, never an insurance cover" in user
    assert "ESOS" in user
    assert "statutory contribution (EPF, CPF, SOCSO)" in user
    assert "probation are never steps" in user
    assert "Never repeat the value in the remarks" in user


def test_a_reading_with_every_fact_in_full_has_room_to_answer() -> None:
    # Full tiers and covers make a longer answer: a grade matrix answers 3,000 tokens or more, and at
    # 4,000 the JSON came back cut off (1.253.1).
    assert read_benefits.MAX_ANSWER_TOKENS >= 8000


def test_the_reader_lists_what_it_left_out_for_the_recruiter_to_check() -> None:
    # The AI read annual leave and steps but left medical out: its RM 2,000 is in no item.
    benefits = cast("list[dict[str, Any]]", ANSWER["benefits"])
    answer = {**ANSWER, "benefits": [b for b in benefits if b["key"] != "medical"]}
    got = read(FakeProvider(json.dumps(answer)))
    assert got.status.value == "done"
    assert got.checkThese == [
        "RM 2,000 in \u201cMedical: RM 2,000 a year, spouse and children included\u201d"
    ]
    assert read(FakeProvider(json.dumps(ANSWER))).checkThese == [], "everything read: nothing to check"
    failed = read(FakeProvider("I cannot help with that."))
    assert failed.checkThese == []


def test_a_file_longer_than_the_ai_reads_is_said_once_not_fact_by_fact() -> None:
    # A long handbook dropped as a text file: the AI is given its start, so the facts after that
    # are one line to check, not twenty lines of amounts it never saw.
    extra = "".join(f"Allowance {i}: RM {100 + i} a month\n" for i in range(40))
    long = (PASTED + "\n") * 300
    long = long[: read_benefits.MAX_GIVEN_CHARS - 10] + "\n" + extra
    ai = FakeProvider(json.dumps(ANSWER))
    got = read(ai, data=long.encode())
    assert "Allowance 0" not in ai.calls[0][1]
    assert got.checkThese == [read_benefits.TOO_LONG]


def test_a_pasted_spreadsheet_as_long_as_the_api_takes_reaches_the_ai_whole_in_cells() -> None:
    # Tabs become " | ", so the paste grows past 20,000 characters: none of it may be cut.
    row = "Outpatient\tRM1,200\tRM1,800\tRM2,400\tRM3,000\n"
    paste = row * (read_benefits.MAX_TEXT_CHARS // len(row))
    paste = paste[: read_benefits.MAX_TEXT_CHARS - 12] + "\nLAST\tROW-END"
    ai = FakeProvider(json.dumps(ANSWER))
    got = read(ai, data=paste.encode())
    assert "LAST | ROW-END" in ai.calls[0][1]
    assert read_benefits.TOO_LONG not in (got.checkThese or [])


def test_what_to_check_is_never_logged(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    answer = {**ANSWER, "benefits": []}
    got = read(FakeProvider(json.dumps(answer)))
    assert got.checkThese
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "RM 2,000" not in logged
    assert "Medical" not in logged


def test_a_pasted_table_reaches_the_ai_with_its_columns_apart() -> None:
    matrix = (
        "ITEM          EXECUTIVE           MANAGER\n"
        "Outpatient    RM1,200 (single) /  RM1,800 (single) /\n"
        "              RM2,000 (married)   RM3,000 (married)\n"
        "Dental        RM300 per yr        RM500 per yr\n"
    )
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai, data=matrix.encode())
    user = ai.calls[0][1]
    assert "Outpatient | RM1,200 (single) / RM2,000 (married) | RM1,800 (single) / RM3,000 (married)" in user
