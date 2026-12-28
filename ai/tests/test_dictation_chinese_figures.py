"""Chinese numbers said in words, written as figures (dictation/chinese_figures.py)."""

from __future__ import annotations

import random

import pytest

from hiringplug_ai.dictation.chinese_figures import chinese_figures, value

DIGITS = "零一二三四五六七八九"


def said(n: int) -> str:
    """The number as it is said: 1,005 is 一千零五."""
    large, thousands, rest = n // 10**8, n // 10**4 % 10**4, n % 10**4
    out = f"{small(large)}亿" if large else ""
    for part, unit in ((thousands, "万"), (rest, "")):
        if part:
            out += ("零" if out and part < 1000 else "") + small(part, first=not out) + unit
    return out


def small(n: int, *, first: bool = True) -> str:
    out, skipped = "", False
    for size, unit in ((1000, "千"), (100, "百"), (10, "十"), (1, "")):
        digit = n // size % 10
        if digit:
            out += ("零" if skipped and out else "") + DIGITS[digit] + unit
        skipped = not digit
    return out[1:] if first and out.startswith("一十") else out


def test_every_number_said_is_the_number_written() -> None:
    chosen = random.Random(1)  # noqa: S311 # not for a secret
    for n in [*range(1, 12_000), *(chosen.randrange(10**9) for _ in range(5_000))]:
        assert value(said(n)) == n, said(n)


@pytest.mark.parametrize(
    ("words", "figures"),
    [
        ("现在薪水是一万两千五百块", "现在薪水是12,500块"),
        ("他要一万五", "他要15,000"),
        ("底薪八千五", "底薪8,500"),
        ("津贴一百五", "津贴150"),
        ("一万零五百", "10,500"),
        ("一千零一", "1,001"),
        ("年薪十八万新币", "年薪18万新币"),
        ("三十万五", "305,000"),
        ("一百二十万", "120万"),
        ("一亿", "1亿"),
        ("二零一九年八月十五号开始", "2019年8月15号开始"),
        ("十二月", "12月"),
        ("两千年", "2000年"),
        ("我二十五岁", "我25岁"),
        ("电话是零一二三四五六七八九", "电话是0123456789"),
        ("花红百分之十五", "花红15%"),
        ("百分之三点五", "3.5%"),
        ("一万二点五", "12,000.5"),
        ("七十多个人", "70多个人"),
    ],
)
def test_a_number_is_written_as_a_figure(words: str, figures: str) -> None:
    assert chinese_figures(words) == figures


@pytest.mark.parametrize(
    "words",
    [
        "两个月通知",  # under ten
        "三四十岁",  # about so many
        "一两千",
        "两三百",
        "几十个人",
        "上万",
        "成千上万",
        "第一次",
        "万一他不来",  # words with a number in them
        "千万不要",
        "十分好",
        "一点也不",
        "下午三点五分",  # the time
        "三年经验",
        "一万五六",
    ],
)
def test_what_is_not_surely_one_number_stays_as_said(words: str) -> None:
    assert chinese_figures(words) == words


def test_a_number_the_recording_was_cut_in_stays_in_words() -> None:
    assert chinese_figures("一万两千", cut_end=True) == "一万两千", "五百 may be in the next one"
    assert chinese_figures("五百块", cut_start=True) == "五百块"
    assert chinese_figures("薪水一万两千块", cut_start=True, cut_end=True) == "薪水12,000块"
