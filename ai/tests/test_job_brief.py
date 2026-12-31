"""A job's brief: what the client said on the calls chosen for a job is read
beside its description, and a job without one as it always was."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest

from hiringplug_ai import job_brief
from hiringplug_ai.contracts import MatchScoreJob, MeaningReadQueryJob, TalentCandidate, TalentRankJob
from hiringplug_ai.job_brief import apart
from hiringplug_ai.jobs import match_score, talent_rank

from .test_meaning_jobs import read_query

DESCRIPTION = "Requirements\n- Full set of accounts\n- Bank reconciliations and SST returns"
BRIEF = """Job brief from calls with the client:
- Someone who has rolled out an ERP system
- Full set of accounts
- SAP, ACCA"""
SENT = """Job title: Finance Manager

Job brief from calls with the client (newest first):

[Client meeting, 29 December 2026]
Must have run an ERP rollout"""


def test_a_jobs_brief_is_read_first_then_its_description() -> None:
    got, texts = read_query(
        MeaningReadQueryJob(
            queryId="mnq_1", title="Finance Manager", body=f"{BRIEF}\n\nJob description:\n{DESCRIPTION}"
        )
    )
    assert [n.need for n in got.needs] == [
        "Someone who has rolled out an ERP system",
        "Full set of accounts",
        "SAP, ACCA",
        "Bank reconciliations and SST returns",
    ], "each once, the few-word ones too"
    assert "Job brief" not in " ".join(texts)
    assert got.understood is not None
    assert got.understood.family == "finance management"


def test_a_brief_alone_is_enough() -> None:
    got, _ = read_query(MeaningReadQueryJob(queryId="mnq_2", title="Finance Manager", body=BRIEF))
    assert [n.need for n in got.needs] == [
        "Someone who has rolled out an ERP system",
        "Full set of accounts",
        "SAP, ACCA",
    ]


def test_the_description_beside_a_brief_is_read_as_without_one() -> None:
    """No list in it: its sentences, though the brief has lines."""
    story = "You will look after the books of three companies. You report to the owner."
    alone, _ = read_query(MeaningReadQueryJob(queryId="mnq_3", title="Accountant", body=story))
    beside, _ = read_query(
        MeaningReadQueryJob(queryId="mnq_4", title="Accountant", body=f"{BRIEF}\n\nJob description:\n{story}")
    )
    assert [n.need for n in beside.needs][3:] == [n.need for n in alone.needs] != []


def test_no_more_is_read_than_of_a_description() -> None:
    lines = "\n".join(f"- Look after branch number {n}" for n in range(60))
    got, _ = read_query(
        MeaningReadQueryJob(
            queryId="mnq_5", title="Accountant", body=f"{BRIEF}\n\nJob description:\nDuties\n{lines}"
        )
    )
    assert len(got.needs) == 40
    assert got.needs[0].need == "Someone who has rolled out an ERP system"


@pytest.mark.parametrize(
    "body",
    [DESCRIPTION, "", "Job brief: a client wants an accountant.\n- Full set of accounts", f"Notes\n{BRIEF}"],
)
def test_a_job_without_a_brief_is_read_as_it_is(body: str) -> None:
    assert apart(body) == ([], body)


def score(job: str) -> str:
    return match_score.prompt(
        MatchScoreJob(matchId="mat_01k9zz0000000000000000000a", job=job, cv="Finance manager")
    )


def rank(requirements: str) -> str:
    return talent_rank.prompt(
        TalentRankJob(
            searchId="tsr_01k9zz0000000000000000000a",
            requirements=requirements,
            strict=False,
            candidates=[TalentCandidate(ref="C1", profile="Finance manager", cv="")],
        )
    )


@pytest.mark.parametrize("ask", [score, rank])
def test_the_ai_is_told_how_to_read_a_brief_only_where_there_is_one(ask: Callable[[str], str]) -> None:
    with_one = ask(SENT)
    assert job_brief.READ_IT in with_one
    assert with_one.index(job_brief.READ_IT) < with_one.index("Must have run an ERP rollout")
    for plain in ("Job title: Clerk\n\nJob description:\nFiling.", "Job brief from the client: a clerk"):
        assert "job brief as well" not in ask(plain)


def test_the_heading_is_the_contracts() -> None:
    contract = (Path(__file__).parents[2] / "contracts/modules/meaning.yaml").read_text()
    assert f'begins with the line \\"{job_brief.HEADING}:\\"' in contract
    assert f'then \\"{job_brief.DESCRIPTION.strip()}\\"' in contract
