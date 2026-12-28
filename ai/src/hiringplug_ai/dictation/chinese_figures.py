"""Chinese numbers said in words, written as figures: 一万两千五百块 as
12,500块, 二零一一年八月 as 2011年8月, 百分之十五 as 15%. The readers of Chinese
write them as they were said, where Whisper writes figures, and a salary is
read (and hidden from the AI) best as one. figures.py does it for English.

Only what is surely one number is changed. Left as said: numbers under ten
(两个月), about so many (三四十, 一两千, 几十, 上万), words with a number in them
(万一, 千万不要, 十分), half past three or 3.5 (三点五), and a number the
recording was cut in the middle of."""

from __future__ import annotations

import re

_DIGITS = "零〇一二两兩三四五六七八九"
_ALL = _DIGITS + "十百千万萬亿億"
DIGIT = {c: n for n, c in enumerate("零一二三四五六七八九")} | {"\u3007": 0, "两": 2, "兩": 2}
UNIT = {"十": 10, "百": 100, "千": 1000}
TEN_THOUSAND, HUNDRED_MILLION = 10**4, 10**8
_NUMBER = re.compile(
    rf"百分之(?P<percent>[{_ALL}]+)(?:点(?P<after>[{_DIGITS}]+))?"
    rf"|(?P<number>[{_ALL}]+)(?:点(?P<point>[{_DIGITS}]+))?(?=(?P<of>[月号號日年])?)"
)
# Before a number it is not one by itself: 几十, 数百, 上千, 第一百.
_ABOUT = re.compile(r"[几幾数數好多上成第]$")
_LARGE = re.compile(r"(?:(.+)[亿億])?(?:(.+)[万萬])?(.*)")
_SMALL = re.compile(
    rf"(?:[{_DIGITS}]千)?(?:[零〇]?[{_DIGITS}]百)?(?:[零〇]?[{_DIGITS}]十)?(?:[零〇]?[{_DIGITS}])?"
)
SPELT_OUT = 3  # so many digits one by one are a year, a phone number, a bus


def chinese_figures(text: str, *, cut_start: bool = False, cut_end: bool = False) -> str:
    """The text with its Chinese numbers as figures. cut_start, cut_end: the
    recording begins or ends in the middle of what was said, so a number
    there may go on."""

    def written(m: re.Match[str]) -> str:
        cut = (cut_start and m.start() == 0) or (cut_end and m.end() == len(text))
        if cut or (m["number"] and _ABOUT.search(text[: m.start()])):
            return m[0]
        if m["percent"]:
            whole = value(m["percent"])
            return m[0] if whole is None else f"{whole}{_decimals(m['after'])}%"
        return _amount(m["number"], m["point"] or "", m["of"] or "") or m[0]

    return _NUMBER.sub(written, text)


def _amount(said: str, point: str, of: str) -> str | None:
    """A number of these words, with the digits said after its point, as it is
    written before 月, 号, 日 or 年; None: left as said."""
    if len(said) >= SPELT_OUT and not point and all(c in DIGIT and c not in "两兩" for c in said):
        return "".join(str(DIGIT[c]) for c in said)
    number = value(said)
    if number is None or (len(said) == 1 and not (of == "月" and number)):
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
