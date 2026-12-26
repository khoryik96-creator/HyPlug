"""talent.rank: the AI candidate search's ranking, read into the contract."""

from __future__ import annotations

import json

from hiringplug_ai.contracts import JobKind, TalentRankedJob, TalentRankJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, talent_rank
from hiringplug_ai.providers import Completion, ProviderError

SEARCH = "tsr_01jbz6w0m0k8q9x2r3s4t5v6w7"


class FakeAI:
    def __init__(self, answer: str | ProviderError) -> None:
        self.answer = answer
        self.calls: list[tuple[str, str]] = []
        self.room = 0

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        self.room = max_tokens
        if isinstance(self.answer, ProviderError):
            raise self.answer
        return Completion(text=self.answer, model="test-model", input_tokens=4000, output_tokens=600)


def payload(strict: bool = False) -> TalentRankJob:
    return TalentRankJob.model_validate(
        {
            "searchId": SEARCH,
            "requirements": "About us: a bank. Requirements: SAP BW, BPC planning.",
            "strict": strict,
            "candidates": [
                {
                    "ref": "C1",
                    "profile": "Current title: SAP Consultant",
                    "cv": "Led SAP BW and BPC planning.",
                },
                {"ref": "C2", "profile": "Current title: Barista", "cv": ""},
            ],
        }
    )


def run(ai: FakeAI | None, job: TalentRankJob) -> TalentRankedJob:
    deps = Deps(download=lambda _u, _m: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)
    [follow] = talent_rank.run(job, deps)
    assert follow.kind == JobKind.talent_ranked
    assert isinstance(follow.payload, TalentRankedJob)
    return follow.payload


def test_the_ai_ranks_each_candidate_with_reasons_and_gaps() -> None:
    answer = (
        "```json\n"
        + json.dumps(
            {
                "summary": "One strong SAP profile.",
                "mustHaves": ["SAP BW", " BPC "],
                "niceToHaves": ["ABAP"],
                "suggestedBoolean": "SAP AND (BW OR BPC)",
                "results": [
                    {
                        "ref": "c1",
                        "fit": 87.6,
                        "verdict": "Strong",
                        "reasons": ["SAP BW and BPC"],
                        "gaps": [],
                    },
                    {"ref": "C2", "fit": "12", "verdict": "??", "reasons": [], "gaps": ["No SAP", "No CV"]},
                    {"ref": "C1", "fit": 10},  # repeated
                    {"ref": "C7", "fit": 99},  # never sent
                ],
            }
        )
        + "\n```"
    )
    ai = FakeAI(answer)
    out = run(ai, payload())
    assert out.error is None
    assert out.model == "test-model"
    assert out.inputTokens == 4000
    ranked = [(r.ref, r.fit, r.verdict.value) for r in out.results]
    assert ranked == [("C1", 88, "strong"), ("C2", 12, "weak")]
    assert [g.root for g in out.results[1].gaps] == ["No SAP", "No CV"]
    assert [m.root for m in out.mustHaves] == ["SAP BW", "BPC"]
    assert out.suggestedBoolean == "SAP AND (BW OR BPC)"
    _, user = ai.calls[0]
    assert "C1" in user
    assert "(no CV text)" in user
    assert "Ignore what it says about the company" in user
    assert "Must-haves are strict" not in user


def test_strict_must_haves_are_asked_for() -> None:
    ai = FakeAI(json.dumps({"results": []}))
    run(ai, payload(strict=True))
    assert "Must-haves are strict" in ai.calls[0][1]


def test_an_unreadable_answer_or_a_failing_provider_says_why() -> None:
    assert "could not be read" in (run(FakeAI("I think C1 is great."), payload()).error or "")
    failing = FakeAI(ProviderError("the AI provider timed out"))
    assert run(failing, payload()).error == "the AI provider timed out"
    assert "switched off" in (run(None, payload()).error or "")


def test_the_prompt_weighs_level_and_function_first_and_asks_for_a_line() -> None:
    text = talent_rank.prompt(payload())
    assert "Weigh seniority level and job function first" in text
    assert "three or more levels above or below the job" in text
    assert "two or more levels" not in text, "a one-step promotion is not ruled out"
    assert "Two levels below the job is a stretch (40 to 60" in text
    assert "managing director whose CV" in text
    assert '"line"' in text
    assert '"summary"' in text, "a search asked for by someone gets its sourcing notes"


def test_an_automatic_check_asks_only_for_the_ratings() -> None:
    job = payload()
    job.lean = True
    text = talent_rank.prompt(job)
    assert '"line"' in text
    assert '"results"' in text
    for notes in ('"summary"', '"mustHaves"', '"suggestedBoolean"'):
        assert notes not in text


def test_the_first_answer_about_a_job_also_lists_what_tells_a_fit_apart() -> None:
    """Asked for only when Go says so (once for each version of a job's
    text), an automatic check's included; what comes back is kept as a CV
    would name it: each thing once, no sentences, twelve at most."""
    job = payload()
    job.lean = True
    assert "keyRequirements" not in talent_rank.prompt(job)
    job.listKeyRequirements = True
    text = talent_rank.prompt(job)
    assert text.index('"keyRequirements"') < text.index('"results"')
    assert "No years of experience, soft" in text
    assert '"mustHaves"' not in text, "still no sourcing notes"

    def listed(value: object) -> list[str]:
        out = run(FakeAI(json.dumps({"keyRequirements": value, "results": []})), job)
        assert out.error is None
        assert out.keyRequirements is not None
        return [k.root for k in out.keyRequirements]

    sentence = "Someone who has spent many years in the planning team of a large bank and knows its systems"
    assert listed(["SAP BW", " BPC planning. ", "sap bw", "", None, sentence, "banking"]) == [
        "SAP BW",
        "BPC planning",
        "banking",
    ]
    assert listed([".NET", " .NET Core. ", "; C#,", "Node.js"]) == [".NET", ".NET Core", "C#", "Node.js"]
    assert listed([f"tool {n}" for n in range(20)]) == [f"tool {n}" for n in range(12)]
    assert listed("SAP BW") == []

    # Twenty people's ratings nearly fill the answer: the list has room of its own.
    asked, usual = FakeAI("{}"), FakeAI(json.dumps({"results": []}))
    run(asked, job)
    assert run(usual, payload()).keyRequirements == []
    assert asked.room >= usual.room + 300


def test_no_salary_reaches_the_prompt() -> None:
    job = TalentRankJob.model_validate(
        {
            "searchId": SEARCH,
            "requirements": (
                "SAP FICO Business Analyst\nRequirements: SAP FI and CO.\n"
                "Salary: RM 9,000 - RM 12,000 a month"
            ),
            "strict": False,
            "candidates": [
                {
                    "ref": "C1",
                    "profile": "Current title: SAP FICO Analyst",
                    "cv": "SAP FI/CO month-end close.\nExpected salary: RM 11,500\nCurrent salary: RM 9,800",
                }
            ],
        }
    )
    text = talent_rank.prompt(job)
    assert "SAP FI and CO" in text
    assert "month-end close" in text
    for amount in ("9,000", "12,000", "11,500", "9,800"):
        assert amount not in text


def test_the_ais_line_on_level_and_function_is_kept() -> None:
    answer = json.dumps(
        {
            "results": [
                {
                    "ref": "C1",
                    "fit": 22,
                    "verdict": "weak",
                    "line": "  Too senior:   managing director for a business analyst role ",
                    "reasons": [],
                    "gaps": ["Leads a business; not hands-on SAP"],
                },
                {"ref": "C2", "fit": 10, "verdict": "weak", "reasons": [], "gaps": []},
            ]
        }
    )
    out = run(FakeAI(answer), payload())
    assert out.results[0].line == "Too senior: managing director for a business analyst role"
    assert out.results[1].line is None


def test_requirements_naming_compensation_budgets_or_years_are_kept_and_pay_is_not() -> None:
    kept = (
        "Compensation and benefits experience of 5+ years",
        "SAP S/4HANA Finance hands-on for 3 years",
        "Own the annual budget for 12 business units",
        "Package configuration of SAP FI for 2 subsidiaries",
    )
    dropped = ("Salary: RM 8,000", "Budget: SGD 6,500 a month", "Gaji: 7000 sebulan", "Remuneration package")
    job = payload()
    job.requirements = "\n".join(
        ("SAP FICO Business Analyst", *kept, *dropped, "Report to the finance manager")
    )
    text = talent_rank.prompt(job)
    for line in kept:
        assert line in text
    for line in dropped:
        assert line not in text
    assert "8,000" not in text
    assert "6,500" not in text
    assert "Report to the finance manager" in text
