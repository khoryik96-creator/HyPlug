"""A job title only the file name gives. Recruiters and candidates often
name a CV "Resume-Arjun_Example_Sybase_DB_Architect.pdf" while the CV itself
lists its jobs by employer and dates alone. When no job in the CV has a
title, the current one takes the file name's: its words after the name,
"Resume", "CV" and the like, as long as they name a role.

The server keeps such a title only when its quote is in the file name, read
the same way (file_name_words): the extension off, "_", "-", ".", "," and brackets as spaces.
"""

from __future__ import annotations

import re

from .vocab import ROLE_RE

_EXTENSION = re.compile(r"\.[A-Za-z0-9]{1,5}$")
_SPLIT = re.compile(r"[\s_.,()\[\]\-]+")
_NOISE = re.compile(
    r"^(?:resume|résumé|cv|curriculum|vitae|biodata|profile|updated?|final|latest|new|copy|my|v\d+|\d+)$",
    re.IGNORECASE,
)
# Joining words: inside a title ("Head of Sales"), never at its ends ("CV for SAP Lead").
_JOINING = re.compile(r"^(?:of|for|and|&|in|at|the|to)$", re.IGNORECASE)


def file_name_words(file_name: str | None) -> str:
    """The file name as words: "Resume-Arjun_Example_Sybase_DB_Architect.pdf" is
    "Resume Arjun Example Sybase DB Architect". Pure: unit tested."""
    return " ".join(w for w in _SPLIT.split(_EXTENSION.sub("", file_name or "")) if w)


def title_from_file_name(file_name: str | None, full_name: str | None) -> str | None:
    """The longest run of the file name's words that are neither the
    candidate's name nor words like "Resume", when it names a role ("Sybase
    DB Architect"); None otherwise. Pure: unit tested."""
    name = {w.lower() for w in re.findall(r"[^\W\d_]+", full_name or "")}
    runs: list[list[str]] = [[]]
    for word in file_name_words(file_name).split():
        if _NOISE.match(word) or word.lower() in name:
            runs.append([])
        else:
            runs[-1].append(word)
    for run in runs:
        while run and _JOINING.match(run[0]):
            run.pop(0)
        while run and _JOINING.match(run[-1]):
            run.pop()
    best = max(runs, key=len)
    title = " ".join(best)
    if not 1 <= len(best) <= 8 or len(title) > 100 or not ROLE_RE.search(title):
        return None
    return title
