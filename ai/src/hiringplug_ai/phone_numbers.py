"""A phone number, or what only looks like one? Every dash and digit in one
writing, and numbers told apart from dates, years and figures with words
between them. What a text says of how to reach a person is contact_details's.
"""

from __future__ import annotations

import re

# ---------------------------------------------------------------- one writing of every character
_HIDDEN = frozenset("\u00ad\u200b\u200c\u200d\u200e\u200f\u2060\ufeff")
_DASHES = frozenset("\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe63\uff0d")


def _plain(c: str) -> str:
    if c in _DASHES:
        return "-"
    if "\uff01" <= c <= "\uff5e":
        return chr(ord(c) - 0xFEE0)
    return " " if c in "\u00a0\u202f\u2009\u2007\u3000" else c


def folded(text: str) -> tuple[str, list[int]]:
    """The text with every dash a "-", full-width letters and digits as plain
    ones and characters nobody sees left out, and where each one came from."""
    if text.isascii():
        return text, list(range(len(text) + 1))
    out: list[str] = []
    at: list[int] = []
    for i, c in enumerate(text):
        if c not in _HIDDEN:
            out.append(_plain(c))
            at.append(i)
    return "".join(out), [*at, len(text)]


# ---------------------------------------------------------------- numbers: phone or date
# Countries by their code (E.164): one digit, two, else three.
_TWO = re.compile(r"2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]")
_THREE = re.compile(r"2[1-69]\d|3[578]\d|42[013]|5[09]\d|6[789]\d|85[02356]|88[06]|9[679]\d")
# How long a number is after its country's code, where most CVs here come from.
_LENGTHS = {
    "60": (8, 10), "65": (8, 8), "852": (8, 8), "853": (8, 8), "673": (7, 7), "62": (8, 12), "63": (8, 10),
    "66": (8, 9), "84": (9, 10), "91": (10, 10), "86": (10, 11), "886": (8, 9), "971": (8, 9), "44": (9, 11),
    "61": (9, 9), "1": (10, 10), "880": (8, 10), "94": (9, 9), "95": (7, 10), "81": (9, 10), "82": (8, 10),
}  # fmt: skip
# Written without a "0" in front at home: the number itself is all of it.
_NO_ZERO = frozenset(["65", "852", "853", "673", "1"])

SEP = r"[ \t\n().\-/·•_,:]"
YEAR = r"(?:19|20)\d{2}"
_MONTH_DAY = r"(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?"  # 201903, 20190315
_DAY_MONTH = r"(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])"  # 15032019


_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_MONTH_NAME = re.compile(
    r"(?<![a-z])(?:(jan|feb|mac|mar|apr|may|mei|jun|jul|aug|ogo|sep|oct|okt|nov|dec|dis)"
    r"(?:uary|ruary|uari|ruari|ch|il|e|y|ai|ust|t|tember|ober|ember|s)?\.?)(?![a-z])",
    re.I,
)
_MALAY = {"mac": "mar", "mei": "may", "ogo": "aug", "okt": "oct", "dis": "dec"}


def _months_as_numbers(text: str) -> str:
    """ "01/Sep 2015 to 31 Mac 2018" as "01/ 9  2015 to 31  3  2018"."""

    def number(m: re.Match[str]) -> str:
        name = m.group(1).lower()
        return f" {_MONTHS.index(_MALAY.get(name, name)) + 1} "

    return _MONTH_NAME.sub(number, text)


def digits_of(text: str) -> str:
    return re.sub(r"\D", "", text)


def is_dates(text: str) -> bool:
    """Whether the digits of a text are dates and nothing else, whatever stands
    between them: "2015 - 2019", "04-2021 to 06-2024", "15/03/2019", "201901",
    "01 Sep 2015 to 31 Mac 2018", "01.09.15 - 30.06.18"."""
    groups = re.findall(r"\d+", _months_as_numbers(text))
    if not groups or text.strip().startswith("+"):
        return False

    def is_(shape: str, *at: int) -> bool:
        kinds = {"y": YEAR, "m": r"0?[1-9]|1[0-2]", "d": r"0?[1-9]|[12]\d|3[01]", "s": r"\d{2}"}
        return at[-1] < len(groups) and all(
            re.fullmatch(kinds[k], groups[i]) for k, i in zip(shape, at, strict=True)
        )

    def reads(i: int) -> bool:
        if i == len(groups):
            return True
        one = any(
            re.fullmatch(shape, groups[i])
            for shape in (YEAR + _MONTH_DAY, _DAY_MONTH + YEAR, r"(?:0[1-9]|1[0-2])" + YEAR)
        )
        ways = (
            (is_("y", i) or one, 1),
            (is_("ym", i, i + 1) or is_("my", i, i + 1) or is_("ms", i, i + 1), 2),  # 03/2019, 03/19
            (any(is_(shape, i, i + 1, i + 2) for shape in ("ymd", "dmy", "mdy", "dms", "mds")), 3),
        )
        return any(fits and reads(i + n) for fits, n in ways)

    return reads(0)


# How long it lasted, beside the dates: "(2 years)", "| 2 yrs 1 mth", "| 6y", "(6y 3m)", "(6 to
# month contract)" once "6-month"; and at their end "(2年)", "2年3个月", never the "19年" of a year.
_LASTED = re.compile(
    r"(?<![\d/.])\d{1,2}(?:[.+]\d)?\s*\+?\s*(?:(?:-|to\b)\s*)?(?:y(?:(?:ea)?rs?)?|m(?:(?:on)?ths?)?|mos?|w(?:ee)?ks?|"
    r"days?|seasons?|sem(?:ester)?s?|terms?|tahun|thn|bulan|bln|minggu|hari|năm|tháng)(?![^\W\d_])\.?"
    r"|(?<=[(\[|,/;:~\s约約共])\d{1,2}(?:\.\d)?\s*(?:年半?(?:\s*\d{1,2}\s*[个個]?月)?|[个個]月)(?=\W*$)",
    re.I,
)
# What is left before it: "0215 to 0821 / ", "2019 to 2021 (approx".
_BEFORE_LENGTH = re.compile(
    r"[\s(\[|,;:/~\-]+(?:(?:approx\w*|about|total|ca)\b\.?|[约約共])?[\s(\[|,;:/~\-]*$", re.I
)
# A remark after them, with too few digits for a number to call: "(contract)", "(2)".
_REMARK = re.compile(r"\s*[(\[][^()\[\]\d]*(?:\d[^()\[\]\d]*){0,4}[)\]]\s*$")


def without_length(dates: str) -> str:
    """ "02/15 to 03/17 (2 years)" as "02/15 to 03/17": how long it lasted is no
    part of the dates, nor of a number. What is only a length stays as it is."""
    left = _LASTED.sub(" ", dates)
    if left != dates:
        left = _BEFORE_LENGTH.sub("", re.sub(r"[(\[][\s,+&~]*[)\]]", " ", left))
    return left if re.search(r"\d", left) else dates


_MM, _DD = r"(?:0[1-9]|1[0-2])", r"(?:0[1-9]|[12]\d|3[01])"
_BE_YEAR = r"(?:24[5-9]\d|25[0-7]\d)"  # Thailand's: 2564 is 2021
_ENDS = re.compile(
    r"\s*(?:->|=>|[-~&,;>→至到]|\b(?:(?:up )?to|and|until|till?|through|thru|hingga|sampai|s[/.]?d)\b\.?"
    r"|(?<=\s)/(?=\s))\s*"
)
_SHORT_END = re.compile(
    rf"{_MM}\d\d|\d\d{_MM}{_DD}|{_DD}{_MM}\d\d"  # 0215; 150201, 010215
    rf"|(?:b\.?\s?e\.?\s*)?(?:0?[1-9][/.]|1[0-2][/.])?{_BE_YEAR}"  # 2562, 03/2562
    r"|1[01]\d[/.](?:0?[1-9]|1[0-2])"  # Taiwan's 104/05
    r"|[fac]y\s?'?\d\d(?:/\d\d)?|present|current|now|today|date|kini|sekarang|今"  # FY18, FY18/19
)


def may_be_dates(text: str) -> bool:
    """Whether what stands where a job's or a school's dates do can be read as
    dates, in short or rare ways of writing them too: "0215 - 0317", "98/99 to
    00/01", "15.05 - 18.06" (the year first), "FY18-19", "2562 - 2564". Only
    there: in any other place such digits may be a number to call."""
    said = _REMARK.sub("", without_length(folded(text)[0]))
    if is_dates(said):
        return True
    said = re.sub(r"\s+", " ", _months_as_numbers(said)).lower().strip(" .:|")
    if re.fullmatch(r"\d{1,2} ?(?:-|to) ?\d{1,2}[ /.]+(?:0?[1-9]|1[0-2])", said):  # 12-14 March
        return True
    ends = [end for end in _ENDS.split(said) if end]

    def is_end(end: str) -> bool:
        if _SHORT_END.fullmatch(end) or is_dates(end):
            return True
        if two := re.fullmatch(r"(\d\d)[/.](\d{1,2})", end):  # 98/99, 15.05
            return int(two[2]) in (*range(1, 13), (int(two[1]) + 1) % 100)
        if re.fullmatch(rf"\d\d{_MM}", end):  # 201905 - 2106
            return bool(re.fullmatch(YEAR + _MM, ends[0]))
        return bool(re.fullmatch(r"\d\d", end) and re.match(r"[fac]y", ends[0]))  # FY18-19

    # "0812-0315-0712" is a number: a time from one to another has two ends.
    return len(ends) % 2 == 0 and bool(ends) and all(map(is_end, ends))


def _country(digits: str) -> str:
    """The country's code an international number starts with, or ""."""
    if digits[:1] in ("1", "7"):
        return digits[:1]
    if _TWO.match(digits):
        return digits[:2]
    return digits[:3] if _THREE.match(digits) else ""


def _national(code: str, rest: str) -> str:
    """What follows the country's code, without the 0 of home, when a number may be so long there."""
    rest = rest[1:] if rest.startswith("0") else rest
    low, high = _LENGTHS.get(code, (7, 12))
    return rest if code and low <= len(rest) <= high and not rest.startswith("0") and rest.strip("0") else ""


def _ends_in_years(text: str) -> bool:
    """ "+35 2019 to 2021": a figure and years, not a number to call."""
    return bool(re.search(rf"{YEAR}\s*\)?\s*(?:-|to)\s*\(?\s*{YEAR}\)?\s*$", text, re.I))


def _words_within(text: str) -> bool:
    """ "Mar 2019 to Jun 2021 (2 years)": words between its figures, so they
    are not one number. CV Studio writes the dash of a number as "to"."""
    within = re.search(r"\d.*\d", text, re.S)
    return within is not None and any(
        word.lower() not in ("to", "ext", "x", "o") for word in re.findall(r"[^\W\d_]+", _untagged(within[0]))
    )


def _untagged(text: str) -> str:
    """ "+65 (HP) 9123 4567" as "+65  9123 4567"."""
    return re.sub(r"\((?:m|h|o|hp|h/p|mobile|home|office|whats\s?app|sg|my)\)", " ", text, flags=re.I)


def number_of(text: str) -> tuple[str, bool] | None:
    """A written number as (its digits without the country and the 0 of home,
    whether home writes a 0 in front); None when the text is not a phone
    number's writing: a date, too short or long, no such country."""
    text = folded(text)[0].strip()
    digits = digits_of(text)
    if is_dates(text) or not digits.strip("0") or _words_within(text):
        return None
    if re.match(r"\(?\s?\+", text) or (digits.startswith("00") and len(digits) >= 11):
        if _ends_in_years(text):
            return None
        digits = digits.removeprefix("00")
        code = _country(digits)
        rest = _national(code, digits[len(code) :])
        return (rest, code not in _NO_ZERO) if rest else None
    if digits.startswith("0"):
        rest = digits[1:]
        return (rest, True) if 8 <= len(rest) <= 11 and not rest.startswith("0") else None
    for code in ("60", "65", "62", "63", "66", "84", "91", "86", "852", "853", "673", "886", "971"):
        rest = _national(code, digits[len(code) :]) if digits.startswith(code) and len(digits) >= 10 else ""
        if rest and (code != "65" or rest[0] in "3689") and (code != "60" or rest[0] in "13456789"):
            return rest, code not in _NO_ZERO
    # Whole as written at home: Singapore and Hong Kong, China, India, America.
    whole = r"[35689]\d{7}|1[3-9]\d{9}|[6-9]\d{9}|[2-9]\d{2}[2-9]\d{6}"
    return (digits, False) if re.fullmatch(whole, digits) else None
