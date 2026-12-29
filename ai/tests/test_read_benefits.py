"""company.read_benefits: a client's benefits read into the agency's template,
with a fake AI provider (never a paid API) and made-up benefits only."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field, replace
from typing import Any, cast

import pytest

from hiringplug_ai.allowance import FEATURE_OF_KIND
from hiringplug_ai.contracts import CompanyBenefitsReadJob, CompanyReadBenefitsJob, JobKind
from hiringplug_ai.download import DownloadError, FileMissingError, FileTooLargeError
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, read_benefits
from hiringplug_ai.jobs.benefits_text import NO_TEXT, TOO_LONG
from hiringplug_ai.providers import CUT_OFF, Completion, CutOffError, OpenAICompatible, ProviderError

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
LONG = (PASTED + "\n\n") * 95  # read in two parts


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
    replies: list[str | ProviderError] = field(default_factory=list)  # one a call, when given

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        reply = self.replies[len(self.calls) - 1] if self.replies else self.reply
        if isinstance(reply, ProviderError):
            raise reply
        return Completion(text=reply, model="fake-model", input_tokens=900, output_tokens=200)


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
    assert got.error == NO_TEXT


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


def test_a_long_paste_is_read_in_parts_and_none_of_it_is_left_out() -> None:
    # 60,000 characters, as much as the API takes: its end was never read (1.254.1).
    line = "Allowance {}: RM {} a month for the staff of that office, with a receipt\n"
    long = "".join(line.format(i, 1000 + i) for i in range(780))[:59_980] + "\nLAST: RM 9"
    every = "; ".join(f"RM {1000 + i}" for i in range(780))
    ai = FakeProvider(json.dumps({"benefits": [{"key": "medical", "value": every}]}))
    got = read(ai, data=long.encode())
    texts = [user.split("TEXT:\n", 1)[1] for _, user in ai.calls]
    assert len(texts) == 5
    assert "\n".join(texts) == long, "each line once, in order"
    assert "this is part 2 of 5" in ai.calls[1][1]
    assert (got.inputTokens, got.outputTokens) == (4500, 1000)
    assert TOO_LONG not in (got.checkThese or [])


def test_what_each_part_says_is_joined_and_grades_keep_their_spelling() -> None:
    first = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {"key": "medical", "value": "Outpatient: RM 1,100 a year"},
            {
                "key": "annual_leave",
                "byGrade": [
                    {"grade": "Executive", "value": "15 days"},
                    {"grade": "Manager", "value": "19 days"},
                ],
            },
        ],
    }
    second = {
        "benefits": [{"key": "medical", "value": "Ward: RM 160 a day"}],
        "notPlaced": ["Probation: 4 months"],
    }
    ai = FakeProvider("", replies=[json.dumps(first), json.dumps(second)])
    got = read(ai, data=LONG.encode())
    assert "known so far: Executive, Manager" in ai.calls[1][1]
    medical = next(b for b in got.benefits if b.key == "medical")
    assert medical.value == "Outpatient: RM 1,100 a year\nWard: RM 160 a day", "a line a fact"
    assert got.grades == ["Executive", "Manager"]
    assert got.notPlaced == ["Probation: 4 months"]


def test_a_part_the_ai_does_not_answer_is_said_and_the_rest_kept() -> None:
    answer = json.dumps({"benefits": [{"key": "medical", "value": "Outpatient"}]})
    ai = FakeProvider("", replies=[answer, ProviderError("The AI took too long to answer.")])
    got = read(ai, data=LONG.encode())
    assert got.status.value == "done"
    assert [b.value for b in got.benefits] == ["Outpatient"]
    assert (got.checkThese or [""])[0].startswith(
        "Part 2 of 2 of the text was not read (The AI took too long to answer), from \u201c"
    )
    none = read(FakeProvider(ProviderError("The AI took too long to answer.")), data=LONG.encode())
    assert (none.status.value, none.error) == ("failed", "The AI took too long to answer.")


def test_the_job_stays_this_workers_before_every_call() -> None:
    kept: list[int] = []
    d = replace(deps(FakeProvider(json.dumps(ANSWER)), LONG.encode()), keep_alive=lambda: kept.append(1))
    read_benefits.run(job(), d)
    assert kept == [1, 1], "before the first too: a scan's text may have taken minutes to read"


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
    assert "personal accident" in user
    assert "ends up in an item," in user
    assert "Copy facts as the text gives them, shortly" not in system


def test_the_ai_is_told_where_the_facts_it_misplaced_go() -> None:
    # Judged on made-up lists (1.254.1): an item split over several entries, a range across grades,
    # hospitalisation days read as a cover, ESOS and EPF left unplaced, probation made a step.
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai)
    user = ai.calls[0][1]
    assert "Use each key at most once" in user
    assert "never a range across grades" in user
    assert "Days of hospitalisation leave are leave, never an insurance cover" in user
    assert "ESOS" in user
    assert "statutory or retirement contribution (EPF, CPF" in user
    assert "Not steps:" in user
    assert "a yearly health screening for staff, and probation" in user
    assert "Never repeat the value in the remarks" in user


def test_a_reading_with_every_fact_in_full_has_room_to_answer() -> None:
    # Full tiers and covers make a longer answer: a grade matrix answers 3,000 tokens or more, and at
    # 4,000 the JSON came back cut off (1.254.1).
    assert read_benefits.MAX_ANSWER_TOKENS >= 8000


@pytest.mark.parametrize("raised", [True, False])  # a company's own provider raises, the server's marks it
def test_an_answer_cut_off_is_no_reading_and_what_it_cost_counts(raised: bool) -> None:
    cut = Completion('{"benefits": [{"key": "medi', "m", 6000, 8000, cut_off=True)

    class CutOff:
        def complete(self, _system: str, _user: str, *, max_tokens: int) -> Completion:
            if raised:
                raise CutOffError(cut)
            return cut

    [out] = read_benefits.run(job(), replace(deps(None), ai=CutOff()))
    got = out.payload
    assert isinstance(got, CompanyBenefitsReadJob)
    assert (got.status.value, got.error) == ("failed", CUT_OFF)
    assert (got.inputTokens, got.outputTokens) == (6000, 8000), "the dearest answer there is, billed"


def test_a_dense_grade_matrix_has_minutes_to_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    waited: list[float] = []

    def complete(self: OpenAICompatible, _system: str, _user: str, *, max_tokens: int) -> Completion:
        waited.append(self.timeout_seconds)
        return Completion(json.dumps(ANSWER), "m", 1, 1)

    monkeypatch.setattr(OpenAICompatible, "complete", complete)
    own = OpenAICompatible("http://ai.test/v1", "k", "m", timeout_seconds=90)
    read_benefits.run(job(), replace(deps(None), ai=own, long_timeout_seconds=300))
    assert waited == [300], "8,000 tokens may take longer than the 90 seconds of a short answer"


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


def test_the_ai_is_told_what_real_lists_taught() -> None:
    # Read from published lists of every kind (1.254.1): what was misplaced, dropped or made up there.
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai)
    user = " ".join(ai.calls[0][1].split())  # however its lines are wrapped
    assert "Benefits that differ by plan, class, type of staff" in user
    assert "never move one to the next" in user
    assert "One phrase naming several things is split" in user
    assert "is still filled in, as named" in user
    assert "never in notPlaced or in an item of its own: a whole policy" in user
    assert '"cuti rehat" and "cuti tahunan"' in user
    assert "an office address does not" in user
    assert "never write the grades into one value" in user


def test_the_ai_is_given_the_benefits_the_text_names_to_look_for() -> None:
    # "bonuses, medical coverage and the provident fund", in the middle of a paragraph on something else,
    # were passed over.
    ai = FakeProvider(json.dumps(ANSWER))
    read(ai, data=b"We care: staff enjoy yearly bonuses, medical coverage and the provident fund scheme.")
    line = next(x for x in ai.calls[0][1].splitlines() if x.startswith("Words of these were seen"))
    assert line.endswith(": Medical insurance, Bonus, EPF")
    # A list to look for alone was still passed over now and then: it says first where each goes.
    assert 'Begin the JSON with "seen"' in line


def test_an_answer_that_is_no_json_is_asked_for_once_more() -> None:
    # One stray quote in one answer lost a quarter of a union agreement.
    good = json.dumps({"benefits": [{"key": "annual_leave", "value": "19 days"}]})
    ai = FakeProvider("", replies=['{"benefits": [{"key": "annual_leave", "value": "19 "days""}]}', good])
    got = read(ai, data=b"Annual leave: 19 days")
    assert [b.value for b in got.benefits or []] == ["19 days"]
    assert len(ai.calls) == 2
    assert not got.checkThese
    ai = FakeProvider("", replies=["no", "still no", good])
    assert read(ai, data=b"Annual leave: 19 days").error == read_benefits.NOT_JSON
    assert len(ai.calls) == 2, "never more than once more"


RATES = "Mileage by class, sen a km | A | B | C | D\n" + "\n".join(
    f"Band {n} | {70 - n} | {60 - n} | {50 - n} | {40 - n}" for n in range(1, 6)
)
SPARSE = {"benefits": [{"key": "medical", "value": "Mileage by class"}]}
FULL = {"benefits": [{"key": "medical", "value": RATES.replace("\n", "; ")}]}


def test_an_answer_that_leaves_most_figures_out_is_asked_for_once_more() -> None:
    # A scanned table of rates: every other answer gave its first lines alone.
    ai = FakeProvider("", replies=[json.dumps(SPARSE), json.dumps(FULL)])
    got = read(ai, data=RATES.encode())
    assert len(ai.calls) == 2
    assert ai.calls[1][1].startswith(ai.calls[0][1]), "the same question"
    assert "69, 59, 49, 39" in ai.calls[1][1].split("TEXT:")[1].split("Left out were:")[1]
    assert "Band 5 | 65 | 55 | 45 | 35" in (got.benefits[0].value or "")
    assert got.checkThese == []
    assert (got.inputTokens, got.outputTokens) == (1800, 400), "both are counted"


@pytest.mark.parametrize("second", ["no JSON", json.dumps({"benefits": []}), ProviderError("Out of credit.")])
def test_the_second_answer_only_counts_when_it_says_more(second: str | ProviderError) -> None:
    got = read(FakeProvider("", replies=[json.dumps(SPARSE), second]), data=RATES.encode())
    assert (got.status, got.benefits[0].value) == ("done", "Mileage by class")
    assert len(got.checkThese or []) == 1, "and what is missing is listed"


def test_a_line_break_inside_a_value_is_read() -> None:
    got = read(
        FakeProvider('{"benefits": [{"key": "annual_leave", "value": "19 days;\ncarry forward 4 days"}]}'),
        data=b"Annual leave: 19 days, carry forward 4 days",
    )
    assert (got.benefits or [])[0].value == "19 days\nCarry forward 4 days"


def test_a_benefit_the_ai_saw_and_left_out_is_filled_in_as_the_text_names_it() -> None:
    # One of twenty perks in a list ("Paid Time Off") was seen, given its item, and then left out.
    answer = {
        "seen": {"Annual leave": "annual_leave", "Bonus": "fixed_bonus", "Parking": None, "Meals": 7},
        "benefits": [{"key": "medical", "value": "Medical insurance"}],
    }
    text = "Perks\n- Paid Time Off\n- Medical insurance\nWe pay yearly bonuses. No parking, no free meals."
    got = read(FakeProvider(json.dumps(answer)), data=text.encode())
    assert {b.key: b.value for b in got.benefits or []} == {
        "medical": "Medical insurance",
        "annual_leave": "Paid Time Off",
        "fixed_bonus": "Bonuses",
    }
    checked = got.checkThese or []
    assert "Annual leave was missed at first, so only its name was filled in (Paid Time Off)" in checked[0]
    assert "Bonus was missed at first" in checked[1]
    assert "yearly bonuses" in checked[1]
    assert not any("Annual leave is in the text" in line for line in checked)


def test_a_very_long_file_is_read_where_it_speaks_of_benefits_and_that_is_said() -> None:
    history = "Our founders met at the harbour and opened a small shop, which their children run now.\n"
    text = history * 900 + "Annual leave: 17 days a year.\nDental claims: RM 240 a year.\n" + history * 100
    ai = FakeProvider(json.dumps(ANSWER))
    got = read(ai, data=text.encode())
    assert len(ai.calls) <= 5
    assert any("Dental claims: RM 240" in user for _, user in ai.calls), "the start alone was read before"
    assert (got.checkThese or [""])[0] == TOO_LONG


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
