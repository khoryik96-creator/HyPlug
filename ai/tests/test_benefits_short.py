"""A client's benefits put in short (benefits_short.py, 1.298.0): what the AI writes is checked against
what was read, and nothing that matters is lost. Made-up benefits and answers; no AI is called."""

from __future__ import annotations

import json
from typing import Any

import pytest

from hiringplug_ai.jobs.benefits_short import LONG_FACT, MOST_AT_ONCE, in_short

LABELS = {
    "annual_leave": "Annual leave",
    "other_leave": "Miscellaneous leave",
    "medical": "Medical and insurance",
    "special": "Special benefits",
    "background_check": "Background check",
}
WARD = (
    "Group Hospitalisation and Surgical insurance: room and board of up to RM230 per day, with an overall "
    "annual limit of RM70,000 per person, for the employee, the legal spouse and children below 21 years"
)
CLINIC = (
    "Outpatient treatment at the panel clinics is provided to every employee, up to RM1,100 per calendar year"
)
CLAIM = "claims must be submitted within 45 days with the original receipts to the human resources department"
WAIT = (
    "dependants are covered after the employee has completed 4 months of continuous service with the Company"
)
MEDICAL = f"{WARD}; {CLINIC}"
NOTES = f"{CLAIM}; {WAIT}"
GOOD = {
    "value": [
        "Hospital room and board: RM230 a day [1]",
        "Hospital yearly limit: RM70,000 a person [1]",
        "Hospital cover for: employee, spouse, children below 21 [1]",
        "Outpatient: RM1,100 a year, panel clinics [2]",
    ],
    "remarks": ["Dependants: after 4 months of service [4]"],
}


class Ai:
    """Answers each call with the next of its replies: an item's lines, or an answer whole."""

    def __init__(self, *replies: dict[str, Any] | None) -> None:
        self.replies = list(replies)
        self.asked: list[str] = []

    def __call__(self, user: str) -> dict[str, Any] | None:
        self.asked.append(user.split("\nITEMS\n", 1)[1])
        reply = self.replies.pop(0)
        return reply if reply is None or "items" in reply else {"items": [{"id": "b1", **reply}]}


def benefit(key: str, value: str | None, remarks: str | None = None, **grades: str) -> dict[str, Any]:
    out: dict[str, Any] = {"key": key, "value": value, "remarks": remarks}
    if grades:
        out["byGrade"] = [{"grade": g, "value": v} for g, v in grades.items()]
    return out


def short(ai: Ai, *benefits: dict[str, Any], steps: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    found = {"grades": [], "benefits": list(benefits), "preOffer": steps or [], "notPlaced": ["Parking"]}
    before = json.dumps(found)
    got = in_short(found, LABELS, ai)
    assert json.dumps(found) == before, "what was read stays, to be checked against the text"
    return got


def lines(got: dict[str, Any], place: str = "value") -> list[str]:
    return (got["benefits"][0][place] or "").split("\n")


def capital(fact: str) -> str:
    return fact[0].upper() + fact[1:]


def test_a_long_item_is_written_as_short_lines_and_a_short_one_is_not_sent() -> None:
    ai = Ai(GOOD)
    got = short(
        ai, benefit("medical", MEDICAL, NOTES), benefit("annual_leave", "18 days; 21 days after 5 years")
    )
    assert lines(got) == [
        "Hospital room and board: RM230 a day",
        "Hospital yearly limit: RM70,000 a person",
        "Hospital cover for: employee, spouse, children below 21",
        "Outpatient: RM1,100 a year, panel clinics",
    ]
    assert lines(got, "remarks") == ["Dependants: after 4 months of service"], "how to claim is left out"
    assert got["benefits"][1]["value"] == "18 days\n21 days after 5 years", "a line a fact here too"
    assert got["notPlaced"] == ["Parking"]
    [asked] = ai.asked
    assert asked.startswith(
        f"ITEM b1: Medical and insurance\nvalue:\n[1] {WARD}\n[2] {CLINIC}\nremarks:\n[3] "
    )
    assert "Annual leave" not in asked


def test_nothing_long_is_no_call_at_all() -> None:
    ai = Ai()
    got = short(ai, benefit("medical", "RM 2,000 a year", "Spouse and children included; panel clinics only"))
    assert ai.asked == []
    assert got["benefits"][0]["value"] == "RM 2,000 a year"
    assert lines(got, "remarks") == ["Spouse and children included", "Panel clinics only"]


def test_one_long_fact_is_enough_to_be_put_in_short_and_each_line_starts_with_a_capital_letter() -> None:
    start = (
        "may start the day at any time from 8.15 am to 9.45 am as long as 8 hours of work are done each day"
    )
    value = ["flexible start: 8.15 am to 9.45 am, 8 hours a day [1]", "iPhone on loan [2]"]
    ai = Ai({"value": [*value, "e.g. for site staff [3]", "pro-rated [4]"]})
    got = short(ai, benefit("special", f"{start}; iPhone on loan; e.g. for site staff; pro-rated"))
    assert lines(got) == [
        "Flexible start: 8.15 am to 9.45 am, 8 hours a day",
        "iPhone on loan",
        "e.g. for site staff",
        "Pro-rated",
    ]


@pytest.mark.parametrize(
    ("place", "at", "line", "told"),
    [
        # An amount written wrong is not in the facts, and the right one is in no line.
        ("value", 0, "Hospital room and board: RM320 a day [1]", "gives RM320, not in its facts"),
        ("value", 1, "Hospital yearly limit: a person [1]", "of fact [1] no line says RM70,000"),
        # The right number, of something else.
        ("value", 3, "Outpatient: RM1,100 a year, up to 45% [2]", "gives 45%, not in its facts"),
        # A benefit left out whole, and a waiting time.
        ("value", 3, "Others: as listed [2]", "of fact [2] no line says RM1,100, Outpatient cover"),
        ("remarks", 0, "Dependants: covered [4]", "of fact [4] no line says 4 months"),
        # A line that says something, but not from where.
        (
            "remarks",
            0,
            "Dependants: after 4 months, if approved",
            "does not say which facts it is taken from",
        ),
    ],
)
def test_what_is_wrong_or_lost_is_asked_for_once_more(place: str, at: int, line: str, told: str) -> None:
    bad = {**GOOD, place: [line if i == at else said for i, said in enumerate(GOOD[place])]}
    ai = Ai(bad, GOOD)
    got = short(ai, benefit("medical", MEDICAL, NOTES))
    assert told in ai.asked[1].split("put right what is listed here:")[1]
    assert lines(got)[0] == "Hospital room and board: RM230 a day"
    assert lines(got, "remarks") == ["Dependants: after 4 months of service"]
    # Still wrong the second time: what it was taken from comes back as it was read, the rest stays short.
    kept = short(Ai(bad, bad), benefit("medical", MEDICAL, NOTES))
    said = f"{kept['benefits'][0]['value']}\n{kept['benefits'][0]['remarks']}"
    assert all(figure in said for figure in ("RM1,100", "RM70,000", "RM230", "4 months"))
    assert "RM320" not in said
    assert "45%" not in said
    assert len(said) < len(MEDICAL) + len(NOTES)


@pytest.mark.parametrize(
    ("refused", "line"),
    [
        (
            "the scheme is not applicable to employees on a contract of less than one year",
            "Not for: contracts below 1 year",
        ),
        (
            "conditions that existed before the first day of cover are excluded",
            "Not covered: earlier conditions",
        ),
        ("rawatan di luar negara tidak dilindungi", "Rawatan luar negara: tidak dilindungi"),
    ],
)
def test_what_is_not_covered_and_for_whom_not_is_said(refused: str, line: str) -> None:
    said = {**GOOD, "remarks": [*GOOD["remarks"], f"{line} [5]"]}
    medical = benefit("medical", MEDICAL, f"{NOTES}; {refused}")
    ai = Ai(GOOD, said)
    got = short(ai, medical)
    assert "of fact [5] no line says what is not covered" in ai.asked[1]
    assert lines(got, "remarks") == ["Dependants: after 4 months of service", line]
    # Said at once: nothing to put right. Not said the second time either: it comes back as it was read.
    at_once = Ai(said)
    assert lines(short(at_once, medical), "remarks")[1] == line
    assert len(at_once.asked) == 1
    assert lines(short(Ai(GOOD, GOOD), medical), "remarks")[1] == capital(refused)


def test_the_stop_at_the_end_of_a_line_goes_and_not_that_of_a_time() -> None:
    hours = (
        "the hours of work are 9 a.m. to 6 p.m. from Monday to Friday, with an unpaid lunch break of one hour"
    )
    ai = Ai(
        {"value": ["Monday to Friday: 9 a.m. to 6 p.m. [1]", "Lunch: 1 hour, unpaid. [1]"], "remarks": []}
    )
    got = short(ai, benefit("special", hours))
    assert lines(got) == ["Monday to Friday: 9 a.m. to 6 p.m.", "Lunch: 1 hour, unpaid"]


def test_a_fact_put_back_stands_where_it_was() -> None:
    lost = {**GOOD, "value": GOOD["value"][:3]}
    got = short(Ai(lost, lost), benefit("medical", f"{WARD}; {CLINIC}; Dental: RM300 a year", NOTES))
    assert lines(got)[3:] == [CLINIC, "Dental: RM300 a year"]


@pytest.mark.parametrize(
    "answer", [None, {"items": "none"}, {"items": [7, {"id": 3}, {"id": "b9"}]}, {"value": []}]
)
def test_no_answer_of_use_leaves_the_item_as_it_was_read(answer: dict[str, Any] | None) -> None:
    got = short(Ai(answer, answer), benefit("medical", MEDICAL, NOTES))
    assert lines(got) == [WARD, CLINIC]
    assert lines(got, "remarks") == [capital(CLAIM), capital(WAIT)]


def test_an_answer_that_is_no_shorter_is_not_taken() -> None:
    wordy = {"value": [f"{WARD}, as set out in the policy of the insurer [1]", f"{CLINIC} [2]"]}
    wordy["remarks"] = [f"{WAIT}, and not before that date under any circumstances whatsoever at all [4]"]
    assert lines(short(Ai(wordy), benefit("medical", MEDICAL, NOTES))) == [WARD, CLINIC]


def test_the_second_answer_only_counts_when_it_is_no_worse() -> None:
    first = {**GOOD, "remarks": []}
    got = short(Ai(first, {"value": ["Hospital: insured [1]"]}), benefit("medical", MEDICAL, NOTES))
    assert lines(got)[3] == "Outpatient: RM1,100 a year, panel clinics"
    assert lines(got, "remarks") == [capital(WAIT)], "and what the first left out is there as it was read"


LEAVE = (
    "Paternity leave: married male employees are entitled to 9 consecutive days of paid leave at each birth; "
    "Compassionate leave: three working days on the death of a member of the immediate family of the employee"
)


@pytest.mark.parametrize(
    ("fact", "line"),
    [
        ("all employees may take a fifteen-minute paid break twice a day", "Breaks: 15 minutes, 2 a day [3]"),
        ("up to 6 unused days may be carried forward to the next year", "Carry forward: 6 days [3]"),
        ("half of the unused leave is paid out on leaving", "Leaving: 0.5 of unused leave paid [3]"),
        # How long there is to apply or report, and a benefit another item gives, are no loss.
        ("applications are to be made at least 14 days in advance", None),
        ("applications must be submitted five (5) working days before the leave starts", None),
        ("claims submitted after 30 days are not accepted", None),
        ("a certificate is needed for more than 2 days, submitted within two (2) days", None),
        ("those covered by the group medical insurance may claim it there", None),
        # Nor is what the law gives everybody.
        ("the Employment Act minimum is 7 days for each birth", None),
        ("the statutory minimum is 7 days", None),
    ],
)
def test_numbers_in_words_and_what_is_no_loss(fact: str, line: str | None) -> None:
    value = ["Paternity: 9 days a birth, married men [1]", "Compassionate: 3 days, immediate family [2]"]
    ai = Ai({"value": value, "remarks": [line] if line else []})
    medical = benefit("medical", "Group medical insurance")
    got = short(ai, benefit("other_leave", LEAVE, fact), medical)
    assert len(ai.asked) == 1, "nothing to put right"
    assert got["benefits"][0]["remarks"] == (line.removesuffix(" [3]") if line else None)


@pytest.mark.parametrize(
    ("fact", "told"),
    [
        ("unused leave of up to 5 days may be carried forward with approval", "5 days"),
        ("up to 5 unused days are paid out on request", "5 days"),
        ("the leave of the group is given after an approved probation of 6 months", "6 months"),
        ("resignation needs 2 months' notice after confirmation", "2 months"),
        ("notice: 2 weeks during probation", "2 weeks"),
        ("replacement leave must be taken within three (3) months upon approval", "3 months"),
        ("employees with at least 6 months of service may apply for study leave", "6 months"),
        ("claims are made within 7 days, of up to 7 days of leave", "7 days"),
    ],
)
def test_a_condition_said_beside_an_approval_or_a_notice_is_never_lost(fact: str, told: str) -> None:
    value = ["Paternity: 9 days a birth, married men [1]", "Compassionate: 3 days, immediate family [2]"]
    ai = Ai({"value": value, "remarks": []}, {"value": value, "remarks": []})
    got = short(ai, benefit("other_leave", LEAVE, fact))
    assert f"of fact [3] no line says {told}" in ai.asked[1]
    assert got["benefits"][0]["remarks"] == capital(fact), "still not said: as it was read"


def test_a_benefit_that_is_the_laws_minimum_is_never_lost() -> None:
    value = f"{LEAVE}; Maternity leave: the statutory minimum of 98 days"
    said = ["Paternity: 9 days a birth, married men [1]", "Compassionate: 3 days, immediate family [2]"]
    first = {"value": [*said, "Maternity: statutory minimum [3]"], "remarks": []}
    ai = Ai(first, {"value": said, "remarks": []})
    got = short(ai, benefit("other_leave", value))
    assert "of fact [3] no line says 98 days" in ai.asked[1]
    assert lines(got)[2] == "Maternity leave: the statutory minimum of 98 days"


def test_a_benefit_is_not_named_twice_in_its_own_row() -> None:
    days = "17 working days in each calendar year, and 21 working days after the completion of 4 years"
    notes = "leave for an incomplete year of service is worked out on a pro-rated basis by completed months"
    value = ["Annual leave: 17 working days a year, 21 after 4 years [1]", "Birthday leave: 1 day [2]"]
    ai = Ai({"value": value, "remarks": ["annual leave: pro-rated in part years [3]"]})
    got = short(ai, benefit("annual_leave", f"{days}; Birthday leave: 1 day", notes))
    assert len(ai.asked) == 1, "21 is said to be days by the figure before it"
    assert lines(got) == ["17 working days a year, 21 after 4 years", "Birthday leave: 1 day"]
    assert lines(got, "remarks") == ["Pro-rated in part years"]


def test_a_cover_is_said_by_its_parts() -> None:
    # "no line says Hospital cover", of two lines about nothing else, cost a second call each time.
    room, limit, whom, clinics = GOOD["value"]
    family = "Family: employee, spouse, children below 21 [1]"
    ai = Ai({**GOOD, "value": [room, limit, family, clinics]})
    short(ai, benefit("medical", MEDICAL, NOTES))
    assert len(ai.asked) == 1
    # A line of another fact does not say it.
    ward = "Room: RM230 a day, RM70,000 a person a year [1]"
    ai = Ai({**GOOD, "value": [ward, family, "Outpatient: RM1,100 a year, no hospital [2]"]}, GOOD)
    short(ai, benefit("medical", MEDICAL, NOTES))
    assert "of fact [1] no line says Hospital cover" in ai.asked[1]
    assert whom.startswith("Hospital cover")


def test_a_line_on_claiming_is_left_out_and_lines_of_one_benefit_stand_together() -> None:
    answer = {
        "value": [
            "Paternity: 9 days a birth [1]",
            "Compassionate: 3 days; immediate family [2].",
            "Paternity: married men [1]",
        ],
        "remarks": ["Claims: within 30 days, with receipts [3]", "Leave claim: approved by the manager [3]"],
    }
    got = short(Ai(answer), benefit("other_leave", LEAVE, CLAIM.replace("45", "30")))
    assert lines(got) == ["Paternity: 9 days a birth, married men", "Compassionate: 3 days, immediate family"]
    assert got["benefits"][0]["remarks"] is None
    # How long to wait for it, or who may, is no such line.
    waits = f"{CLAIM.replace('45', '30')}; claims may be made after 4 months of service, with receipts"
    said = [
        "Claims: within 30 days, with receipts [3]",
        "Claims: after 4 months of service, with receipts [4]",
    ]
    got = short(Ai({**answer, "remarks": said}), benefit("other_leave", LEAVE, waits))
    assert lines(got, "remarks") == ["Claims: after 4 months of service, with receipts"]
    only = "claims may be made by confirmed staff alone, and with the original receipts at all times"
    said = ["Claims: confirmed staff, with receipts [3]"]
    got = short(Ai({**answer, "remarks": said}), benefit("other_leave", LEAVE, only))
    assert lines(got, "remarks") == ["Claims: confirmed staff, with receipts"]


def test_what_is_not_paid_for_never_comes_out_as_a_benefit() -> None:
    # "alternative treatment" stood under what is not financed, and came back among what is given.
    not_paid = "not financed: circumcision, cosmetic surgery, family planning and other similar items of care"
    remarks = f"{not_paid}; alternative treatment"
    remark = "Not covered: circumcision, cosmetic surgery, family planning [3]"
    answer = {"value": [*GOOD["value"], "Alternative treatment"], "remarks": [remark]}
    got = short(Ai(answer), benefit("medical", MEDICAL, remarks))
    assert "Alternative treatment" not in lines(got)
    assert lines(got, "remarks") == [remark.removesuffix(" [3]"), "Alternative treatment"]


def test_grades_are_answered_grade_by_grade_and_an_amount_of_another_grade_is_wrong() -> None:
    clinic = (
        "Outpatient treatment at the panel clinics up to RM{} per calendar year for the employee and family"
    )
    item = benefit("medical", None, NOTES, Executive=clinic.format("900"), Manager=clinic.format("1,600"))
    swapped, right = [
        {
            "byGrade": [
                {"grade": "executive", "value": [f"Outpatient: RM{a} a year, with family [1]"]},
                {"grade": "Manager", "value": [f"Outpatient: RM{b} a year, with family [2]"]},
                {"grade": "Director", "value": ["Outpatient: unlimited [2]"]},
            ],
            "remarks": ["Dependants: after 4 months of service [4]"],
        }
        for a, b in (("1,600", "900"), ("900", "1,600"))
    ]
    ai = Ai(swapped, right)
    [got] = short(ai, item)["benefits"]
    assert "gives RM1,600, not in its facts" in ai.asked[1]
    assert got["byGrade"] == [
        {"grade": "Executive", "value": "Outpatient: RM900 a year, with family"},
        {"grade": "Manager", "value": "Outpatient: RM1,600 a year, with family"},
    ]
    assert got["value"] is None


def test_remarks_written_grade_by_grade_are_the_items_own() -> None:
    clinic = (
        "Outpatient treatment at the panel clinics up to RM{} per calendar year for the employee and family"
    )
    item = benefit("medical", None, NOTES, Executive=clinic.format("900"), Manager=clinic.format("1,600"))
    waits = {
        "Executive": "Dependants: after 4 months of service [4]",
        "Manager": "Dependants: after 4 months of service [4]",
    }
    amounts = {
        "Executive": "Outpatient: RM900 a year, with family [1]",
        "Manager": "Outpatient: RM1,600 a year, with family [2]",
    }
    ai = Ai({"byGrade": [{"grade": g, "value": [amounts[g]], "remarks": [waits[g]]} for g in amounts]})
    got = short(ai, item)
    assert len(ai.asked) == 1
    assert lines(got, "remarks") == ["Dependants: after 4 months of service"], "once for both"


def test_a_line_written_twice_is_taken_from_the_facts_of_both() -> None:
    clinic = (
        "Outpatient treatment at the panel clinics up to RM900 per calendar year for the employee and family"
    )
    item = benefit("medical", clinic, "cosmetic treatment is excluded; dental care is excluded")
    refused = "Not covered: cosmetic, dental"
    ai = Ai(
        {
            "value": ["Outpatient: RM900 a year, with family [1]"],
            "remarks": [f"{refused} [2]", f"{refused} [3]"],
        }
    )
    got = short(ai, item)
    assert len(ai.asked) == 1, "both exclusions are said"
    assert lines(got, "remarks") == [refused]


def test_an_answer_plan_by_plan_is_a_line_for_each_benefit() -> None:
    # An insurer's schedule of plans, which are no grades: the AI answers it plan by plan all the same.
    plan = "Plan {}: room and board of {} at a private hospital, implants up to RM{} for each disability"
    value = "; ".join(
        plan.format(*p) for p in ((1, "1 bed", "5,000"), (2, "2 beds", "3,000"), (3, "2 beds", "3,000"))
    )
    answer = {
        "byGrade": [
            {
                "grade": f"Plan {n}",
                "value": [f"Room: {bed} [{n}]", f"Implants: up to RM{rm} [{n}]", f"Private hospital [{n}]"],
                "remarks": ["Dependants: after 4 months of service [5]"],
            }
            for n, bed, rm in ((1, "1 bed", "5,000"), (2, "2 beds", "3,000"), (3, "2 beds", "3,000"))
        ]
        + [{"grade": None}]
    }
    got = short(Ai(answer), benefit("medical", value, NOTES))
    assert lines(got) == [
        "Room: Plan 1: 1 bed, Plan 2 & Plan 3: 2 beds",
        "Implants: Plan 1 up to RM5,000, Plan 2 & Plan 3 up to RM3,000",
        "Private hospital",
    ]
    assert lines(got, "remarks") == ["Dependants: after 4 months of service"]


@pytest.mark.parametrize("place", ["remarks", "value", "both", "byGrade"])
def test_a_step_before_an_offer_is_put_in_short_and_keeps_its_answer(place: str) -> None:
    check = (
        "a background screening covering the last 7 years is carried out by an outside agency before joining"
    )
    more = (
        "the cost of the background screening is borne by the Company in full and not by the candidate at all"
    )
    step = {
        "key": "background_check",
        "applies": True,
        "remarks": f"{check}; {more}; {check} as well as after it",
    }
    what, paid = "Last 7 years, by an outside agency, before joining [1, 3]", "Paid by the company [2]"
    replies: dict[str, dict[str, Any]] = {  # a step has remarks alone: the AI may put them elsewhere
        "remarks": {"remarks": [what, paid]},
        "value": {"value": [what, paid], "remarks": []},
        "both": {"value": [what], "remarks": [paid]},
        "byGrade": {"byGrade": [{"grade": "All", "value": [what], "remarks": [paid]}]},
    }
    ai = Ai(replies[place])
    [got] = short(ai, steps=[step])["preOffer"]
    assert len(ai.asked) == 1, "nothing to put right"
    assert got == {
        "key": "background_check",
        "applies": True,
        "remarks": "Last 7 years, by an outside agency, before joining\nPaid by the company",
    }


def test_many_long_items_go_in_calls_that_each_have_room_to_answer() -> None:
    keys = ["annual_leave", "other_leave", "medical", "special"]
    fact = "a made-up condition of this benefit that is as long as a clause of a handbook usually is, number "
    assert len(fact) > LONG_FACT
    long = "; ".join(f"{fact}{n}" for n in range(35))
    ai = Ai(*[{"items": []}] * 8)
    short(ai, *(benefit(k, long) for k in keys))
    firsts = ai.asked[::2]
    assert len(firsts) == 2, "two items a call"
    assert all(len(asked) <= MOST_AT_ONCE + 10 for asked in firsts)
