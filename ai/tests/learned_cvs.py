"""Made-up CVs for the learned scorer's tests: every name, address and
number is invented. Each layout says where the candidate's own mobile and
email are; in some the fixed rules read them right, in others not (an
office line or a work address comes first)."""

from __future__ import annotations

from collections.abc import Mapping

from hiringplug_ai.contracts import (
    CvReaderExample,
    CvReaderFieldFit,
    CvReaderModel,
    CvReaderRight,
    CvReaderWeights,
    CvReaderWeightsByField,
)
from hiringplug_ai.learned.features import FEATURES, FIELDS

FIRST = ("Aiman", "Bella", "Chong", "Dinah", "Ekowi", "Farah", "Gopal", "Hanna", "Irfan", "Jiayi")
LAST = ("Rosli", "Tanah", "Weiyu", "Kamal", "Putra", "Azizi", "Rajan", "Limah", "Hakim", "Ongko")
WORK = "\nWORK EXPERIENCE\nAccounts Executive | Maju Foods Bhd | 2019 - Present\n"
# The fixed rules read the phone right in the first two, wrong in the others.
LAYOUTS = ("home_mobile", "mobile_only", "contact_hp", "tel_both")


def person(i: int) -> dict[str, str]:
    first, last = FIRST[i % 10], LAST[(i // 10) % 10]
    return {
        "name": f"{first} {last}",
        "email": f"{first.lower()}.{last.lower()}@example.com",
        "work": f"{first.lower()}@majufoods.com.my",
        "personal": f"{first.lower()}.{last.lower()}{i % 90 + 10}@gmail.com",
        "office": f"+60 3-{2000 + i % 8000:04d} {1000 + (i * 7) % 9000:04d}",
        "mobile": f"+60 1{2 + i % 7}-{100 + (i * 13) % 900:03d} {1000 + (i * 11) % 9000:04d}",
    }


def cv(i: int, layout: str, work_email_first: bool = False) -> tuple[str, CvReaderRight]:
    """CV number i in layout, and what its candidate holds: their mobile and own email."""
    p = person(i)
    email = f"{p['work']}\nPersonal: {p['personal']}" if work_email_first else p["email"]
    own = p["personal"] if work_email_first else p["email"]
    head = p["name"].upper()
    phones = {
        "home_mobile": f"{email}\nHome: {p['office']} | Mobile: {p['mobile']}",
        "mobile_only": f"Mobile: {p['mobile']}\n{email}",
        "contact_hp": f"Contact: {p['office']} ext 22\nH/P: {p['mobile']}\n{email}",
        "tel_both": f"Tel: {p['office']} (office) / {p['mobile']} (mobile)\n{email}",
    }[layout]
    return f"{head}\n{phones}\n{WORK}", CvReaderRight(fullName=p["name"], email=own, phone=p["mobile"])


def examples(n: int, start: int = 0) -> list[CvReaderExample]:
    """n made-up reviewed CVs, the layouts and work addresses mixed."""
    out = []
    for i in range(start, start + n):
        text, right = cv(i, LAYOUTS[i % len(LAYOUTS)], work_email_first=i % 3 == 0)
        out.append(CvReaderExample(group=i, text=text, fileName=None, right=right))
    return out


def model_of(fits: Mapping[str, CvReaderFieldFit | None], version: int = 1) -> CvReaderModel:
    """The weights a reading brings, as Go sends them: the fields whose fit is in use."""
    used = {
        f: CvReaderWeights(weights=fit.weights, bias=fit.bias, sureFrom=fit.sureFrom)
        for f, fit in fits.items()
        if fit is not None and fit.use and f in FIELDS
    }
    return CvReaderModel(version=version, features=FEATURES, fields=CvReaderWeightsByField(**used))
