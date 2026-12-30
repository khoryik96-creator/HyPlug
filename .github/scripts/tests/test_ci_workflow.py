"""CI (.github/workflows/ci.yml) runs the backup tests as root, sharing the
runner user's Go module cache. Root must never be the one to fetch into it:
the folders it makes are root's, and every later fetch as the runner user (the
tools, the generated module) then fails with "permission denied". That happens
whenever the cache misses, such as after a go.sum change.

A program left running in the background is never started with "uv run": that
uv process holds uv's cache until the job ends, and setup-uv's clean-up, which
prunes the cache whenever it missed (after a uv.lock change), waits 5 minutes
for it and fails the job after every test passed.

A Go part that does not come from the download server (a timeout, say) comes
from its own repository instead of failing the job."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WORKFLOW = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")


def jobs() -> dict[str, list[str]]:
    """Each job's steps in order, as their text without comments."""
    body = WORKFLOW[WORKFLOW.index("\njobs:\n"):]
    found = {}
    for name, text in re.findall(r"^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)", body, re.M | re.S):
        steps = re.split(r"^      - ", text, flags=re.M)[1:]
        found[name] = ["\n".join(line for line in step.splitlines() if not line.lstrip().startswith("#")) for step in steps]
    return found


class GoAsRoot(unittest.TestCase):
    def test_root_only_uses_modules_the_runner_user_fetched(self):
        checked = 0
        for job, steps in jobs().items():
            for i, step in enumerate(steps):
                if not re.search(r"\bsudo\b.*\bgo (test|run|build|vet)\b", step):
                    continue
                checked += 1
                self.assertIn("GOPROXY=off", step, f"{job}: root may fetch no module")
                fetched = [s for s in steps[:i] if "go mod download" in s and "sudo" not in s]
                self.assertTrue(fetched, f"{job}: the runner user fetches the modules before Go runs as root")
        self.assertTrue(checked, "the backup tests run as root in some job")


class GoPartsHaveASecondSource(unittest.TestCase):
    def test_any_failed_download_is_tried_elsewhere(self):
        for_every_job = WORKFLOW[WORKFLOW.index("\nenv:\n"):WORKFLOW.index("\njobs:\n")]
        self.assertRegex(for_every_job, r'(?m)^  GOPROXY: "https://proxy\.golang\.org\|direct"$')


if __name__ == "__main__":
    unittest.main()


def background_uv_runs(step: str) -> list[str]:
    """The lines of a step that leave "uv run" running in the background."""
    return [line for line in step.splitlines() if re.search(r"\buv run\b", line) and re.search(r"&\)?\s*$", line)]


class BackgroundProgramsLeaveUvsCacheFree(unittest.TestCase):
    def test_no_step_leaves_uv_run_running(self):
        started = [step for steps in jobs().values() for step in steps if "hiringplug-ai" in step and "&" in step]
        self.assertTrue(started, "the end-to-end job starts the AI worker in the background")
        for job, steps in jobs().items():
            for step in steps:
                self.assertEqual(background_uv_runs(step), [], f"{job}: start it from ai/.venv/bin instead")

    def test_a_background_uv_run_is_caught(self):
        self.assertTrue(background_uv_runs('(cd ai && uv run hiringplug-ai > "$RUNNER_TEMP/ai.log" 2>&1 &)'))
        self.assertTrue(background_uv_runs("uv run hiringplug-ai &"))
        self.assertFalse(background_uv_runs("uv run pytest -m e2e tests/e2e"))
        self.assertFalse(background_uv_runs('(cd ai && .venv/bin/hiringplug-ai > "$RUNNER_TEMP/ai.log" 2>&1 &)'))
