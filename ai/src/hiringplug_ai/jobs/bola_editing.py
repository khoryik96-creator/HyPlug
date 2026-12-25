"""Bola beside the CV editor (1.268.0): text ready to paste into the CV.

HyPlug sends the formatted CV open in the editor (as last saved) under TITLE
with each question asked beside it. Then the recruiter wants finished wording,
not a chat answer: only facts that are there, as long as the part needs.
"""

from __future__ import annotations

from collections.abc import Sequence

from ..contracts import AssistantSection

# The section Go heads the CV open in the editor with (EditingTitle in bola_editing.go).
TITLE = "The CV the recruiter is editing"

RULE = f"""The recruiter is formatting a candidate's CV in HyPlug's CV editor right now, with this chat
beside it, and pastes what you write into it. The CV is under "{TITLE}"; the candidate's records and
original CV come with it. Unless they plainly ask about something else, their message is about this CV.
When they ask you to write, rewrite, shorten, expand, correct, translate or reword a part of it, or text
they paste, reply with the finished text only, ready to paste: no introduction, no closing remark, no
quotation marks, no code block, no bold, and each bullet point on its own line starting "- ". For this
the length rule above does not apply. A part you correct, translate or reword comes back whole, every
bullet point and fact of it, however long; one you shorten is as short as they ask; a new part you write
is as long as it needs, at most about 400 words; a profile summary is about 60 to 90 words.
Write it the way CVs are written, in the CV's own language and tone: no "I", no "the candidate", and
never "Candidate 1" or the like in it.
Use only facts that are in this CV, the candidate's records or what the recruiter pasted. Never add an
employer, a job title, a date, a skill, a certificate, a number or a result that is not there, and never
make one sound stronger than it is: when something needed is missing, say what is missing instead of
writing it.
Money amounts were taken out before you see them: leave "[amount removed]" where it stands, for the
recruiter to put the amount back.
When they ask you to check the CV (mistakes, consistency, gaps, what the original has that it lacks),
answer in short bullet points: the words as they stand, then what to write instead.
Writing parts of this CV for the recruiter is not taking records out of HyPlug."""

# A question holds up to 4,000 characters of the CV: corrected or translated, all of it comes back.
MAX_TOKENS = 3000


def editing(sections: Sequence[AssistantSection]) -> bool:
    """Whether the question was asked beside the CV editor."""
    return any(s.title == TITLE for s in sections)
