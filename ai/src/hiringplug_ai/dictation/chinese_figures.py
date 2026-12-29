"""Chinese numbers said in words, written as figures: 一万两千五百块 as
12,500块, 二零一一年八月 as 2011年8月, 百分之十五 as 15%. The readers of Chinese
write them as they were said, where Whisper writes figures, and a salary is
read (and hidden from the AI) best as one. figures.py does it for English.

Only what is surely one number is changed. Left as said: numbers under ten
(两个月, and 两月: two months, no February), about so many (三四十, 一两千, 几十,
上万), one after another (七八九月, July to September; 二零二三二零二四年, two years),
words with a number in them (万一, 千万不要, 十分, 七七八八),
half past three or 3.5 (三点五), a range whose thousands are said once (三到四万,
30,000 to 40,000), and a number the recording was cut in the middle of. A time
is an hour and its minutes, never a decimal: 十一点四十五分 is 11点45分. The number
of a weekday is not of the hour after it: 星期三十点 is Wednesday at ten. Nor is
it surely of what is counted after it: 星期五十五个人 is 55 people this week, or
15 on Friday."""

from __future__ import annotations

import re

_DIGITS = "零〇一二两兩三四五六七八九"
_ALL = _DIGITS + "十百千万萬亿億"
DIGIT = {c: n for n, c in enumerate("零一二三四五六七八九")} | {"\u3007": 0, "两": 2, "兩": 2}
UNIT = {"十": 10, "百": 100, "千": 1000}
_UNITS = re.compile("[百千万萬亿億]")
TEN_THOUSAND, HUNDRED_MILLION = 10**4, 10**8
# An hour is one by the minutes after it: 点三十, 点四十五, 点五分, 点零五分, 点一刻,
# and 点零五, but for what is measured (十二点零五倍).
_HOURS = "[个個]?(?:小时|小時|钟头|鐘頭)"
_MEASURED = rf"[{_ALL}倍块塊元米公]|{_HOURS}"
_MINUTES = rf"点(?:[{_DIGITS}]?十|[零〇]?[{_DIGITS}]分|[一三]刻|[零〇][{_DIGITS}](?!{_MEASURED}))"
# Wednesday at ten (星期三十点) is no 30, but 每周四十二点五小时 is 42.5 hours a
# week. A date after a weekday (星期二十五号: Tuesday the 15th, or the 25th this
# week) and several weekdays (星期一三五) stay as said, and so does what is
# counted after one (星期五十五个人), but for 一周三十个小时 and 每周: so many a week.
_WEEK = "(?:星期|礼拜|禮拜|[周週])"
_A_WEEK = rf"[每半几幾{_ALL}]"
_WEEKDAY = (
    rf"(?<!一[个個])(?<!一(?=[周週])){_WEEK}"
    rf"(?:[一二三四五六](?=[{_ALL}]+点(?![{_DIGITS}]+{_HOURS}))"
    rf"|[一二三四五六][{_ALL}]+(?=[月号號])|[一二三四五六]{{2,}}(?![{_ALL}点]))"
    rf"|(?<!{_A_WEEK})(?<!{_A_WEEK}[个個]){_WEEK}[一二三四五六](?![百千万萬亿億])[{_ALL}]+"
)
_NUMBER = re.compile(
    rf"(?P<weekday>{_WEEKDAY})"
    rf"|百分之(?P<percent>[{_ALL}]+)(?:点(?P<after>[{_DIGITS}]+))?"
    rf"|(?P<hour>二十[一二三四]?|十[一二三四五六七八九]?|[{_DIGITS}])(?={_MINUTES})"
    rf"|(?P<number>[{_ALL}]+)(?:点(?P<point>[{_DIGITS}]+))?(?=(?P<of>[月号號日年])?)"
)
# Before a number it is not one by itself: 几十, 数百, 上千, 第一百.
_ABOUT = re.compile(r"[几幾数數好多上成第]$")
# The first of a range whose 百, 千 or 万 is said once, after the second: 三到四万.
_SAID_ONCE = re.compile(rf"(?<![{_ALL}点])[{_DIGITS}十点]+(?:到|至|或者?)$")
_LARGE = re.compile(r"(?:(.+)[亿億])?(?:(.+)[万萬])?(.*)")
_SMALL = re.compile(
    rf"(?:[{_DIGITS}]千)?(?:[零〇]?[{_DIGITS}]百)?(?:[零〇]?[{_DIGITS}]十)?(?:[零〇]?[{_DIGITS}])?"
)
SPELT_OUT = 3  # so many digits one by one are a year, a phone number, a bus
YEAR = 4  # digits; more of them before 年 are several years, and so many before 月 several months
# But three that follow each other are about so many, or some months (三四五个人,
# 七八九月), these are days of the week, and this is "nearly all".
_NOT_SPELT_OUT = {"七七八八", "一三五", "二四六", *("一二三四五六七八九"[n : n + 3] for n in range(7))}


def chinese_figures(text: str, *, cut_start: bool = False, cut_end: bool = False) -> str:
    """The text with its Chinese numbers as figures. cut_start, cut_end: the
    recording begins or ends in the middle of what was said, so a number
    there may go on."""

    def written(m: re.Match[str]) -> str:
        before = text[: m.start()]
        cut = (cut_start and not before) or (cut_end and m.end() == len(text))
        if cut or m["weekday"] or m["number"] in _NOT_SPELT_OUT:
            return m[0]
        if m["percent"]:
            whole, about = value(m["percent"]), text[m.end() : m.end() + 1] in ("几", "幾")  # 百分之十几
            return m[0] if whole is None or about else f"{whole}{_decimals(m['after'])}%"
        if _ABOUT.search(before):
            return m[0]
        said = m["hour"] or m["number"]
        amount = _amount(said, m["point"] or "", m["of"] or "")
        if amount and amount[-1].isdigit() and _UNITS.search(said) and _SAID_ONCE.search(before):
            return m[0]
        return amount or m[0]

    return _NUMBER.sub(written, text)


def _amount(said: str, point: str, of: str) -> str | None:
    """A number of these words, with the digits said after its point, as it is
    written before 月, 号, 日 or 年; None: left as said."""
    if len(said) >= SPELT_OUT and not point and all(c in DIGIT and c not in "两兩" for c in said):
        several = of == "月" or (of == "年" and len(said) > YEAR)
        return None if several else "".join(str(DIGIT[c]) for c in said)
    number = value(said)
    if number is None or (len(said) == 1 and not (of == "月" and number and said not in "两兩")):
        return None
    if point:
        clear = said[-1] in "万萬亿億" or len(said) > 1 or len(point) > 1
        return f"{number:,}{_decimals(point)}" if clear else None
    if number >= 10 * TEN_THOUSAND and number % TEN_THOUSAND == 0:
        if number % HUNDRED_MILLION == 0:
            return f"{number // HUNDRED_MILLION}亿"
        return f"{number // TEN_THOUSAND:,}万"
    return str(number) if of == "年" else f"{number:,}"


def _decimals(said: str | None) -> str:
    return "." + "".join(str(DIGIT[c]) for c in said) if said else ""


def value(said: str) -> int | None:
    """The number these words say; None when they do not say one (两三百).
    一万五 is 15,000 and 八千五 8,500."""
    large = _LARGE.fullmatch(said)
    if large is None:
        return None
    total, last = 0, 1
    for part, size in ((large[1], HUNDRED_MILLION), (large[2], TEN_THOUSAND)):
        if part is None:
            continue
        many = _below_ten_thousand(part.lstrip("零〇") if total else part)
        if not many:
            return None
        total, last = total + many * size, size
    rest = large[3]
    if not rest:
        return total or None
    if total and DIGIT.get(rest):
        return total + DIGIT[rest] * last // 10
    more = _below_ten_thousand(rest.lstrip("零〇") if total else rest)
    return None if more is None else total + more


def _below_ten_thousand(said: str) -> int | None:
    if said in DIGIT:
        return DIGIT[said]
    if said.startswith("十"):
        said = f"一{said}"
    if not _SMALL.fullmatch(said) or not any(unit in said for unit in UNIT):
        return None
    total, last = 0, 1
    for digit, unit in re.findall(rf"([{_DIGITS}])([十百千]?)", said):
        if unit:
            last = UNIT[unit]
            total += DIGIT[digit] * last
        elif DIGIT[digit]:  # 八千五: hundreds, but 八千零五 is 8,005
            hundreds = last >= UNIT["百"] and said[-2] not in "零〇"
            total += DIGIT[digit] * (last // 10 if hundreds else 1)
    return total
