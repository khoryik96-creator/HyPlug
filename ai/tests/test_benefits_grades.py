"""A benefit written out grade by grade is a value per grade (jobs/benefits_grades.py). Made-up text."""

from __future__ import annotations

from hiringplug_ai.jobs.benefits_grades import by_grade_of

GRADES = ["Executive (E1-E3)", "Manager (M1-M2)", "Director"]


def test_a_value_written_one_grade_after_another_is_a_value_for_each() -> None:
    value = (
        "EXECUTIVE (E1-E3): clinic RM900 a year; ward RM160 a day. "
        "MANAGER (M1-M2): clinic RM1,400 a year; ward RM270 a day. Director: clinic as charged"
    )
    assert by_grade_of(value, GRADES) == (
        {
            "Executive (E1-E3)": "clinic RM900 a year; ward RM160 a day",
            "Manager (M1-M2)": "clinic RM1,400 a year; ward RM270 a day",
            "Director": "clinic as charged",
        },
        None,
    )


def test_a_grade_is_known_without_its_codes_and_what_is_for_all_stays_apart() -> None:
    value = "Executive: RM80 a month; Manager: RM150 a month; paid with the salary (all grades)"
    assert by_grade_of(value, GRADES) == (
        {"Executive (E1-E3)": "RM80 a month", "Manager (M1-M2)": "RM150 a month"},
        "paid with the salary (all grades)",
    )


def test_a_value_not_sure_to_be_by_grade_is_left_as_written() -> None:
    for value in (
        "Car: Manager: RM900 a month; Director: RM1,600 a month",  # of one benefit of several
        "Executive: 1 month; Manager: 2 months; paid in March",  # every grade's, or the Manager's?
        "Executive: 1 day; Manager: 2 days; Executive: laptop",  # a grade twice
        "Executive: 1 day; Manager and Director: 2 days; Manager: laptop",  # two grades at once
        "Manager: RM900 a month",
        "14 days for all staff",
    ):
        assert by_grade_of(value, GRADES) is None, value


def test_a_value_with_each_facts_grades_in_brackets_is_a_value_for_each() -> None:
    value = (
        "Dental: RM240 (Executive), RM410 (Manager), as charged (Director); Optical: RM160 (executive) / "
        "RM190 (for Manager (M1-M2)); RM12 (Manager) and RM20 (Director); Parking: free (all grades)"
    )
    assert by_grade_of(value, GRADES) == (
        {
            "Executive (E1-E3)": "Dental: RM240; Optical: RM160",
            "Manager (M1-M2)": "Dental: RM410; Optical: RM190; RM12",
            "Director": "Dental: as charged; RM20",
        },
        "Parking: free (all grades)",
    )


def test_a_grade_in_brackets_that_is_not_sure_is_left_as_written() -> None:
    for value in (
        "Dental: RM240 (Executive), RM410 (Executive)",  # a grade twice
        "Dental: RM240 (Executive), RM410 (Manager), with receipts",  # of whom?
        "Dental: RM240 for Executive and Manager (Director), RM90 (Manager)",
        "Dental: (Executive), RM410 (Manager)",  # nothing said of the Executive
        "Car allowance: RM900 (Manager)",  # one grade, among what everyone gets
        "Dental: RM240 (Executive), RM410 (Manager); Parking: free; Lunch: RM9 a day; Gym",
    ):
        assert by_grade_of(value, GRADES) is None, value
