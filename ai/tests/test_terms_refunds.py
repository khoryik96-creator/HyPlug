"""How long the guarantee is by a refund scale (jobs/terms_refunds.py), in the
ways documents write one, and when what was read stands."""

import pytest

from hiringplug_ai.jobs.terms_answer import reading

from .test_read_terms import days, rate

REFUNDS = {
    "table": "Rebate\nWeeks worked | Rebate\nLess than 4 | 80%\n4 to 8 | 40%\n8 to 12 | 15%\nOver 12 | 0%",
    "week by week": "Credit note\nWeek 4 | 87.5%\nWeek 8 | 50%\nWeek 12 | 12.5%\nWeek 13 or more | 0%",
    "sentence": "The Agency refunds 80% within 4 weeks, 40% within 8 weeks and 15% within 12 weeks.",
    "days and weeks": "If they leave: up to 28 days: 80%; 5-8 weeks: 40%; 9 to 12 weeks: 15%",
    "Malay": "Bayaran balik\nMinggu 1-4: 80%\nMinggu 5-8: 40%\nMinggu 9-12: 15 peratus",
}


@pytest.mark.parametrize("said", REFUNDS.values(), ids=REFUNDS)
@pytest.mark.parametrize("read", [4, 8, None])
def test_the_guarantee_lasts_as_long_as_the_refund_scale(said: str, read: int | None) -> None:
    # The AI took a step in the middle for the whole guarantee, and nobody was told.
    raw = rate(None, None, 20, guarantee={"count": read, "unit": "weeks"} if read else None)
    got = reading({"rates": [raw]}, f"The fee is 20%, due in 30 days.\n{said}\n")
    assert [t["guaranteeDays"] for t in got.tiers] == [84]
    assert "refund scale, which ends at 12 weeks: check it" in "\n".join(got.checks)


@pytest.mark.parametrize(
    "said",
    [
        "Guarantee 60 days. Discount: 5% if paid within 7 days, 3% within 14 days",
        "Guarantee\nUp to RM60,000 | 25% | 60 days\nUp to RM90,000 | 20% | 90 days",
        "Guarantee 60 days. Refund: 80% within 30 days, 40% within 60 days, 10% after 60 days",
        "Guarantee 60 days. Refund: 80% within 30 days, 40% within 60 days",
        "Guarantee 60 days. 50% of the fee is refunded within 90 days",
    ],
)
def test_a_guarantee_the_document_says_stands(said: str) -> None:
    raw = rate(None, None, 20, guarantee=days(60))
    got = reading({"rates": [raw]}, f"The fee is 20%, due in 30 days.\n{said}\n")
    assert [t["guaranteeDays"] for t in got.tiers] == [60]
    assert "refund scale" not in "\n".join(got.checks)
