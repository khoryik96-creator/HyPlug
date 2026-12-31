"""A job's brief (1.308.0): what the client said of the job on the calls a
recruiter chose for it. Go puts it before the job's description, under a
heading of its own (backend/internal/modules/matching/brief.go), in the text
a CV is compared with as in the one read by meaning; the contracts name the
heading (tests on both sides keep it the same). A job without a brief is read
as it always was."""

from __future__ import annotations

HEADING = "Job brief from calls with the client"
DESCRIPTION = "\n\nJob description:\n"

# Added to a question about a job that has one.
READ_IT = """

The job's text holds a job brief as well: what the client told the agency about this job on calls, the
newest call first. It counts as much as the description, and where the two differ it is the newer word.
Leave out what it says of other jobs and of the client's arrangements with the agency."""


def read_it(job_text: str) -> str:
    """What a question about this job adds: how to read its brief, or nothing."""
    return READ_IT if f"\n{HEADING}" in f"\n{job_text}" else ""


def apart(body: str) -> tuple[list[str], str]:
    """A job as it is read by meaning: what its brief asks for, a line each,
    and its description."""
    if not body.startswith(f"{HEADING}:\n"):
        return [], body
    brief, _, description = body.partition(DESCRIPTION)
    lines = [line.removeprefix("- ").strip() for line in brief.split("\n")[1:]]
    return [line for line in lines if line], description
