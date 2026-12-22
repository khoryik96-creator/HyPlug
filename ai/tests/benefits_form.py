"""The agency's benefits form as it comes with HyPlug (settings/domain.go), and a made-up answer of the
AI read into it as the job does. No AI is called."""

from __future__ import annotations

from typing import Any

from hiringplug_ai.jobs.read_benefits import reading

from .test_read_benefits import job

LABELS = {
    "annual_leave": "Annual leave",
    "other_leave": "Miscellaneous leave",
    "medical": "Medical and insurance",
    "work_mode": "Work mode",
    "working_hours": "Working hours and flexibility",
    "dental_optical": "Dental & optical",
    "fixed_bonus": "Fixed bonus",
    "performance_bonus": "Performance bonus",
    "other_bonus": "Miscellaneous bonus",
    "commission": "Commission structure",
    "special": "Special benefits",
}
STEPS = {
    "reference_check": "Reference check",
    "background_check": "Background check",
    "health_screening": "Health screening",
    "payslips": "Payslips + bonus slips",
    "identity": "NRIC/passport (expat)",
    "education": "Highest education certificate",
    "additional": "Additional process",
}
FORM = job(
    benefits=[{"key": k, "label": label} for k, label in LABELS.items()],
    preOffer=[{"key": k, "label": label} for k, label in STEPS.items()],
)


def read(text: str, values: dict[str, Any] | None = None, **answer: Any) -> dict[str, Any]:
    """What the form is filled in with when the AI answers a text with these: each item's value, or its
    entry whole (or several), beside the rest of the answer."""
    entries = []
    for key, said in (values or {}).items():
        for one in said if isinstance(said, list) else [said]:
            entries.append({"key": key, **(one if isinstance(one, dict) else {"value": one})})
    return reading({"benefits": entries, **answer}, FORM, text)


def rows(got: dict[str, Any]) -> dict[str, str]:
    """Each item filled in: its value, its grades' values, then its remarks after a bar."""
    out = {}
    for b in got["benefits"]:
        by_grade = " / ".join(f"{g['grade']}: {g['value']}" for g in b.get("byGrade") or [])
        said = b["value"] or by_grade
        out[b["key"]] = said + (f" | {b['remarks']}" if b["remarks"] else "")
    return out
