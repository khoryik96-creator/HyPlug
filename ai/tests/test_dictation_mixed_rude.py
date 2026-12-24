"""A rude word one reader alone heard in a call is not written
(dictation/mixed_rude.py, rude_words.py), and nothing else goes with it. With
stand-in answers of the two readers."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.figures import figures
from hiringplug_ai.dictation.mixed import with_malay_and_chinese
from hiringplug_ai.dictation.rude_words import RUDE

from .two_readers import heard, said


def written(english: str, malaysian: str) -> str:
    return figures(with_malay_and_chinese(said(english), heard(malaysian)))


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        ("I took anal leave today", "I took annual leave today", "I took annual leave today"),
        ("I will send the Shit. later", "I will send the sheet later", "I will send the sheet later"),
        # Several words then; a town, with a number made of its sound.
        ("a pubic@0.4 company@1.2", "a pub@0.4 lick@0.7 company@1.2", "a pub lick company"),
        ("moved to ten@0.8 penis@1 lah@2", "moved to Tampines@0.8 lah@2", "moved to Tampines lah"),
        # Mandarin, and in a piece mostly Malay.
        ("so nigga@0.4 one@1.2 yes", "so 那个@0.4 one@1.2 yes", "so 那个 one yes"),
        ("sire knack shit rumah", "saya nak sewa rumah", "saya nak sewa rumah"),
    ],
)
def test_the_other_readers_words_stand_for_a_rude_one(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        ("our early cock@0.8 back@1.4", "our early back@1.4", "our early … back"),
        ("our early cock back", "", "our early … back"),
        # The number, the "not" and the name beside it stay.
        ("Aisyah did not cock 12 orders", "Aisyah@0 orders@2", "Aisyah did not … 12 orders"),
        # What the other wrote there belongs to the words beside it.
        ("the site@0.4 shit@0.8 manager@1.2", "the sites@0.42 manager@1.2", "the site … manager"),
        ("the site@0.4 shit@0.8 manager@1.2", "the site@0.65 manager@1.2", "the site … manager"),
    ],
)
def test_a_gap_is_left_where_the_other_heard_nothing(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


def test_a_misheard_cant_does_not_become_can() -> None:
    assert written("I cunt@0.4 do@0.8 it", "I can@0.4 do@0.8 it") == "I … do it"
    assert written("I cunt@0.4 do@0.8 it", "I can't@0.4 do@0.8 it") == "I can't do it"


def test_what_both_heard_was_said_and_stays() -> None:
    assert written("then he said oh shit, okay", "then he said oh shit okay") == "then he said oh shit, okay"
    assert written("this shitty place", "this shit place") == "this shitty place"


def test_a_rude_word_only_the_malaysian_reader_heard_stays_out_too() -> None:
    assert written("sheep saya nak kereta", "shit saya nak kereta") == "sheep saya nak kereta"
    assert written("", "saya nak shit") == "saya nak …"


def test_what_can_be_said_innocently_is_not_on_the_list() -> None:
    innocent = (
        "Sussex Essex Cockburn Dick Lee Scunthorpe assessment sex sexual female cum condom hooker semen "
        "negros paki retardant assets analyst annual public cockpit crap damn dead die kill hell balls "
        "gay breast terrorist"
    )
    assert not RUDE & set(innocent.lower().split())
    assert written(innocent, "yes") == innocent
