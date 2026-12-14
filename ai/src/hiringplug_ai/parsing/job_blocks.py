"""A job written as a labelled block, as many Malaysian CVs write it:

    ACME FOODS SDN BHD                          the employer (later ones "• NAME" or "• NAME, COUNTRY")
    Lot 12, Jalan Contoh, Taman Industri        its address, a line or two
    PO Box 1, 42000 Port Klang, Tel: +60-3-…    its phone and fax
    Position: Senior Manager, SAP
    Duration of Employment: 10 Years (October 15, 2014, to Present)

The employer is the name nearest above the address and phone lines: a
consultant placed at a client writes the client's name and address above its
own, and the one nearer the role paid them. An address, a phone, a fax or an
email is never an employer or a title, and a date range inside a long
sentence ("… for 8 consecutive years from 2015 until 2023 under …") is an
achievement or a duty, never a job.
"""

from __future__ import annotations

import re

from .dates import DateRange, find_range
from .job_parts import SHOUTED, kind
from .layout import BULLET, is_bullet
from .vocab import ROLE_RE, is_place, is_sentence

# A phone or fax with its label ("Tel: +60-3-1234 5678", "Telp: 0778-123456", "Fax. 0778-…",
# "Phone:880 2000", "Mobile- +6-012…", "HP: +6012…"), an email's label, or a line that is only an
# email address or a phone number.
_PHONE = re.compile(
    r"(?<![^\W\d_])(?:(?:tel|telp|phone|fax|faks|mobile|mob|handphone|cell(?:phone)?|whatsapp)\b\.?"
    r"(?:\s*(?:no|number)\b\.?)?\s*[:：.\-]?|(?:hp|h/p)\s*[:：\-])\s*\+?\s*\(?\d",
    re.IGNORECASE,
)
_EMAIL = re.compile(r"(?<![^\W\d_])e-?mail\s*[:：\-]|^\S+@\S+\.\w+$", re.IGNORECASE)
_BARE_PHONE = re.compile(r"^\+\s*\d[\d\s\-().]{6,}$")


def is_contact(text: str) -> bool:
    """A line with a phone, fax or email: never a job's title or employer."""
    text = text.strip()
    return bool(_PHONE.search(text) or _EMAIL.search(text) or _BARE_PHONE.match(text))


_PO_BOX = re.compile(r"\b(?:p\.?\s?o\.?\s?box|peti\s+surat|locked\s+bag|beg\s+berkunci)\b", re.IGNORECASE)
_UNIT_NO = re.compile(r"#\s?\d{1,3}-\d{1,5}\b")  # "#24-01"
# A street: "Lot 12", "Level 9", "No. 8", "Suite 5", "Block 11B", "Jalan Contoh", "Jl. Raya",
# "31 Contoh Drive".
_STREET = re.compile(
    r"\b(?:lot|unit|level|lvl|floor|flr|tingkat|aras|block|blok|suite|no)\b\.?\s*\d"
    r"|\b(?:jalan|jln|jl|lorong|lrg|persiaran|lebuh(?:raya)?|taman|tmn)\b\.?\s+[A-Z0-9]"
    r"|\b\d+[A-Za-z]?\s+(?:[A-Za-z][\w'-]*\s+){1,3}(?:drive|road|rd|street|avenue|ave|lane|boulevard|blvd|"
    r"crescent|close|way)\b",
    re.IGNORECASE,
)
_POSTCODE = re.compile(r"(?<![\d+\-])\b\d{5,6}\b(?![\d\-])")


def is_address(text: str) -> bool:
    """A street address ("Lot 12, Jalan Contoh, Taman Industri", "PO Box 1, 42000 Port Klang",
    "10 Contoh Drive, #12-01 Suite 5"): never a job's title or employer. Not a title with a level
    and its places ("Level 2 Support Engineer, Kuala Lumpur, Malaysia")."""
    if _PO_BOX.search(text) or _UNIT_NO.search(text):
        return True
    if not _STREET.search(text):
        return False
    return bool(_POSTCODE.search(text)) or (text.count(",") >= 2 and not ROLE_RE.search(text))


def contact_or_address(text: str) -> bool:
    return is_contact(text) or is_address(text)


# A word that joins a date range into a sentence: "… for 8 consecutive years from 2015 until 2023".
_JOINS_PROSE = re.compile(r"\b(?:from|since|between|during|in|for|over|of|by|through(?:out)?)\s*\(?\s*$")


def in_prose(text: str, dates: DateRange) -> bool:
    """Whether the date range is inside a long sentence (an achievement or a duty), not a job's."""
    at = text.find(dates.quote)
    return at > 0 and len(text.split()) > 14 and is_sentence(text) and bool(_JOINS_PROSE.search(text[:at]))


def job_dates(text: str) -> DateRange | None:
    """A line's date range when it can date a job: not one inside a sentence."""
    dates = find_range(text)
    return None if dates is None or in_prose(text, dates) else dates


_A_LABEL = re.compile(r"^[A-Za-z][A-Za-z /&()-]{0,30}\s*[:：]")  # "Position: …", "Duration of Employment: …"
_FORMERLY = re.compile(r"\s*\(\s*(?:previously|formerly|former|now|known)\b[^)]*\)?\s*$", re.IGNORECASE)
_TRAILING_PLACE = re.compile(r",\s*([^,]+)$")
_LOOKED_AT = 8  # lines above a job's dates, at most, to find its employer


def employer_name(text: str) -> str | None:
    """The employer a block's top line names, as written: "• CONTOH TELCO BERHAD, MALAYSIA" ->
    "CONTOH TELCO BERHAD", "CONTOH NET LIMITED (Previously known as …)" -> "CONTOH NET LIMITED".
    A name without a company word in capitals ("• PT. CONTOH NUSANTARA") or on a line of its own."""
    name = _FORMERLY.sub("", BULLET.sub("", text.strip())).strip(" ,;:|-–—·")
    while (m := _TRAILING_PLACE.search(name)) and is_place(m.group(1)):
        name = name[: m.start()].strip(" ,;:|-–—·")
    if not name or len(name.split()) > 10 or is_place(name) or is_sentence(name):
        return None
    found = kind(name)
    if found == "company":
        return name
    if found == "" and (SHOUTED.match(name) or not is_bullet(text)):
        return name
    return None


def block_employer(lines: list[str], i: int, start: int) -> str | None:
    """The employer of the labelled block whose dates are on line i: the name nearest above,
    past the block's labelled lines ("Position: …"), its address and its phone. None with no
    address or phone above: the line there may be the previous job's duty, not a block's top."""
    skipped = False
    for j in range(i - 1, max(start, i - _LOOKED_AT) - 1, -1):
        text = lines[j]
        if contact_or_address(text):
            skipped = True
        elif not _A_LABEL.match(text):
            return employer_name(text) if skipped else None
    return None
