"""calls-stay-fast.sh (`task test:calls`; AGENTS.md, rule 15) reads recorded
calls with this version beside the one before it: what main holds or, for a
push to main, what main held before the push. Run in a throwaway repository
with a stand-in for uv; the readers themselves are ai/tests/calls."""

from __future__ import annotations

import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ".github/scripts/calls-stay-fast.sh"
# uv says where it was called and how; asked to run the test, what it was told
# of the version before, and what is there.
FAKE_UV = """#!/bin/sh
echo "$PWD: uv $*" >>"$SAID"
case "$*" in
  *parakeet_folder*) echo "$MODELS" ;;
  *"pytest -m calls"*)
    echo "before: $HP_TEST_CALLS_BEFORE" >>"$SAID"
    if [ -d "$HP_TEST_CALLS_BEFORE" ]; then
      echo "reads with: $(cat "$HP_TEST_CALLS_BEFORE/ai/reader.py")" >>"$SAID"
      (cd "$HP_TEST_CALLS_BEFORE/ai/.models/parakeet-v2" && find . -type f | sort | tr '\\n' ' ') >>"$SAID"
    fi
    exit "${SLOWER:-0}" ;;
esac
"""


class CallsStayFast(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        self.repo, self.said = self.dir / "repo", self.dir / "said"
        self.models = self.dir / "models"
        (self.models / "malaysian").mkdir(parents=True)
        for name in ("encoder.onnx", "LICENCE.txt", "malaysian/encoder.onnx", "malaysian/LICENCE.txt"):
            (self.models / name).write_text(name, encoding="utf-8")
        uv = self.dir / "bin" / "uv"
        uv.parent.mkdir()
        uv.write_text(FAKE_UV, encoding="utf-8")
        uv.chmod(uv.stat().st_mode | stat.S_IXUSR)
        self.write("VERSION", "1.0.0\n")
        self.write("ai/reader.py", "the first")
        self.write("web/page.ts", "a page")
        (self.repo / SCRIPT).parent.mkdir(parents=True)
        shutil.copy(ROOT / SCRIPT, self.repo / SCRIPT)
        self.git("init", "-q", "-b", "main")
        self.first = self.commit("1.0.0")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")

    def git(self, *args):
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.test",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.test"}
        return subprocess.run(["git", *args], cwd=self.repo, env=env, check=True, capture_output=True, text=True).stdout.strip()

    def write(self, name, text):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def run_it(self, **env):
        self.said.write_text("", encoding="utf-8")
        temporary = self.dir / "tmp"
        temporary.mkdir(exist_ok=True)
        done = subprocess.run(
            [str(self.repo / SCRIPT)], capture_output=True, text=True, timeout=60,
            env={"PATH": f"{self.dir / 'bin'}:{os.environ['PATH']}", "HOME": os.environ["HOME"], "TMPDIR": str(temporary),
                 "SAID": str(self.said), "MODELS": str(self.models), **env})
        self.assertEqual(list(temporary.iterdir()), [], "the version before is taken away again")
        self.assertEqual(len(self.git("worktree", "list").splitlines()), 1)
        return done.returncode, done.stdout + done.stderr, self.said.read_text(encoding="utf-8")

    def test_a_change_of_the_readers_is_read_beside_what_main_holds(self):
        self.write("ai/reader.py", "the second")
        self.commit("1.0.1")
        code, out, said = self.run_it()
        self.assertEqual(code, 0, out)
        self.assertIn("Bringing 1.0.0", out)
        self.assertIn("reads with: the first", said)
        self.assertIn("./encoder.onnx", said, "its models beside it")
        self.assertIn("./malaysian/encoder.onnx", said)
        self.assertNotIn("LICENCE.txt", said, "written anew, or it would be this version's file")
        self.assertRegex(said, r"before/ai: uv sync --frozen", "with its own libraries")
        self.assertRegex(said, r"before/ai: uv run --frozen python -m hiringplug_ai\.dictation\.fetch_parakeet \S+/parakeet-v2")
        self.assertEqual((self.models / "LICENCE.txt").read_text(encoding="utf-8"), "LICENCE.txt")

    def test_one_that_is_slower_fails(self):
        self.write("ai/reader.py", "a slower one")
        self.commit("1.0.1")
        self.assertEqual(self.run_it(SLOWER="1")[0], 1)

    def test_what_the_queue_does_counts_too(self):
        self.write("backend/db/migrations/00002.sql", "SELECT 1;")
        self.commit("1.0.1")
        self.assertIn("reads with: the first", self.run_it()[2])

    def test_a_change_of_something_else_is_held_to_the_limits_alone(self):
        self.write("web/page.ts", "another page")
        self.commit("1.0.1")
        code, out, said = self.run_it()
        self.assertEqual(code, 0, out)
        self.assertIn("before: nothing changed", said)
        self.assertNotIn("uv sync", said)
        self.assertEqual(self.run_it(SLOWER="1")[0], 1, "and fails over them")

    def test_a_push_to_main_is_read_beside_what_main_held_before(self):
        self.write("ai/reader.py", "the second")
        self.commit("1.0.1")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.assertIn("before: nothing changed", self.run_it()[2], "against itself it could not be slower")
        self.assertIn("reads with: the first", self.run_it(CALLS_BASE=self.first)[2])
        for unknown in ("0" * 40, "1" * 40):  # the first push of a branch; one that is not here
            self.assertIn("before: nothing changed", self.run_it(CALLS_BASE=unknown)[2])

    def test_ci_runs_it_on_every_push(self):
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        job = ci[ci.index("\n  calls:\n"):ci.index("\n  web:\n")]
        self.assertIn("name: Recorded calls stay fast\n", job)
        self.assertIn("run: task test:calls\n", job)
        self.assertIn("CALLS_BASE: ${{ github.event_name == 'push'", job)
        self.assertNotIn("continue-on-error", job)
        self.assertNotRegex(job, r"(?m)^    if:", "whatever the change is")
        self.assertIn(f"cmds: [{SCRIPT}]", (ROOT / "Taskfile.yml").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
