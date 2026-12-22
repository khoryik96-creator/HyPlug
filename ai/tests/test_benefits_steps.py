"""Whether a client asks for a step before an offer (benefits_steps.py): their No is kept, and never made
up. Made-up texts only."""

from __future__ import annotations

from typing import Any

import pytest

from hiringplug_ai.jobs.benefits_steps import denied

from .benefits_form import read


def step(text: str, *said: tuple[str, bool]) -> dict[str, Any]:
    return read(text, preOffer=[{"key": k, "applies": a} for k, a in said])


def test_a_step_is_denied_only_when_the_text_says_so() -> None:
    assert denied("Reference check", "We do not ask for a reference check.")
    assert denied("Payslips + bonus slips", "Payslips are not needed")
    assert not denied("Reference check", "No bonus in the first year.\nReference check by HR")


@pytest.mark.parametrize(
    ("key", "text"),
    [
        ("health_screening", "Pre-employment medical check-up: not required"),
        ("reference_check", "Reference check: N/A"),
        ("reference_check", "Reference check | \u2717"),
        ("reference_check", "Reference check | x\nDaily briefing | \u2713"),
        ("education", "Copies of degrees are not needed"),
        ("identity", "Tiada salinan MyKad diperlukan"),
    ],
)
def test_the_clients_no_is_kept(key: str, text: str) -> None:
    got = step(text, (key, False))
    assert got["preOffer"] == [{"key": key, "applies": False, "remarks": None}]
    assert got["checkThese"] == []


def test_a_step_one_part_of_the_text_asks_for_is_asked_for() -> None:
    # A long text is read in parts: the first, with nothing on references, answered false.
    got = step(
        "Annual leave\n\nReference checks are done with 2 referees before an offer",
        ("reference_check", False),
        ("reference_check", True),
    )
    assert got["preOffer"] == [{"key": "reference_check", "applies": True, "remarks": None}]


def test_a_no_the_text_does_not_clearly_say_is_said() -> None:
    got = step("Reference checks: see HR for who does them", ("reference_check", False))
    assert got["preOffer"] == []
    assert got["checkThese"] == [
        "Reference check was read as not done, but the text does not clearly say so: check it"
    ]
    assert step("We sell shoes", ("reference_check", False))["checkThese"] == [], "not in the text at all"
