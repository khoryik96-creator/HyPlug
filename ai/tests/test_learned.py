"""The CV reader's learned scorer (1.194.0): layout and format clues only,
trained in numpy on made-up reviewed CVs, choosing only among the values
the rules quote from the CV. Every name, address and number is invented."""

from __future__ import annotations

import numpy as np

from hiringplug_ai.contracts import (
    CvReaderExample,
    CvReaderFieldFit,
    CvReaderModel,
    CvReaderRight,
    CvReaderWeights,
    CvReaderWeightsByField,
    WorkPass,
)
from hiringplug_ai.learned.examples import rows_of, same_reading
from hiringplug_ai.learned.features import FEATURES, FIELDS, NAMES, vector
from hiringplug_ai.learned.model import NEVER_SURE, Learned
from hiringplug_ai.learned.train import Row, _sure_from, fit, held_out
from hiringplug_ai.parsing import parse_cv, read_people
from hiringplug_ai.parsing.layout import read_lines

from .learned_cvs import cv, examples, model_of


def trained(n: int = 120) -> dict[str, CvReaderFieldFit]:
    rows: dict[str, list[Row]] = {}
    for ex in examples(n):
        for field, found in rows_of(ex).items():
            rows.setdefault(field, []).extend(found)
    fits = {}
    for field, found in rows.items():
        done = fit(found, may_be_none=field == "workPass")
        if done is not None:
            fits[field] = CvReaderFieldFit(
                weights=done.weights,
                bias=done.bias,
                sureFrom=done.sure_from,
                examples=done.examples,
                heldOut=done.held_out,
                learnedRight=done.learned_right,
                fixedRight=done.fixed_right,
                use=done.use,
            )
    return fits


def features_of(text: str) -> dict[str, list[list[float]]]:
    lines = read_lines(text)
    pick = read_people(lines, None)
    return {
        f: [vector(f, i, s.choices, lines, s.context) for i in range(len(s.choices))]
        for f, s in pick.seen.items()
    }


SAME = (
    "Nationality: Indian\nVisa status: Dependant's Pass\n\nWORK EXPERIENCE\n"
    "Auditor | Maju Foods Bhd | 2019 - Present\n"
)


def test_the_features_hold_no_words_names_or_numbers() -> None:
    # Two CVs alike but for the person: other names, addresses and digits, written the same way.
    one = (
        "AIMAN ROSLI\nContact: +60 3-2111 4321 ext 22\nH/P: +60 12-345 6789\naiman.rosli@example.com\n" + SAME
    )
    two = (
        "FARAH AZMAN\nContact: +60 3-7654 9876 ext 22\nH/P: +60 19-876 5432\nfarah.azman@example.com\n" + SAME
    )
    a, b = features_of(one), features_of(two)
    assert a == b
    assert a["phone"]
    assert a["email"]
    assert a["fullName"]
    assert a["workPass"]
    for field, rows in a.items():
        for row in rows:
            assert len(row) == len(NAMES[field])
            assert all(isinstance(v, float) for v in row), "numbers only"


def test_the_trainer_learns_a_layout_the_fixed_rules_read_wrong() -> None:
    fits = trained()
    phone, email = fits["phone"], fits["email"]
    assert phone.use
    assert email.use
    assert phone.learnedRight > phone.fixedRight, "an office line before the mobile"
    assert email.learnedRight > email.fixedRight, "a work address before their own"
    assert phone.heldOut == email.heldOut == 25, "one CV in five held out"

    # A CV it never saw, in the layout the rules read wrong: the learned scorer reads it right.
    text, right = cv(901, "contact_hp", work_email_first=True)
    rules = parse_cv(text)
    learned = Learned.of(model_of(fits, version=3))
    assert learned is not None
    got = parse_cv(text, learned=learned)
    assert rules.phone is not None
    assert not same_reading("phone", rules.phone.value, right.phone or "")
    assert got.phone is not None
    assert got.phone.value == right.phone
    assert got.email is not None
    assert got.email.value == right.email
    assert got.parser == "rules@17+learned@3"
    assert got.confidence is not None
    assert (got.confidence.phone or 0) > 0.5
    assert rules.confidence is None, "the rules alone give no confidence"


def test_the_learned_scorer_only_picks_a_value_quoted_from_the_cv() -> None:
    rng = np.random.default_rng(7)
    fields = {
        f: CvReaderWeights(
            weights=list(rng.normal(0, 5, len(NAMES[f]))), bias=float(rng.normal()), sureFrom=0.5
        )
        for f in FIELDS
    }
    learned = Learned.of(CvReaderModel(version=9, features=FEATURES, fields=CvReaderWeightsByField(**fields)))
    assert learned is not None
    for ex in examples(24):
        lines = read_lines(ex.text)
        pick = read_people(lines, None, learned)
        for field, seen in pick.seen.items():
            got = pick.picked[field]
            if got is not None and field != "nationality":
                assert got in [c.found for c in seen.choices], field
        profile = parse_cv(ex.text, learned=learned)
        for value in (profile.fullName, profile.email, profile.phone, profile.location, profile.workPass):
            assert value is None or value.quote in ex.text


def test_nationality_is_never_inferred() -> None:
    # Weights that want a nationality at any price, and the country the candidate lives in.
    eager = CvReaderWeights(weights=[9.0] * len(NAMES["nationality"]), bias=9.0, sureFrom=0.5)
    learned = Learned.of(
        CvReaderModel(version=4, features=FEATURES, fields=CvReaderWeightsByField(nationality=eager))
    )
    assert learned is not None
    unstated = (
        "MUHAMMAD HAFIZ BIN AHMAD\nhafiz.ahmad@example.com\n\nWORK EXPERIENCE\n"
        "Auditor | Maju Foods Bhd | 2019 - Present\n"
    )
    assert parse_cv(unstated, learned=learned).nationality is None, "never from a name"
    stated = (
        "PRIYA MENON\npriya.menon@example.com\nAddress: 12 Jalan Ampang, 50450 Kuala Lumpur, Malaysia\n"
        "Nationality: Indian\n\nWORK EXPERIENCE\nAuditor | Maju Foods Bhd | 2019 - Present\n"
    )
    got = parse_cv(stated, learned=learned)
    assert got.nationality is not None
    assert got.nationality.value == "IN", "the one the CV states, not where they live"
    assert got.nationality.quote in stated


def test_a_pass_named_in_a_duty_is_learned_to_be_none_of_theirs() -> None:
    def example(i: int, own: bool) -> CvReaderExample:
        line = (
            "Visa status: Dependant's Pass"
            if own
            else "Processed Dependant's Pass renewals for expatriate staff"
        )
        text = f"{cv(i, 'mobile_only')[0]}{line}\n"
        right = CvReaderRight(workPass=WorkPass.spouse_visa if own else WorkPass.none)
        return CvReaderExample(group=i, text=text, fileName=None, right=right)

    rows = [r for i in range(100) for r in rows_of(example(i, own=i % 2 == 0)).get("workPass", [])]
    done = fit(rows, may_be_none=True)
    assert done is not None
    assert done.use
    assert done.learned_right > done.fixed_right
    weights = CvReaderWeights(weights=done.weights, bias=done.bias, sureFrom=done.sure_from)
    learned = Learned.of(
        CvReaderModel(version=5, features=FEATURES, fields=CvReaderWeightsByField(workPass=weights))
    )
    duty = example(1001, own=False).text
    assert parse_cv(duty).workPass is not None, "the rules take any mention"
    assert parse_cv(duty, learned=learned).workPass is None
    own = parse_cv(example(1000, own=True).text, learned=learned).workPass
    assert own is not None
    assert own.value == "spouse_visa"


def test_one_cv_in_five_is_held_out_the_same_every_time() -> None:
    out = [g for g in range(1000) if held_out(g)]
    assert 180 <= len(out) <= 220
    assert out == [g for g in range(1000) if held_out(g)]


def test_weights_for_other_clues_are_not_used() -> None:
    w = CvReaderWeights(weights=[1.0] * len(NAMES["phone"]), bias=0.0, sureFrom=2.0)
    assert (
        Learned.of(CvReaderModel(version=1, features="features@99", fields=CvReaderWeightsByField(phone=w)))
        is None
    )
    short = CvReaderWeights(weights=[1.0], bias=0.0, sureFrom=2.0)
    assert (
        Learned.of(CvReaderModel(version=1, features=FEATURES, fields=CvReaderWeightsByField(phone=short)))
        is None
    )
    assert Learned.of(None) is None


def test_the_ai_check_is_skipped_only_from_30_held_out_picks_nearly_all_right() -> None:
    assert _sure_from([(0.99, True)] * 29) == NEVER_SURE, "too few to tell"
    assert _sure_from([(0.99, True)] * 30) == 0.8
    assert _sure_from([(0.99, True)] * 29 + [(0.99, False)]) == NEVER_SURE, "29 in 30 is not 98 in 100"
    assert _sure_from([(0.85, False)] + [(0.99, True)] * 40) == 0.9, "from where the picks are right"


def test_without_learned_weights_the_rules_read_as_they_always_did() -> None:
    # Far down a CV, a line's first email is the one the rules take, as before 1.194.0.
    filler = "".join(f"- Prepared monthly report number {n}\n" for n in range(45))
    contacts = "Work: aiman@majufoods.com.my | Email: aiman.rosli@example.com\n"
    text = f"AIMAN ROSLI\n\nWORK EXPERIENCE\n{filler}{contacts}"
    got = parse_cv(text)
    assert got.email is not None
    assert got.email.value == "aiman@majufoods.com.my"
    assert got.parser == "rules@17"


def test_a_held_out_cv_the_reader_could_not_read_right_counts_against_being_sure() -> None:
    # Made-up rows: a clue that marks the right value. On 60 held-out CVs one of the
    # reader's values is right; on 30 none is (the rules missed the candidate's own),
    # yet the weights still pick one of them as surely: 60 right picks in 90.
    def group(g: int, any_right: bool) -> list[Row]:
        return [
            Row(group=g, label=False, fixed=True, features=[0.0, 1.0]),
            Row(group=g, label=any_right, fixed=False, features=[1.0, 0.0]),
        ]

    train = [g for g in range(2000) if not held_out(g)][:200]
    out = [g for g in range(2000) if held_out(g)][:90]
    rows = [r for g in train for r in group(g, True)]
    rows += [r for n, g in enumerate(out) for r in group(g, n < 60)]
    done = fit(rows)
    assert done is not None
    assert done.held_out == 60, "a CV none of whose values is right is not counted for either"
    assert done.learned_right == 60
    assert done.fixed_right == 0
    assert done.sure_from == NEVER_SURE, "two picks in three right is not sure"


def test_a_location_corrected_without_its_country_is_the_same_reading() -> None:
    assert same_reading("location", "Shah Alam, Selangor, Malaysia", "Shah Alam, Selangor")
    assert same_reading("location", "tampines", "Tampines, Singapore")
    assert not same_reading("location", "Shah Alam, Selangor, Kajang", "Shah Alam, Selangor")
    assert not same_reading("location", "Shah Alam, Selangor, Malaysia", "Shah Alam")
    assert not same_reading("currentTitle", "Manager, Malaysia", "Manager")
