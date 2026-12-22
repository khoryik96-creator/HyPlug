"""Each fact of a client's benefits in the row of the form that is its own (benefits_kinds.py,
benefits_rows.py), wherever the AI wrote it. Made-up benefits only."""

from __future__ import annotations

import pytest

from hiringplug_ai.jobs import benefits_kinds as kinds

from .benefits_form import read, rows


@pytest.mark.parametrize(
    ("written", "expected"),
    [
        ({"work_mode": "Flexible working hours"}, {"working_hours": "Flexible working hours"}),
        (  # flexible about where: a work mode
            {"work_mode": "Flexible hybrid work, 2 days from home"},
            {"work_mode": "Flexible hybrid work, 2 days from home"},
        ),
        (
            {"working_hours": "Four-day week; Mobile phone: S$60 a month"},
            {"working_hours": "Four-day week", "special": "Mobile phone: S$60 a month"},
        ),
        (
            {"working_hours": "9 to 6; Mandarin allowance: RM300 a month; Shift allowance: RM 20 a night"},
            {
                "working_hours": "9 to 6; Shift allowance: RM 20 a night",
                "special": "Mandarin allowance: RM300 a month",
            },
        ),
        (  # money an insurance pays for days ill is a cover, the days are leave
            {
                "other_leave": "Sick leave: 14 days; Weekly sick benefit: RM125 to RM500; "
                "Hospital allowance: RM 50 a day, at most 30 days"
            },
            {
                "other_leave": "Sick leave: 14 days",
                "medical": "Weekly sick benefit: RM125 to RM500; Hospital allowance: RM 50 a day, at most "
                "30 days",
            },
        ),
        (
            {"other_leave": "Study leave: 5 days; Holiday incentive: RM2,000 (grade 41 up)"},
            {"other_leave": "Study leave: 5 days", "special": "Holiday incentive: RM2,000 (grade 41 up)"},
        ),
        (  # a life or accident cover is none of dental's, a treatment after an accident is
            {
                "medical": "Panel clinics: RM 80 a visit",
                "dental_optical": "Dental: RM 400 a year; emergency dental treatment after an accident: "
                "RM 500; Group Personal Accident for drivers: RM 90,000",
            },
            {
                "medical": "Panel clinics: RM 80 a visit; Group Personal Accident for drivers: RM 90,000",
                "dental_optical": "Dental: RM 400 a year; emergency dental treatment after an accident: "
                "RM 500",
            },
        ),
        (  # no cover of the employee
            {"medical": "Outpatient: RM 900 a year; Pet insurance: 1 cat or dog"},
            {"medical": "Outpatient: RM 900 a year", "special": "Pet insurance: 1 cat or dog"},
        ),
        (  # a holiday is annual leave where it is given so, and a condition of annual leave stays with it
            {"annual_leave": "Holiday entitlement: 25 days a year"},
            {"annual_leave": "Holiday entitlement: 25 days a year"},
        ),
        (
            {
                "annual_leave": {
                    "value": "14 days",
                    "remarks": "Public holidays falling within annual leave are not deducted; "
                    "Public holidays: 11 days",
                }
            },
            {
                "annual_leave": "14 days | Public holidays falling within annual leave are not deducted",
                "other_leave": "Public holidays: 11 days",
            },
        ),
        (  # an account to spend on several things, its name with a word in brackets
            {"dental_optical": "Flexible Spending Account (annual): RM 800 for dental, optical and gym"},
            {"special": "Flexible Spending Account (annual): RM 800 for dental, optical and gym"},
        ),
        (  # what a scale goes by is not what it is of
            {
                "medical": {
                    "value": "Company medical scheme",
                    "remarks": "Monthly contribution by basic pay/pension: up to RM3,000: RM15; RM3,001 to "
                    "RM6,000: RM40; above RM6,000: RM70",
                }
            },
            {
                "medical": "Company medical scheme | Monthly contribution by basic pay/pension: up to "
                "RM3,000: RM15; RM3,001 to RM6,000: RM40; above RM6,000: RM70"
            },
        ),
        (  # a statutory scale moves whole, its steps with it
            {"medical": "Group cover; EPF: up to RM5,000: 13%; above RM5,000: 12%; Clinic visits"},
            {
                "medical": "Group cover; Clinic visits",
                "special": "EPF: up to RM5,000: 13%; above RM5,000: 12%",
            },
        ),
    ],
)
def test_each_fact_is_in_its_own_row(written: dict[str, object], expected: dict[str, str]) -> None:
    assert rows(read("", written)) == expected


def test_a_fact_goes_where_the_ai_itself_said_it_belongs() -> None:
    # "bonuses" stood under special benefits with both bonus rows empty, though it had said other_bonus.
    got = read(
        "Provident fund and bonuses",
        {"special": "Provident fund; bonuses"},
        seen={"EPF": "special", "Bonus": "other_bonus"},
    )
    assert rows(got) == {"special": "Provident fund", "other_bonus": "bonuses"}
    # Never out of the row that bears its name.
    got = read("Outpatient care", {"medical": "Outpatient care"}, seen={"Outpatient cover": "special"})
    assert rows(got) == {"medical": "Outpatient care"}


def test_the_jobs_pay_is_no_benefit_of_the_working_hours() -> None:
    got = read(
        "Average RM 900 a week, paid by bank transfer. Night shift. Overtime paid at RM 20 an hour",
        {
            "working_hours": "Average RM 900 a week, paid by bank transfer; Night shift; "
            "Overtime paid at RM 20 an hour"
        },
    )
    assert rows(got) == {"working_hours": "Night shift; Overtime paid at RM 20 an hour"}
    assert got["notPlaced"] == ["Average RM 900 a week, paid by bank transfer"], "shown, never saved"


@pytest.mark.parametrize(
    ("facts", "medical", "dental"),
    [
        ("Outpatient: RM 900 a year; Optical: RM 300 a year", "Outpatient: RM 900 a year", True),
        ("Outpatient: RM 900 a year; Dental: RM 300", "Outpatient: RM 900 a year", False),
    ],
)
def test_the_same_figure_of_another_thing_does_not_say_a_fact(facts: str, medical: str, dental: bool) -> None:
    # "Optical: RM 300" was gone from every row: "Dental: RM 300" had its figure.
    got = rows(read("", {"medical": facts, "dental_optical": "Dental: RM 300 a year"}))
    more = "; Optical: RM 300 a year" if dental else ""
    assert got == {"medical": medical, "dental_optical": f"Dental: RM 300 a year{more}"}


def test_a_leave_beside_another_of_as_many_days_is_kept() -> None:
    got = rows(
        read(
            "", {"annual_leave": "14 days; Replacement leave: 1 day", "other_leave": "Marriage leave: 1 day"}
        )
    )
    assert got["other_leave"] == "Marriage leave: 1 day; Replacement leave: 1 day"


def test_what_a_fact_is_of_is_known_by_its_name() -> None:
    assert kinds.dental("Dental: RM 300 (outpatient clinics)")
    assert not kinds.dental("Outpatient, dental included: RM 900")
    assert not kinds.for_pets("pet insurance. Sabah: long term disability")
    assert kinds.statutory("EPF: 13%")
    assert kinds.statutory("401(k)")
    assert kinds.statutory("Caruman Wang Simpanan Pekerja (KWSP) and SOCSO")
    assert kinds.other_leave("holidays gazetted by the state")
    assert not kinds.statutory("Premium by pension: RM 30")
    assert not kinds.pay("Rest day work paid at 2 times basic pay, RM 200")


@pytest.mark.parametrize(
    ("written", "expected"),
    [
        (  # one phrase for three covers, written under dental alone: the medical row stood empty
            {"dental_optical": "Private health, dental, and vision insurance (Klang Valley only)"},
            {
                "medical": "Private health insurance (Klang Valley only)",
                "dental_optical": "Dental, and vision insurance (Klang Valley only)",
            },
        ),
        (  # and the other way round: the dental row stood empty
            {"medical": "Medical, Dental, Vision, Group Term Life insurance"},
            {
                "medical": "Medical, Group Term Life insurance",
                "dental_optical": "Dental; Vision",
            },
        ),
    ],
)
def test_one_phrase_of_several_covers_fills_each_row(
    written: dict[str, object], expected: dict[str, str]
) -> None:
    assert rows(read("", written)) == expected
