"""The currencies pay is written in, as the server reads them
(backend/internal/platform/currencies, whose test keeps this list the same),
and the pattern of an amount beside one: what a job says of pay is kept from
the AI."""

from __future__ import annotations

import re

CODES = [
    "MYR", "SGD", "USD", "IDR", "THB", "PHP", "VND", "INR", "CNY", "HKD", "AUD", "GBP", "EUR", "JPY",
    "CHF", "AED", "ARS", "BDT", "BHD", "BND", "BRL", "CAD", "CLP", "COP", "CZK", "DKK", "EGP", "FJD",
    "GHS", "HUF", "ILS", "ISK", "JOD", "KES", "KHR", "KRW", "KWD", "KZT", "LAK", "LKR", "MAD", "MMK",
    "MNT", "MOP", "MUR", "MVR", "MXN", "NGN", "NOK", "NPR", "NZD", "OMR", "PEN", "PGK", "PKR", "PLN",
    "QAR", "RON", "RUB", "SAR", "SEK", "TRY", "TWD", "UAH", "UZS", "XOF", "ZAR",
]  # fmt: skip

# Abbreviations written as a code is, then the signs. A letter before "$" is part of it ("S$", "HK$").
SHORT = ["RM", "RMB", "NTD", "Rs", "Rp", "SFr", "Dhs", "Dh", "KSh"]
SIGNS = [
    "$", "€", "£", "¥", "₩", "₹", "₱", "฿", "₫", "₺", "៛", "₭", "₪", "৳", "₸", "₮", "₴", "₽", "₦", "GH₵",
    "zł", "Kč",
]  # fmt: skip

# What it is called, whichever country's; an s may follow. A name that is another word needs its country.
NAMES = [
    "ringgit", "dollar", "euro", "pound", "sterling", "franc", "yen", "yuan", "renminbi", "rupee",
    "rupiah", "baht", "peso", "dong", "đồng", "dirham", "riyal", "rial", "dinar", "lira", "krona",
    "krone", "kroner", "kronor", "króna", "zloty", "złoty", "koruna", "czech crown", "forint",
    "romanian leu", "romanian lei", "hryvnia", "ruble", "rouble", "rand", "taka", "kyat", "kip", "riel",
    "pataca", "rufiyaa", "tenge", "uzbek som", "uzbekistani som", "tugrik", "togrog", "naira", "shilling",
    "cedi", "shekel", "brazilian real", "brazilian reais", "peruvian sol", "papua new guinean kina",
    "png kina", "won",
]  # fmt: skip
# Names that are other words as well: money only after a large amount.
_WORDS = ["pound", "won", "kip"]

_PER = (
    r"(?:a|an|per|each|every|/)\s*(?:month|mth|mo|year|yr|annum|week|day|hour|hr)\b"
    r"|monthly|yearly|annually|daily"
)
_LARGE = r"(?:\d{1,3}(?:[.,]\d{3})+\b|\d+(?:\.\d+)?\s?(?:k|mil|million|thousand)\b)"
# Not a year on its own ("CAD 2024"); a round one is pay, and one paid by the month.
_NO_YEAR = rf"(?!(?:19|20)(?:\d[1-9]|[1-9]0)\b(?!\s?(?:{_PER})))"
_FIGURE = rf"(?:{_LARGE}|{_NO_YEAR}\d{{3,}}\b)"  # three figures or more


def _any(words: list[str]) -> str:
    return "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True))


# BHD ends a company's name ("Contoh Sdn Bhd 2019") and "try" is a word: only where they can be money.
_CODES = _any([c for c in CODES if c not in ("TRY", "BHD")] + [s for s in SHORT if s != "Rs"])
_NAMES = _any([n for n in NAMES if n not in _WORDS])

# An amount beside its currency, before or after it; for a pattern that ignores case.
AMOUNT = (
    rf"(?:(?<![a-z])(?:{_CODES})\s?{_FIGURE}"
    rf"|(?<![a-z])rs\.?\s?(?:{_LARGE}|\d{{4,}}\b|\d{{3}}\s(?:{_PER}))"  # not a cable: "RS232"
    rf"|(?:{_any(SIGNS)})\s?\d"
    rf"|(?:^|[:;,(/=\u2013\u2014-]\s*|\b(?:to|of|at|is|and|or|from|around|about)\s+)bhd\s?{_FIGURE}"
    rf"|(?<![a-z])try\s?(?:\d{{2,3}},\d{{3}}|\d{{5,}})\b"
    rf"|(?<![\d.,]){_FIGURE}\s?(?:(?:{_CODES}|bhd|try)(?![a-z])(?!\s?\d)|{_any(SIGNS)})"
    rf"|(?<![\d.,]){_FIGURE}\s?(?:(?:new|south|hong|united|sri)\s)?(?:[a-z]+\s)?(?:{_NAMES})s?\b"
    rf"|(?<![\d.,])(?:{_LARGE}|{_NO_YEAR}\d{{4,}}|\d{{3}}(?=\s?(?:[a-z]+\s)?[a-z]+\s(?:{_PER})))\s?"
    rf"(?:[a-z]+\s)?(?:{_any(_WORDS)})s?\b)"
)

# A currency on its own, as in a table's heading ("Salary (CHF)").
# "$" is in it once: twice, a row of them ("$$$$$$") would be read in thousands of ways.
CURRENCY = (
    rf"(?:(?:{_any(CODES + SHORT)})\b|(?:us|s|hk|a|au|nt|nz|c|ca|r|b|mop|mx|fj)?\$"
    rf"|{_any([s for s in SIGNS if s != '$'])})"
)
# The marks between words, but a currency's own sign.
MARKS = rf"[^\w{''.join(sorted({c for s in SIGNS for c in s if not c.isalnum()}))}]"
