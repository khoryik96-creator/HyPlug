"""CI (.github/workflows/ci.yml) runs the backup tests as root, sharing the
runner user's Go module cache. Root must never be the one to fetch into it:
the folders it makes are root's, and every later fetch as the runner user (the
tools, the generated module) then fails with "permission denied". That happens
whenever the cache misses, such as after a go.sum change."""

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


if __name__ == "__main__":
    unittest.main()
