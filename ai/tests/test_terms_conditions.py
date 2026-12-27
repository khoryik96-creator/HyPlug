"""Two fees for the same salaries (jobs/terms_conditions.py): told apart by a
condition, they are one rate; by a job level, two."""

from hiringplug_ai.jobs.terms_answer import reading

from .test_read_terms import days, months, rate

SAME = " Guarantee 3 months. Payment 30 days."


def test_fees_that_differ_by_a_condition_are_one_rate() -> None:
    # The form takes one fee a salary: each band was there twice, and could not be saved.
    text = "Up to RM100,000 | 18% exclusive | 20% not\nAbove RM100,000 | 22% exclusive | 25% not"
    got = reading(
        {
            "rates": [
                rate(None, 100000, 18, remarks="Exclusive"),
                rate(None, 100000, 20, remarks="Non-exclusive"),
                rate(100000, None, 25),
                rate(100000, None, 22, remarks="Exclusive assignment"),
            ]
        },
        text + SAME,
    )
    assert [(t["salaryFrom"], t["feePercent"], t["remarks"]) for t in got.tiers] == [
        (None, "20", "Non-exclusive\n18%: Exclusive"),
        ("100001", "25", "22%: Exclusive assignment"),
    ]
    told = "\n".join(got.checks)
    assert "Rate 1: the document has another fee for the same salaries (18%)" in told
    assert "Rate 2: the document has another fee for the same salaries (22%)" in told
    assert "none of what was read" not in told
    assert "one rate a salary" not in told
    hires = [rate(None, None, f, remarks=f"{n} hires a year") for f, n in ((20, "1 to 3"), (18, "4 to 9"))]
    got = reading({"rates": hires}, "1 to 3 hires a year: 20%. 4 to 9 hires a year: 18%." + SAME)
    assert [(t["feePercent"], t["remarks"]) for t in got.tiers] == [
        ("20", "1 to 3 hires a year\n18%: 4 to 9 hires a year")
    ]


def test_the_other_fees_guarantee_and_payment_are_kept() -> None:
    # Only its fee and remarks went in the rate's: a guarantee of twelve months was nowhere, and not told.
    text = (
        "20% not exclusive: guarantee 3 months, 30 days to pay. 25% exclusive: guarantee 12 months, 14 days."
    )
    longer = {"guarantee": months(12), "payment": days(14)}
    fees = [
        rate(None, None, 20, remarks="Not exclusive"),
        rate(None, None, 25, remarks="Exclusive", **longer),
    ]
    got = reading({"rates": fees}, text)
    assert [
        (t["feePercent"], t["guaranteeDays"], t["paymentTermsDays"], t["remarks"]) for t in got.tiers
    ] == [("20", 90, 30, "Not exclusive\n25%: Exclusive; guarantee 12 months, payment 14 days")]
    assert not any("which the document does not say" in c for c in got.checks)
    made_up = [rate(None, None, 20), rate(None, None, 25, remarks="Exclusive", guarantee=months(11))]
    got = reading({"rates": made_up}, text)
    assert got.tiers[0]["remarks"] == "25%: Exclusive"
    assert any(c.startswith("The guarantee of rate 1 (25%): Bola read 11 months, which") for c in got.checks)
    long = [rate(None, None, 20), rate(None, None, 25, remarks="Exclusive: " + "terms " * 200, **longer)]
    said = str(reading({"rates": long}, text).tiers[0]["remarks"])
    assert said.endswith("; guarantee 12 months, payment 14 days"), "cut off in the words before it"


def test_an_entry_said_twice_or_empty_is_no_rate_of_its_own() -> None:
    empty = {"salaryFrom": None, "salaryTo": None, "salaryPer": "year", "feePercent": None}
    got = reading({"rates": [empty, rate(None, None, 20), rate(None, None, 20)]}, "The fee is 20%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    assert got.checks == []


def test_long_remarks_leave_room_for_the_other_fee() -> None:
    terms = "Paid when the candidate starts, on the first year's salary. " * 9
    fees = [
        rate(None, None, f, remarks=f"{n}: {terms}") for f, n in ((20, "Non-exclusive"), (18, "Exclusive"))
    ]
    got = reading({"rates": fees}, "20%, or 18% exclusive." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    said = str(got.tiers[0]["remarks"])
    assert len(said) <= 500
    assert said.startswith("Non-exclusive: Paid")
    assert "\n18%: Exclusive: Paid" in said


def test_what_is_said_of_any_fee_is_no_condition() -> None:
    # "Exclusive of SST" and "paid in two parts" made one rate of two levels.
    for said in ("fee exclusive of SST, paid in two parts", "one replacement, if the invoice was paid"):
        levels = [rate(None, None, f, remarks=f"{n}: {said}") for f, n in ((18, "Executive"), (25, "Head"))]
        got = reading({"rates": levels}, "Executive 18%, Head 25%." + SAME)
        assert [t["feePercent"] for t in got.tiers] == ["18", "25"]
    early = [rate(None, None, f, remarks=f"If paid within {n} days") for f, n in ((20, 30), (18, 7))]
    got = reading({"rates": early}, "20% paid within 30 days, 18% within 7 days." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    searches = [rate(None, None, 13, remarks="Retained"), rate(None, None, 15, remarks="Contingent")]
    got = reading({"rates": searches}, "Retained 13%, contingent 15%." + SAME)
    assert [(t["feePercent"], t["remarks"]) for t in got.tiers] == [("15", "Contingent\n13%: Retained")]


def test_levels_and_fees_the_document_does_not_say_stay_apart() -> None:
    levels = [
        rate(None, None, 18, remarks="Executive hires"),
        rate(None, None, 25, remarks="Director placements"),
    ]
    got = reading({"rates": levels}, "Executive 18%, Director 25%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["18", "25"], "each for salaries only the recruiter knows"
    unsaid = [rate(None, None, 20), rate(None, None, 17, remarks="Exclusive")]
    got = reading({"rates": unsaid}, "The fee is 20%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20", None]
    assert any("Bola read 17%, which the document does not say" in c for c in got.checks)
