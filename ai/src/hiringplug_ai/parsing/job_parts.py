"""What a job line holds besides its title and employer: a client or customer
served, a team or its size, an aside, a career break, "Promoted to" before a
title, the areas or department a role covers ("Payment, Cards", "Senior
Manager - Operations"). Kept apart from what the work-history reader
(experience.py) takes for the employer.
"""

from __future__ import annotations

import re

from .vocab import INSTITUTION_RE, LEGAL_SUFFIX_RE, QUALIFICATION_RE, ROLE_RE

# Neither an employer nor a title: a client or customer served, a team or its
# size, vendors, a career break, or a bracketed aside ("(Solutioned from KL Hub)").
_NOT_A_JOB_PART = re.compile(
    r"^(?:\(|(?:clients?|customers?|vendors?)\s*[:：]|(?:sabbatical|career\s+break)\b|"
    r"team\s*(?:[:\[(]|size|of\b)|project\s*(?:[:\[(]|name\b)|(?:management|department|division|unit)\s*,|"
    r"(?:earlier|previous|other|past|prior)\s+(?:roles?|positions?|experience|employment)\s*$)",
    re.IGNORECASE,
)
_ACCOUNT_PREFIX = re.compile(r"^(?:clients?|customers?|vendors?)\b", re.I)
_TEAM_SIZE = re.compile(r"\s*[·|•,-]?\s*\bteam\s*(?:size)?\s*:?\s*[\[(]?\s*\d+\s*[\])]?\s*$", re.IGNORECASE)
_SHOUTED = re.compile(r"^(?=.*[A-Z]{2})[A-Z0-9&.,()'/ -]+$")  # "IBM GDC MALAYSIA": an employer's name
_PROMOTED = re.compile(r"^(?:promoted|appointed|transferred|elevated)\s+(?:to|as)\s+", re.IGNORECASE)


# Words of the areas a role covers ("Payment, Cards, Digital Product").
SCOPE_WORD = re.compile(
    r"\b(?:payments?|cards?|digital|products?|users?|orders?|customers?|services?|sales|marketing|operations|"
    r"finance|risk|compliance|data|platforms?|growth|partnerships?|retail|corporate|wealth|lending|loans?|"
    r"deposits?|treasury|technology|engineering|analytics|merchants?|checkout|onboarding|fraud|apps?|"
    r"web|mobile|infrastructure|security|logistics|supply chain|procurement|hr|talent|brand|content|"
    r"ecommerce|e-commerce|consumer|enterprise|sme|b2b|b2c)\b",
    re.IGNORECASE,
)
_FUNCTION = re.compile(r"it|admin(?:istration)?|legal|accounts?|audit|tax|strategy|quality|research", re.I)


def department(segment: str) -> bool:
    """A department or function named after a title ("Senior Manager - Operations",
    "- HR", "- Risk & Compliance"): part of the title, never the employer."""
    words = [w for w in segment.split() if w.lower() not in ("&", "and")]
    return 0 < len(words) <= 2 and all(SCOPE_WORD.fullmatch(w) or _FUNCTION.fullmatch(w) for w in words)


def tidied(
    title: str | None, company: str | None, lt: str | None, lc: str | None
) -> tuple[str | None, str | None]:
    """A job's title and employer without what is neither (a client, a team,
    an aside; lt and lc came labelled), "Promoted to" off the title, and a
    name in capitals taken for the employer."""
    if title and (
        _NOT_A_JOB_PART.match(title)
        or (title != lt and _ACCOUNT_PREFIX.match(title) and not ROLE_RE.search(title))
    ):
        title = None
    if company and (_NOT_A_JOB_PART.match(company) or (company != lc and _ACCOUNT_PREFIX.match(company))):
        company = None
    if title:
        # "Promoted to X · Team:[4]" -> X
        title = _TEAM_SIZE.sub("", _PROMOTED.sub("", title)).strip() or None
    if title and company is None and not ROLE_RE.search(title) and _SHOUTED.match(title):
        title, company = None, title  # "IBM GDC MALAYSIA | Mar 2018 - May 2021": a name, not a role
    return title, company


def is_school(title: str | None, company: str | None) -> bool:
    text = f"{title or ''} {company or ''}"
    return bool(INSTITUTION_RE.search(text) or QUALIFICATION_RE.search(text)) and not (
        ROLE_RE.search(text) or LEGAL_SUFFIX_RE.search(text)
    )
