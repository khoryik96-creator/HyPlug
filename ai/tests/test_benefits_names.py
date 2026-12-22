"""The benefits a client's text gives by name (benefits_names.py): one that is only named in passing is
not given, one left out is said, and one read into another row than its own is too. Made-up texts only."""

from __future__ import annotations

import pytest

from hiringplug_ai.jobs.benefits_names import names_in

from .benefits_form import read, rows


@pytest.mark.parametrize(
    ("text", "names"),
    [
        ("Private health, dental, and vision insurance", ["Medical insurance", "Dental", "Optical"]),
        ("Medical and dental coverage", ["Medical insurance", "Dental"]),
        ("Generous time off benefits", ["Annual leave"]),
        ("Safety boots and a high-visibility vest, issued free", ["Safety wear"]),
        ("Cafeteria\nLibrary\nSurau", ["Cafeteria", "Library", "Prayer room"]),
        ("Awards for creative ideas", ["Staff awards"]),
        ("Kafeteria, perpustakaan dan anugerah idea kreatif", ["Cafeteria", "Library", "Staff awards"]),
        # Named, but not given:
        ("Sick leave: 7 days, in addition to annual leave", ["Sick leave"]),
        ("The phone allowance is not payable during unpaid leave, study leave or sabbatical", ["Phone"]),
        ("A service member in outpatient status may take time off", []),
        ("Our Pregnancy & Maternity Care programme", []),
        ("Elaun telefon tidak dibayar semasa cuti belajar", ["Phone"]),
        ("Exclusions\n- Health screening\n- Dental treatment\n", []),
        ("Exclusions\n- Cosmetic care\n\nLeave benefits\nMarriage leave", ["Marriage leave"]),
    ],
)
def test_a_name_in_passing_is_not_a_benefit(text: str, names: list[str]) -> None:
    assert names_in(text) == names


def test_what_the_ai_saw_is_not_filled_in_from_another_sense_of_the_word() -> None:
    # "Outpatient" came into a university's medical row from "in outpatient status".
    text = "Group Term Life.\nA service member who is in outpatient status may take unpaid family leave."
    got = read(text, {"medical": "Group Term Life"}, seen={"Outpatient cover": "medical"})
    assert rows(got) == {"medical": "Group Term Life"}


def test_an_annual_leave_left_out_is_said_though_another_row_mentions_it() -> None:
    text = "Paid annual leave after confirmation.\nSick leave: 7 days a year, in addition to annual leave."
    sick = {"value": "Sick leave: 7 days a year", "remarks": "in addition to annual leave"}
    got = read(text, {"other_leave": sick}, seen={"Annual leave": None})
    assert got["checkThese"] == [
        "Annual leave is in the text but not in what was read: “Paid annual leave after confirmation.”"
    ]


def test_a_cover_read_into_another_row_than_its_own_is_said() -> None:
    # Dental stood among the medical covers in one line, and the dental row was empty with nothing said.
    text = "Group Medical and Group Dental, S$ 900 a year in all"
    got = read(text, {"medical": "Group Medical and Group Dental: S$ 900 a year in all"})
    assert "dental_optical" not in rows(got), "one sum for both: not taken apart by a guess"
    assert got["checkThese"] == [
        "Dental was read under another item, and Dental & optical is empty: "
        "“Group Medical and Group Dental, S$ 900 a year in all”"
    ]


@pytest.mark.parametrize(
    ("text", "values", "missing"),
    [
        ("Dental RM 300 a year\nOptical claims too", {"dental_optical": "Dental: RM 300 a year"}, "Optical"),
        (
            "13th month bonus\nYearly performance bonus paid in March",
            {"fixed_bonus": "13th month bonus"},
            "Performance bonus",
        ),
    ],
)
def test_a_rows_label_does_not_say_what_its_value_leaves_out(
    text: str, values: dict[str, str], missing: str
) -> None:
    [line] = read(text, values)["checkThese"]
    assert line.startswith(f"{missing} is in the text but not in what was read")


def test_a_rows_label_says_what_its_value_is_of() -> None:
    got = read(
        "Annual leave: 14 days\nDental and optical: RM 300",
        {"annual_leave": "14 days", "dental_optical": "RM 300"},
    )
    assert got["checkThese"] == []


def test_the_jobs_pay_is_never_filled_in_or_shown() -> None:
    # "Basic RM 3,500 + commission" was the client's commission.
    text = "Basic RM 3,500 + commission\nAnnual leave: 14 days"
    got = read(text, {"annual_leave": "14 days"}, seen={"Commission": "commission"})
    assert rows(got) == {"annual_leave": "14 days", "commission": "Commission"}
    [line] = got["checkThese"]
    assert line.startswith("Commission was missed at first, so only its name was filled in (Commission)")
    assert "3,500" not in line
    text = "Salary: RM 4,200 - RM 5,600 a month plus AWS, bonus"
    said = " ".join(read(text, {"special": "Free parking"})["checkThese"])
    assert "AWS" in said
    assert not any(amount in said for amount in ("4,200", "5,600"))


def test_a_name_with_no_room_left_is_said_once() -> None:
    # Two lines said the opposite: "only its name was filled in", and "not in what was read".
    long = "; ".join(f"Clinic {n}, Jalan {n}" for n in range(700))
    got = read("Group ward cover\nHealth screening", {"medical": long}, seen={"Health screening": "medical"})
    said = [line for line in got["checkThese"] if line.startswith("Health screening")]
    assert len(said) == 1


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("We offer Detention, Breakdown, Tarp, Layover and Short Haul pay.", True),
        ("Standby or call-out pay is given.", True),
        ("Engineers are on call every fourth week, and we pay by bank transfer.", False),
        ("Breakdown of the salary is given with the offer.", False),
    ],
)
def test_pay_for_waiting_or_standing_by_is_a_benefit_left_out(text: str, said: bool) -> None:
    got = read(text, {"annual_leave": "14 days"})
    line = "Standby, call-out or detention pay is in the text"
    assert any(x.startswith(line) for x in got["checkThese"]) is said
