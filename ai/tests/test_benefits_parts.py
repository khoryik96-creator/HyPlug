"""The facts of an item taken apart and put back (benefits_parts.py): none
lost, none said twice. Made-up texts only."""

from __future__ import annotations

from hiringplug_ai.jobs.benefits_parts import cut_at, joined, label, parts, without_placeholders


def test_a_fact_is_not_taken_apart_inside_its_brackets() -> None:
    text = "GHS: RM 90,000 (surgery; ward; ICU) a year; Optical: RM 200"
    assert parts(text) == ["GHS: RM 90,000 (surgery; ward; ICU) a year", "Optical: RM 200"]


def test_the_same_figure_under_two_plans_is_kept_under_both() -> None:
    # Ward and dialysis limits are often the same in two plans: the second plan lost its own.
    plans = ["Plan 1: ward RM 250; dialysis RM 20,000", "Plan 2: ward RM 180; dialysis RM 20,000"]
    assert joined(plans) == "; ".join(plans)


def test_a_name_alone_goes_when_the_whole_fact_is_there() -> None:
    assert joined(["Health insurance: no premium to pay", "Health insurance"]) == (
        "Health insurance: no premium to pay"
    )
    assert joined(["RM 300 a year", "RM 300 a year"]) == "RM 300 a year"


def test_what_only_says_the_text_does_not_say_is_left_out() -> None:
    assert without_placeholders("Dental: RM 300 a year; Optical: not stated") == "Dental: RM 300 a year"
    assert without_placeholders("Panel clinics (limit not specified)") == "Panel clinics"
    assert without_placeholders("Amount not mentioned in the text") is None
    assert without_placeholders("Not claimable abroad") == "Not claimable abroad"


def test_a_long_text_is_cut_between_facts_and_the_rest_says_what_it_is_of() -> None:
    text = "Plan A: " + "; ".join(f"cover {i} up to RM {i}00" for i in range(1, 9))
    kept, rest = cut_at(text, 90)
    assert len(kept) <= 90
    assert kept.endswith("RM 300")
    assert rest.startswith("Plan A (continued): cover 4 up to RM 400")
    plans = f"Plan A: {'a' * 60}; ward 1; Plan B: {'b' * 20}; ward 2; ward 3"
    kept, rest = cut_at(plans, 115)
    assert (kept[-6:], rest[:7]) == ("ward 1", "Plan B:"), "a plan is not split when most still fits"
    assert cut_at("word " * 30, 50)[0].endswith("word\u2026"), "one long fact: cut at a word"


def test_a_benefit_the_client_does_not_give_keeps_its_no() -> None:
    # Filled in as "Company car; Shift allowance", a client's No became an offer.
    said = "Company car (not provided); Shift allowance: N/A (office staff); Free parking"
    assert without_placeholders(said) == said
    assert without_placeholders("Company car, not applicable; Gym (n/a)") == (
        "Company car, not applicable; Gym (n/a)"
    )
    assert without_placeholders("Dental (not stated); Gym, amount not specified") == "Dental; Gym"


def test_a_name_may_have_words_in_brackets() -> None:
    assert label("Flexible Spending Account (annual): RM 800") == "Flexible Spending Account (annual)"
    assert label("Executive (E1-E3): 14 days") == "Executive (E1-E3)"
    assert label("RM 300 (single): see (a) below") is not None
    assert label("Medical cover (family") is None


def test_the_same_condition_of_two_covers_is_kept_under_both() -> None:
    said = (
        "Medical: panel clinics; eligible on the first day of work; Disability: 90 days' wait; "
        "eligible on the first day of work, and ending on the last"
    )
    assert joined([said]) == said
    assert joined(["Health insurance; Health insurance, panel clinics only"]) == (
        "Health insurance, panel clinics only"
    )
