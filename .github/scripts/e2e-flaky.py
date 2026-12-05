#!/usr/bin/env python3
"""Names the browser tests that failed once and passed when run again (1.133.2).

CI runs each failing browser test once more (playwright.config.ts: retries on
CI), keeping a trace of the failed run. A test that passed only the second
time is flaky: this prints a GitHub warning for each, naming where its trace
is, so it is seen and fixed rather than passing quietly. Reads Playwright's
JSON report (its path is the first argument); prints nothing when there is
none or nothing was flaky. Python 3 standard library only.
"""

import json
import pathlib
import sys


def flaky(report: dict) -> list[str]:
    """The flaky tests in a Playwright JSON report, as "file:line › title"."""
    found: list[str] = []

    def walk(suite: dict, path: list[str]) -> None:
        titles = path + ([suite["title"]] if suite.get("title") and not suite.get("file", "").endswith(suite["title"]) else [])
        for spec in suite.get("specs", []):
            if any(t.get("status") == "flaky" for t in spec.get("tests", [])):
                name = " › ".join(titles + [spec.get("title", "")])
                found.append(f"{spec.get('file', '')}:{spec.get('line', 0)} › {name}")
        for child in suite.get("suites", []):
            walk(child, titles)

    for suite in report.get("suites", []):
        walk(suite, [])
    return found


def main(argv: list[str]) -> int:
    path = pathlib.Path(argv[1] if len(argv) > 1 else "test-results/report.json")
    if not path.exists():
        return 0
    for test in flaky(json.loads(path.read_text(encoding="utf-8"))):
        print(f"::warning title=Flaky browser test::{test} failed once and passed when run again. "
              "Its trace is in this run's e2e-traces artifact: fix it, do not let it pass quietly.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
