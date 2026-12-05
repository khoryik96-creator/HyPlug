"""A browser test that passed only when run again is named as flaky in a
GitHub warning (.github/scripts/e2e-flaky.py, 1.133.2)."""

import importlib.util
import io
import json
import pathlib
import tempfile
import unittest
from contextlib import redirect_stdout

ROOT = pathlib.Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("e2e_flaky", ROOT / ".github/scripts/e2e-flaky.py")
e2e_flaky = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e2e_flaky)

REPORT = {"suites": [{
    "title": "candidate-packages.spec.ts", "file": "candidate-packages.spec.ts",
    "specs": [
        {"title": "preserving salary notes", "file": "candidate-packages.spec.ts", "line": 17, "tests": [{"status": "flaky"}]},
        {"title": "a steady one", "file": "candidate-packages.spec.ts", "line": 90, "tests": [{"status": "expected"}]},
    ],
    "suites": [{"title": "accessibility", "file": "candidate-packages.spec.ts",
                "specs": [{"title": "phone", "file": "candidate-packages.spec.ts", "line": 120, "tests": [{"status": "unexpected"}]}]}],
}]}


class FlakyTests(unittest.TestCase):
    def test_names_only_tests_that_passed_when_run_again(self):
        self.assertEqual(e2e_flaky.flaky(REPORT), ["candidate-packages.spec.ts:17 › preserving salary notes"])

    def test_prints_a_github_warning_for_each(self):
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d, "report.json")
            path.write_text(json.dumps(REPORT), encoding="utf-8")
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(e2e_flaky.main(["e2e-flaky.py", str(path)]), 0)
        self.assertEqual(out.getvalue().count("::warning title=Flaky browser test::"), 1)
        self.assertIn("candidate-packages.spec.ts:17 › preserving salary notes failed once", out.getvalue())

    def test_says_nothing_without_a_report(self):
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(e2e_flaky.main(["e2e-flaky.py", "/nonexistent/report.json"]), 0)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
