"""What a fact of a client's benefits is of, by the name it starts with
(benefits_rows.py moves it to the row of the form that is its own): dental
or optical cover, a statutory contribution, annual or another leave, a sum
paid by an insurance or as an incentive, flexible hours, an allowance, the
job's pay. Pure: unit tested.
"""

from __future__ import annotations

import re

from .benefits_facts import MONEY
from .benefits_parts import label

_I = re.IGNORECASE
_DENTAL = re.compile(
    r"\b(?:dental|dentist|optical|vision|spectacles|eye\s?(?:care|wear)|pergigian|cermin mata)\b", _I
)
_COVER = re.compile(  # a cover dental or optical is only part of
    r"\b(?:outpatient|out-patient|clinics?|specialist|hospital\w*|surg\w*|life|accident|medical|"
    r"health\w*|medicine|physio\w*|maternity|GP)\b",
    _I,
)
_STAFF_COVER = re.compile(  # a cover of its own, never a condition of dental or optical
    r"\b(?:personal accident|term life|life (?:insurance|assurance)|hospitali[sz]ation (?:and|&) surgical)\b|"
    r"\b(?-i:GHS|GTL|GPA)\b",
    _I,
)
_PET = re.compile(
    r"\bpets?\b[^:;,]{0,20}\binsurance\b(?!\.\s)", _I
)  # a sentence after it may be another cover
_STATUTORY = re.compile(
    r"\b(?:EPF|KWSP|SOCSO|PERKESO|EIS|CPF|401\s?\(?k\)?|provident fund|pension|retirement)\b", _I
)
_GOES_BY = re.compile(  # "Monthly contribution by basic pay/pension": what a scale goes by is not what it is
    r"\b(?:by|based on|according to|depending on|per|of|from)\b.*", _I
)
_ANNUAL_NAME = (
    r"(?:annual\s+(?:leave|vacation)|vacation(?:\s+(?:leave|time|days))?|paid\s+time\s+off|PTO|"
    r"cuti\s+(?:tahunan|rehat))\b"
)
_ANNUAL = re.compile(rf"(?:paid\s+)?{_ANNUAL_NAME}", _I)
_OF_ANNUAL = re.compile(rf"\b{_ANNUAL_NAME}", _I)
_ACCOUNT = re.compile(
    r"\b(?:spending account|flexi\w*[- ]\w*[- ]?(?:benefits?|dollars?|points?|account)|wallet)\b", _I
)
_OTHER_LEAVE = re.compile(  # "Holiday entitlement: 25 days" is annual leave: only public holidays are other
    r"(?:paid\s+|unpaid\s+)?(?:unpaid|sick|medical|hospitali[sz]ation|maternity|paternity|parental|childcare|"
    r"marriage|compassionate|bereavement|birthday|study|exam|sabbatical|volunteer|replacement|"
    r"public\s+holidays?|holidays?\s+gazetted|gazetted\s+holidays?)\b",
    _I,
)
_PAID_ILL = re.compile(  # money for days ill, from an insurance: a cover, no leave
    r"\b(?:sick(?:ness)?|hospital\w*|accident\w*)\s+(?:leave\s+)?(?:benefits?|allowance|cash|income)\b|"
    r"\belaun\s+(?:peng)?hospital\w*",
    _I,
)
_INSURER = re.compile(r"\b(?:takaful|insurers?|insurance|insured|policy(?:/certificate)?\s+no)\b", _I)
_INCENTIVE = re.compile(r"\b(?:incentives?|insentif|cash (?:awards?|gifts?))\b", _I)
_FLEXI = re.compile(
    r"\W*(?:flexi(?:ble)?[- ]?(?:working\s+)?(?:hours?|time|schedules?)|staggered hours|"
    r"waktu\s+(?:kerja\s+)?(?:anjal|fleksi\w*))\b",
    _I,
)
_MODE = re.compile(r"\b(?:hybrid|remote\w*|home|wfh|office|on-?site|tele\w+)\b", _I)
_ALLOWANCE = re.compile(
    r"\b(?:(?:mobile|hand)?\s?phone|mobile|language|mandarin|cantonese|japanese|korean|dialect|meals?|food|"
    r"transport\w*|travel\w*|petrol|fuel|parking|internet|housing|relocation|laptop|uniform|car)\b"
    r"[^:;]{0,30}\b(?:allowance|subsid\w*|claims?|reimburs\w*|incentive|bills?)\b|"
    r"^(?:(?:mobile|hand)\s?phone|phone)\b|\belaun\s+(?:telefon|makan|perjalanan|bahasa)\b",
    _I,
)
_OF_HOURS = re.compile(
    r"\b(?:overtime|OT|shifts?|nights?|syif|rest days?|off days?|holidays?|stand-?by|on[- ]call|weekends?|"
    r"double|triple|allowances?|claims?|meals?)\b",
    _I,
)
_PAY = re.compile(r"\b(?:pay|paid|salary|salaries|wages?|earn\w*|basic|gaji)\b", _I)
_JOB_PAY = re.compile(  # said as such, wherever it was written: "Pay averages RM 900 a week"
    r"(?:pay averages|average (?:(?:weekly|monthly) )?(?:pay|salary)|basic (?:pay|salary)|salary|"
    r"gaji (?:pokok|asas))\b"
    r"(?! (?:supplement|advance|loan|continu|deduct))",
    _I,
)
_MINIMUM_PAY = re.compile(r"\bminimum (?:pay|wages?|salary)\b|\bgaji minimum\b", _I)
_HEAD = 60  # how far into a fact its name stands


def name_of(part: str) -> str:
    """What a fact says it is of: its label, without what stands in brackets, or its first words."""
    return re.sub(r"\([^()]*\)", " ", label(part) or part[:_HEAD])


def dental(part: str) -> bool:
    return bool(_DENTAL.search(name_of(part))) and not _COVER.search(name_of(part))


def staff_cover(part: str) -> bool:
    """A life, accident or hospital cover, with no word of teeth or eyes beside it."""
    return bool(_STAFF_COVER.search(part)) and not _DENTAL.search(part)


def for_pets(part: str) -> bool:
    """Insurance for a pet: a perk, no cover of the employee."""
    return bool(_PET.search(name_of(part)))


def statutory(part: str) -> bool:
    name = label(part) or part[:_HEAD]  # with its brackets: "Provident fund (EPF)", "401(k)"
    return bool(_STATUTORY.search(_GOES_BY.sub("", name))) and not _COVER.search(part)


def annual(part: str) -> bool:
    return bool(_ANNUAL.match(part))


def other_leave(part: str) -> bool:
    """Another leave; a condition of annual leave ("Public holidays within annual leave ...") is not."""
    return bool(_OTHER_LEAVE.match(part)) and not _OF_ANNUAL.search(part)


def account(part: str) -> bool:
    """A yearly sum to spend on several things, dental and optical among them."""
    return bool(_ACCOUNT.search(label(part) or ""))


def paid_by_cover(part: str) -> bool:
    """A sum an insurance pays for days ill or in hospital, or the insurance itself; never the days."""
    if MONEY.search(part) and _PAID_ILL.search(name_of(part)):
        return True
    return bool(_INSURER.search(name_of(part))) and not _OTHER_LEAVE.match(part)


def incentive(part: str) -> bool:
    """A cash incentive for a holiday or a long service, no days off."""
    return bool(_INCENTIVE.search(name_of(part))) and bool(MONEY.search(part))


def flexible_hours(part: str) -> bool:
    return bool(_FLEXI.match(part)) and not _MODE.search(part)


def allowance(part: str) -> bool:
    """An allowance that is no part of the working hours: a phone, a language, meals, travel."""
    return bool(_ALLOWANCE.search(name_of(part))) and not re.search(
        r"\b(?:shift|night|overtime|OT|stand-?by|on[- ]call)\b", name_of(part), _I
    )


def job_pay(part: str) -> bool:
    """The job's pay by its name, no benefit in any row."""
    return bool(_JOB_PAY.match(part) and MONEY.search(part))


def pay(part: str) -> bool:
    """The job's pay ("Average RM 900 a week, paid by bank transfer"), no rate for longer hours."""
    paid = _MINIMUM_PAY.search(part) or (MONEY.search(part) and _PAY.search(part))
    return bool(paid) and not _OF_HOURS.search(part)
