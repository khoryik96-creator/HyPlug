"""What a value beside values per grade adds, and which remarks only repeat the value
(benefits_remarks.py): a doubt keeps the fact. Made-up answers only."""

from __future__ import annotations

from typing import Any

from .benefits_form import read, rows


def graded(value: str | None, remarks: str | None, **by_grade: str) -> dict[str, Any]:
    each = [{"grade": g, "value": v} for g, v in by_grade.items()]
    return {"value": value, "remarks": remarks, "byGrade": each}


def test_a_shared_benefit_with_a_figure_of_the_grades_is_kept() -> None:
    # Haj and moving house leave vanished: their 7 and 3 were in the compassionate leave's grades.
    leave = graded(
        "Haj leave: 7 days; Moving house leave: 3 days",
        None,
        Executive="Compassionate leave: 3 days",
        Manager="Compassionate leave: 7 days",
    )
    got = rows(read("", {"other_leave": leave}, grades=["Executive", "Manager"]))
    assert got["other_leave"].endswith(" | Haj leave: 7 days; Moving house leave: 3 days")
    allowance = graded(
        "Laundry allowance: RM 100 a month", None, Clerk="Meal allowance: RM 100", Manager="RM 200"
    )
    got = rows(read("", {"special": allowance}, grades=["Clerk", "Manager"]))
    assert got["special"].endswith(" | Laundry allowance: RM 100 a month")


def test_a_summing_up_of_the_grades_is_no_benefit_of_its_own() -> None:
    leave = graded("Annual leave: 14 to 18 days, by grade", None, Executive="14 days", Manager="18 days")
    got = rows(read("", {"annual_leave": leave}, grades=["Executive", "Manager"]))
    assert got == {"annual_leave": "Executive: 14 days / Manager: 18 days"}


def test_a_summing_up_by_the_grades_short_names_says_nothing_new() -> None:
    # "Executive" for "Executive (E1-E3)": every limit stood a second time in the remarks.
    cover = graded(
        "GHS annual limit: RM 50,000 (Executive) / RM 80,000 (Senior Manager); GTL: Executive RM 300; "
        "Senior Manager RM 500",
        None,
        **{
            "Executive (E1-E3)": "GHS annual limit: RM 50,000; GTL: RM 300",
            "Senior Manager (S1-S2)": "GHS annual limit: RM 80,000; GTL: RM 500",
        },
    )
    got = read("", {"medical": cover}, grades=["Executive (E1-E3)", "Senior Manager (S1-S2)"])
    [row] = got["benefits"]
    assert row["remarks"] is None


def test_what_is_said_of_one_grade_stays_when_only_another_grades_value_says_it() -> None:
    parking = graded(
        "Parking: RM 200 for the Manager",
        None,
        Manager="Car allowance: RM 900",
        Director="Car allowance: RM 1,600; Parking: RM 200",
    )
    [row] = read("", {"special": parking}, grades=["Manager", "Director"])["benefits"]
    assert row["remarks"] == "Parking: RM 200 for the Manager"


def test_what_one_grade_does_not_get_still_says_of_what() -> None:
    # "not eligible (Senior Manager)" stood on the whole row, beside the Senior Manager's days.
    leave = graded(
        "Medical leave: 14 days (Executive); 22 days (Senior Manager); Exam leave: 2 days per paper "
        "(Executive); not eligible (Senior Manager)",
        None,
        **{
            "Executive (G4)": "Medical leave: 14 days; Exam leave: 2 days per paper",
            "Senior Manager (G8)": "Medical leave: 22 days",
        },
    )
    got = read("", {"other_leave": leave}, grades=["Executive (G4)", "Senior Manager (G8)"])
    [row] = got["benefits"]
    assert row["remarks"] == "Exam leave: not eligible (Senior Manager)"


def test_a_remark_of_every_grade_stays_when_one_grades_value_says_it() -> None:
    # The Manager's carry forward was gone.
    leave = graded(None, "carry forward 5 days", Executive="14 days; carry forward 5 days", Manager="18 days")
    [row] = read("", {"annual_leave": leave}, grades=["Executive", "Manager"])["benefits"]
    assert row["remarks"] == "carry forward 5 days"
    leave = graded(
        None,
        "carry forward 5 days",
        Executive="14 days; carry forward 5 days",
        Manager="18 days; carry forward 5 days",
    )
    [row] = read("", {"annual_leave": leave}, grades=["Executive", "Manager"])["benefits"]
    assert row["remarks"] is None, "every grade's value says it"


def test_remarks_naming_grades_by_their_code_are_not_said_twice() -> None:
    grades = ["Executive (E1-E3)", "Manager (M1-M2)"]
    leave = graded(
        None,
        "AL carry forward: Executive (E1-E3): max 5 days; Manager (M1-M2): max 7 days; Encashed on leaving",
        **{
            "Executive (E1-E3)": "14 days; AL carry forward: max 5 days",
            "Manager (M1-M2)": "18 days; AL carry forward: max 7 days",
        },
    )
    [row] = read("", {"annual_leave": leave}, grades=grades)["benefits"]
    assert row["remarks"] == "Encashed on leaving"
    # A figure that is not the grade's own stays, still saying what it is of.
    leave["byGrade"][1]["value"] = "18 days"
    [row] = read("", {"annual_leave": leave}, grades=grades)["benefits"]
    assert row["remarks"] == "AL carry forward: Manager (M1-M2): max 7 days; Encashed on leaving"
