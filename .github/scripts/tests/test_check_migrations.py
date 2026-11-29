"""`task check:migrations` (Taskfile.yml) catches an edited migration on a
push to main as well as on a branch: CI passes the commit main held before
the push as MIGRATIONS_BASE. Runs the real task in a throwaway repository."""

import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
MIGRATION = "backend/db/migrations/00001_first.sql"


class CheckMigrations(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(shutil.which("task"), "Task (taskfile.dev) runs check:migrations")
        self.dir = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        shutil.copy(ROOT / "Taskfile.yml", self.dir / "Taskfile.yml")
        self.git("init", "-q", "-b", "main")
        self.write(MIGRATION, "CREATE TABLE a (id int);\n")
        self.commit("first migration")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")  # main as pushed

    def git(self, *args):
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.test",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.test"}
        return subprocess.run(["git", *args], cwd=self.dir, env=env, check=True, capture_output=True, text=True).stdout.strip()

    def write(self, name, text):
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def check(self, base=None):
        env = {k: v for k, v in os.environ.items() if k != "MIGRATIONS_BASE"}
        if base is not None:
            env["MIGRATIONS_BASE"] = base
        return subprocess.run(["task", "check:migrations"], cwd=self.dir, env=env, capture_output=True, text=True)

    def push_to_main(self, edit):
        """A push to main: the clone's main and origin/main are the new commit."""
        before = self.git("rev-parse", "HEAD")
        edit()
        self.commit("pushed to main")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        return before

    def test_an_edited_migration_pushed_to_main_fails(self):
        before = self.push_to_main(lambda: self.write(MIGRATION, "CREATE TABLE a (id bigint);\n"))
        result = self.check(before)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(MIGRATION, result.stdout + result.stderr)
        self.assertEqual(self.check().returncode, 0, "without the base, main compares with itself")

    def test_a_new_migration_pushed_to_main_passes(self):
        before = self.push_to_main(lambda: self.write("backend/db/migrations/00002_second.sql", "SELECT 1;\n"))
        result = self.check(before)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_base_of_zeros_or_unknown_compares_with_main(self):
        self.git("checkout", "-q", "-b", "feature")
        self.write(MIGRATION, "CREATE TABLE a (id bigint);\n")
        self.commit("edited on a branch")
        for base in ("0" * 40, "1234567890abcdef1234567890abcdef12345678", ""):
            result = self.check(base)
            self.assertNotEqual(result.returncode, 0, f"base {base!r}: " + result.stdout + result.stderr)
            self.assertIn(MIGRATION, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
