"""What is listened for on a call, of the names its page knows
(dictation/names_list.py): each as people say it, and never an everyday word."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.names_list import MOST, known, listened_for


@pytest.mark.parametrize(
    ("name", "said"),
    [
        # Whole, without the father's part's "binti", and the parts of it said alone.
        (
            "Nurul Ain binti Hassan",
            ["Nurul Ain binti Hassan", "Nurul Ain Hassan", "Nurul Ain", "Ain Hassan", "Nurul", "Hassan"],
        ),
        ("Ravi Kumar a/l Subra", ["Ravi Kumar Subra", "Ravi Kumar", "Kumar Subra", "Ravi", "Kumar", "Subra"]),
        # Three letters alone sound like many a word: "Lim" is found beside Dana.
        ("Dana Lim", ["Dana Lim", "Dana"]),
        ("Lim, Dana", ["Dana"]),
        ("Dato' Hafiz Ismail", ["Hafiz Ismail", "Hafiz", "Ismail"]),
        ("Encik Arif", ["Arif"]),
        # The name beside the name.
        ("Lim Mei Ling (Dana)", ["Lim Mei Ling", "Lim Mei", "Mei Ling", "Ling", "Dana"]),
        ("Goh Wei Han @ Marcus Goh", ["Goh Wei Han", "Goh Wei", "Wei Han", "Marcus Goh", "Marcus"]),
        # Firms and schools: what the law adds is not said, and a word all of
        # them have, or an everyday one, is not theirs.
        ("Northwind Trading Sdn. Bhd.", ["Northwind Trading", "Northwind"]),
        ("Bluewater Logistics (M) Sdn Bhd", ["Bluewater Logistics", "Bluewater"]),
        ("Agensi Pekerjaan Bintang Sdn Bhd", ["Agensi Pekerjaan Bintang", "Pekerjaan Bintang", "Bintang"]),
        ("Harmoni Health", ["Harmoni Health"]),
        ("Maju Foods Bhd", ["Maju Foods"]),
        ("Universiti Contoh", ["Universiti Contoh"]),
        # An "and" is said for the mark, and what a firm is nobody says.
        ("Bluewater & Northwind", ["Bluewater & Northwind", "Bluewater", "Northwind"]),
        ("Bluewater & Co", ["Bluewater"]),
        ("Bluewater and Co", ["Bluewater"]),
        # Nor is a land, or the people of it: "Malay" is said on every other call.
        ("Universiti Malaya", ["Universiti Malaya"]),
        ("Northwind Europe Sdn Bhd", ["Northwind Europe", "Northwind"]),
        # A town is a name: the page gives where someone lives.
        ("Batu Pahat, Johor", ["Batu Pahat", "Pahat", "Johor"]),
        # Written as they are said without any help: words, letters, figures.
        ("First Choice Services", []),
        ("Sales Manager", []),
        ("CIMB", []),
        ("7-Eleven Malaysia", []),
        ("Jo", []),
        ("\u674e\u5c0f\u660e", []),
        # The name in Chinese beside it is not what the English reader writes.
        ("Mei Tan \u9648\u7f8e", ["Mei Tan"]),
        ("Dana Lim -", ["Dana Lim", "Dana"]),
        ("", []),
    ],
)
def test_a_name_is_listened_for_as_people_say_it(name: str, said: list[str]) -> None:
    assert listened_for([name]) == said


def test_each_is_listened_for_once_and_no_more_than_there_is_time_for() -> None:
    assert listened_for(["Dana Lim", "dana  LIM", "D\u00e1na Lim", "Dana"]) == ["Dana Lim", "Dana"]
    letters = "bcdfghjklmnprstvwz"
    many = [f"{a}a{b}u{c}a Zulkifli" for a in letters for b in letters for c in "nrs"]
    assert len(listened_for(many)) == MOST


def test_everyday_words_and_places_are_known_and_a_name_is_not() -> None:
    for words in ("Malay", "in Hong Kong,", "Petaling Jaya", "blue water", "saya rasa", "sing", "Europe."):
        assert known(words), words
    for words in ("Dana Lim", "Hong", "Keong", "new rule Aisyah", "Northwind", "", "\u6211"):
        assert not known(words), words
