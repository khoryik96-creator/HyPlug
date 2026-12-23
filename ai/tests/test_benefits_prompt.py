"""What the AI is told of reading a client's benefits (benefits_prompt.py), each rule from a reading that
went wrong on a published list. The prompt only: no AI is called."""

from __future__ import annotations

import pytest

from hiringplug_ai.jobs.benefits_prompt import NAMED, prompt

from .benefits_form import FORM


@pytest.mark.parametrize(
    "rule",
    [
        # Leave named only as when an allowance is not paid was filled in as the client's.
        'One the text names only in passing does not: in what a rule excludes ("not payable while on study',
        # Sick benefit of a takaful plan and a cash incentive stood under the leave.
        "Money is no leave: what an insurance pays for days ill or in hospital is a medical cover",
        "a cash incentive for a holiday goes to special benefits",
        # A plan's figures were moved to the plan beside it when a merged cell was lost.
        "is given as it stands, its figures in their order and no column named",
        # Meals at home, abroad and on transfer were one list: a grade had two rates.
        "each table's is named with what it is for",
        # "each pay period" became "monthly", an interest subsidy a "benefit subsidy".
        '"each pay period" or "bi-weekly" is not "monthly"',
        '"Subsidi faedah" is an interest subsidy',
        '"pakaian panas" warm clothing',
        # Named without an amount, dropped with nothing said.
        "is still filled in, as named",
        "cafeteria, library, prayer room, safety wear, awards",
        "how long a candidate has to accept an offer",
    ],
)
def test_the_ai_is_told(rule: str) -> None:
    assert rule in " ".join(prompt(FORM, "Annual leave: 14 days").split())


def test_a_word_seen_need_not_be_a_benefit() -> None:
    # Told to place every word seen, it made benefits of an eligibility table's conditions.
    assert "or that the text only says is not given or names in passing" in NAMED
    user = prompt(FORM, "The phone allowance is not payable during unpaid leave or study leave.")
    assert user.count("Phone") == 1
    named = next(line for line in user.splitlines() if line.startswith(NAMED[:20]))
    assert named.endswith(": Phone"), "and it is not asked about what the text excludes"
