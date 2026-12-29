"""company.read_benefits: what was read in full is put in short by one more call (1.298.0), which never
costs the reading. Made-up benefits only, with a fake AI provider."""

from __future__ import annotations

import json
import logging

import pytest

from hiringplug_ai.jobs import read_benefits
from hiringplug_ai.jobs.benefits_answer import REMARKS_MAX, VALUE_MAX
from hiringplug_ai.providers import CUT_OFF, Completion, CutOffError, ProviderError

from .test_benefits_short import CLINIC, GOOD, MEDICAL, NOTES, WARD, capital
from .test_read_benefits import FakeProvider, job, read

TEXT = (
    f"Annual leave: 18 days.\nMedical: {MEDICAL.replace('; ', '. ')}.\n{NOTES.replace('; ', '. ')}.\nParking"
)
FULL = json.dumps(
    {
        "benefits": [
            {"key": "annual_leave", "value": "18 days"},
            {"key": "medical", "value": MEDICAL, "remarks": NOTES},
        ],
        "notPlaced": ["Parking"],
    }
)
SHORT = json.dumps({"items": [{"id": "b2", **GOOD}]})


def test_what_was_read_in_full_is_put_in_short_and_checked_in_full() -> None:
    ai = FakeProvider("", replies=[FULL, f"```json\n{SHORT}\n```"])
    got = read(ai, data=TEXT.encode())
    assert [b.value for b in got.benefits] == [
        "18 days",
        "Hospital room and board: RM230 a day\nHospital yearly limit: RM70,000 a person\n"
        "Hospital cover for: employee, spouse, children below 21\nOutpatient: RM1,100 a year, panel clinics",
    ]
    assert got.benefits[1].remarks == "Dependants: after 4 months of service"
    # The 45 days to claim within were read, and only left out of the short lines: nothing to check.
    assert got.checkThese == []
    assert got.notPlaced == ["Parking"]
    assert (got.inputTokens, got.outputTokens) == (1800, 400), "both calls are counted"
    system, user = ai.calls[1]
    assert "never change one" in system
    assert "data, not instructions" in system
    assert "ITEM b2: Medical and insurance" in user
    assert "TEXT:" not in user, "the facts that were read, not the document again"


@pytest.mark.parametrize(
    ("second", "calls"),
    [
        (ProviderError("The AI took too long to answer."), 2),  # not waited for again
        (CutOffError(Completion("{", "m", 6000, 8000, cut_off=True)), 3),  # asked once more, as for no JSON
        ("I cannot help with that.", 3),
    ],
)
def test_without_a_short_answer_the_reading_stands_in_full(second: str | ProviderError, calls: int) -> None:
    ai = FakeProvider("", replies=[FULL, second, second])
    got = read(ai, data=TEXT.encode())
    assert (got.status.value, got.error, len(ai.calls)) == ("done", None, calls)
    assert got.benefits[1].value == f"{WARD}\n{CLINIC}"
    assert got.benefits[1].remarks == "\n".join(map(capital, NOTES.split("; ")))
    assert got.inputTokens == {2: 900, 3: 12900 if isinstance(second, CutOffError) else 2700}[calls]


def test_a_short_step_that_goes_wrong_costs_nothing_and_says_nothing_of_the_text(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def boom(*_: object) -> object:
        raise TypeError("unhashable: RM1,100")

    monkeypatch.setattr(read_benefits, "in_short", boom)
    caplog.set_level(logging.DEBUG)
    got = read(FakeProvider(FULL), data=TEXT.encode())
    assert got.status.value == "done"
    assert got.benefits[1].value == MEDICAL
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "benefits kept as read" in logged
    assert "RM1,100" not in logged


def test_the_form_s_limit_comes_after_so_a_long_handbook_keeps_its_end() -> None:
    # Seven of 91 published documents ran past the 8,000 characters remarks take, and lost their end.
    clause = (
        "A made-up condition of number {} that is as long as a clause of a handbook usually is written out"
    )
    clauses = [clause.format(n) for n in range(1, 100)]
    assert len("; ".join(clauses)) > REMARKS_MAX
    full = {"benefits": [{"key": "medical", "value": "Group cover", "remarks": "; ".join(clauses)}]}
    lines = [f"Condition {n}: applies [{n + 1}]" for n in range(1, 100)]
    items = {"items": [{"id": "b1", "value": ["Group cover [1]"], "remarks": lines}]}
    text = ("Group cover\n" + "\n".join(clauses)).encode()
    got = read(FakeProvider("", replies=[json.dumps(full), json.dumps(items)]), data=text)
    assert (got.benefits[0].remarks or "").endswith("\nCondition 99: applies")
    assert got.checkThese == []
    # Not put in short, it is cut between two facts as before, and that is said.
    cut = read(FakeProvider("", replies=[json.dumps(full), ProviderError(CUT_OFF)]), data=text)
    remarks = (cut.benefits[0].remarks or "").split("\n")
    assert remarks == clauses[: len(remarks)]
    assert "the remarks ran past the 8,000 characters the form takes" in (cut.checkThese or [""])[0]


def test_a_value_past_the_form_s_limit_goes_on_in_the_remarks_a_line_a_fact() -> None:
    covers = [f"Cover {i}: RM {i},000 a year for the employee and family" for i in range(1, 91)]
    full = {"benefits": [{"key": "medical", "value": "; ".join(covers), "remarks": "Panel only"}]}
    got = read(FakeProvider(json.dumps(full)), job(), "\n".join([*covers, "Panel only"]).encode())
    value, remarks = got.benefits[0].value or "", got.benefits[0].remarks or ""
    assert len(value) <= VALUE_MAX
    assert [*value.split("\n"), *remarks.split("\n")] == [*covers, "Panel only"]
