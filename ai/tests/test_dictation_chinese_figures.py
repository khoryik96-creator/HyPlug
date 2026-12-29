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
        ("二月底", "2月底"),
        ("二零二三年到二零二四年", "2023年到2024年"),
        ("两千年", "2000年"),
        ("我二十五岁", "我25岁"),
        ("电话是零一二三四五六七八九", "电话是0123456789"),
        ("花红百分之十五", "花红15%"),
        ("百分之三点五", "3.5%"),
        ("一万二点五", "12,000.5"),
        ("七十多个人", "70多个人"),
        # A time is an hour and its minutes, never a decimal, nor one with a figure stuck to it.
        ("十二点三十分见", "12点30分见"),
        ("明天十点四十五分", "明天十点45分"),
        ("下午三点二十五", "下午三点25"),
        ("十一点四十五到十二点五十", "11点45到12点50"),
        ("十一点一刻", "11点一刻"),
        ("十二点零五分", "12点零五分"),
        ("十一点零五开会", "11点零五开会"),
        ("下周五十一点零五", "下周五11点零五"),
        ("十二点零五倍", "12.05倍"),
        ("九十二点五分", "92.5分"),  # out of a hundred
        ("津贴十二点五", "津贴12.5"),
        # The number of a weekday is not of the hour after it.
        ("星期五十二点吃饭", "星期五12点吃饭"),
        ("下周五十点四十五分", "下周五十点45分"),
        ("一周三十个小时", "一周30个小时"),
        ("每周四十五小时", "每周45小时"),
        ("一个星期三十点五小时", "一个星期30.5小时"),
        ("每周四十二点五小时", "每周42.5小时"),
        ("一星期四十四点五个小时", "一星期44.5个小时"),
        ("每星期四十四点五小時", "每星期44.5小時"),
        ("每个星期五十五块", "每个星期55块"),
        ("这周五千块", "这周5,000块"),  # no weekday: 千 is of the 五
        # A range, where each number was said whole or 万 stays beside the figure.
        ("一万到一万五", "10,000到15,000"),
        ("八千到九千", "8,000到9,000"),
        ("十五到十八万", "15到18万"),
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
        "三四五个人",
        "七八九月比较忙",
        "五六七八月都很忙",  # May to August
        "二零二三二零二四年在新加坡",  # 2023 and 2024
        "二零二四八月开始",  # August 2024
        "我两月没上班了",  # two months, not in February
        "已经七七八八了",  # nearly all done
        "三到四万",  # 30,000 to 40,000, not from three
        "大概两到三千块",
        "三到四万五",
        "三或者四千",
        "星期三十点面试",  # Wednesday at ten
        "星期二十五号",  # Tuesday the 15th, or the 25th this week
        "星期一三五在公司",
        "我一三五在公司二四六在家",
        "星期五十五个人来面试",  # 55 this week, or 15 on Friday
        "上周三十个人",
        "这个星期三十个人",
        "百分之十几",  # about so many
        "百分之二十几",
        "下午三点零五",
    ],
)
def test_what_is_not_surely_one_number_stays_as_said(words: str) -> None:
    assert chinese_figures(words) == words


def test_a_number_the_recording_was_cut_in_stays_in_words() -> None:
    assert chinese_figures("一万两千", cut_end=True) == "一万两千", "五百 may be in the next one"
    assert chinese_figures("五百块", cut_start=True) == "五百块"
    assert chinese_figures("薪水一万两千块", cut_start=True, cut_end=True) == "薪水12,000块"
