"""Names in normal capitals (1.224.3): a word written all in capitals keeps a
capital first letter only, whether the rules or the AI read it. Every name
here is invented."""

from __future__ import annotations

import json
from pathlib import Path

from hiringplug_ai.contracts import SourcedText, TwoWayField, TwoWayReading
from hiringplug_ai.jobs.parse_cv import in_normal_capitals
from hiringplug_ai.parsing import parse_cv as rules
from hiringplug_ai.parsing.names import tidy_case

# Shared with the API's rule (Go platform/personname) and the database's
# app_name_case: the three agree on every example.
EXAMPLES = Path(__file__).parents[2] / "backend/internal/platform/personname/testdata/examples.json"


def test_the_shared_examples() -> None:
    examples = json.loads(EXAMPLES.read_text(encoding="utf-8"))
    assert examples["names"]
    assert examples["parts"]
    for written, tidied in examples["names"]:
        assert tidy_case(written) == tidied, written
        assert tidy_case(tidied) == tidied, f"{tidied!r} is not settled"
    for first, last, want_first, want_last in examples["parts"]:
        whole = f"{first} {last}"
        assert (tidy_case(first, whole), tidy_case(last, whole)) == (want_first, want_last), whole


def test_the_rules_reading_is_in_normal_capitals() -> None:
    cv = "FARAH D/O AZIZ\nfarah@example.com | +60 12-345 6789\n\nEXPERIENCE\nAccountant | Contoh Sdn Bhd\n"
    profile = rules(cv)
    assert profile.fullName is not None
    assert profile.fullName.value == "Farah D/O Aziz"
    assert profile.fullName.quote == "FARAH D/O AZIZ", "quoted as the CV wrote it"


def test_the_ais_name_and_its_other_reading_are_in_normal_capitals() -> None:
    profile = rules("Profile\nI keep the books at Contoh Sdn Bhd.\n").model_copy(deep=True)
    profile.fullName = SourcedText(value="MEI TAN", quote="MEI TAN")
    other = SourcedText(value="CARA O'BRIEN", quote="CARA O'BRIEN")
    profile.readTwoWays = [TwoWayReading(field=TwoWayField.fullName, other=other)]
    got = in_normal_capitals(profile)
    assert got.fullName is not None
    assert (got.fullName.value, got.fullName.quote) == ("Mei Tan", "MEI TAN")
    assert got.readTwoWays is not None
    [two] = got.readTwoWays
    assert (two.other.value, two.other.quote) == ("Cara O'Brien", "CARA O'BRIEN")
    assert profile.fullName.value == "MEI TAN", "the profile given is left alone"
    assert in_normal_capitals(got) is got, "nothing to tidy: the same profile back"
