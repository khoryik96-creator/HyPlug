"""GitHub's side of the Update the server button (.github/workflows/
update-server.yml): it runs only when pressed, from main, once CI passed on
that version (ci-passed.sh), and signs in to the server knowing the server's
own key (update-server-over-ssh.sh). Each failure says why in plain words.
Stand-ins play gh and ssh; nothing leaves the machine."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPTS = ROOT / ".github" / "scripts"
WORKFLOW = (ROOT / ".github" / "workflows" / "update-server.yml").read_text(encoding="utf-8")
COMMIT = "0123456789abcdef0123456789abcdef01234567"

# gh answers with RUNS for the CI runs asked about; ssh records what it was
# given, the known_hosts and key files as they are while it runs, and exits
# with SSH_EXIT.
FAKE_GH = '#!/bin/sh\necho "$*" >>"$CALLS"\n[ -z "${GH_FAILS:-}" ] || { echo "HTTP 502" >&2; exit 1; }\nprintf "%s" "$RUNS"\n'
FAKE_SSH = r'''#!/usr/bin/env python3
import json, os, stat, sys
args = sys.argv[1:]
opts = {a.split("=", 1)[0]: a.split("=", 1)[1] for a in args if "=" in a and not a.startswith("update")}
key = args[args.index("-i") + 1]
call = {"args": args, "known_hosts": open(opts["UserKnownHostsFile"]).read(), "key": open(key).read(),
        "key_mode": oct(stat.S_IMODE(os.stat(key).st_mode)), "key_file": key}
with open(os.environ["CALLS"], "a") as f:
    f.write(json.dumps(call) + "\n")
print("Getting version ... of main\nHyPlug is running at https://(your web address)")
sys.exit(int(os.environ.get("SSH_EXIT", "0")))
'''
SECRETS = {"HYPLUG_SERVER": "203.0.113.7", "HYPLUG_SERVER_KEY": "-----BEGIN OPENSSH PRIVATE KEY-----\r\nb3Blbn\r\n-----END OPENSSH PRIVATE KEY-----",
           "HYPLUG_SERVER_HOST_KEY": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIServer root@srv\n"}


class Stand_ins(unittest.TestCase):
    def setUp(self) -> None:
        for tool in ("bash", "jq"):
            self.assertIsNotNone(shutil.which(tool), f"{tool} runs the button's scripts")
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        bin_dir = self.dir / "bin"
        bin_dir.mkdir()
        for name, body in (("gh", FAKE_GH), ("ssh", FAKE_SSH)):
            (bin_dir / name).write_text(body, encoding="utf-8")
            (bin_dir / name).chmod(0o755)
        self.calls = self.dir / "calls"
        self.summary = self.dir / "summary.md"
        self.env = {"PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "HOME": str(self.dir), "CALLS": str(self.calls),
                    "GITHUB_REPOSITORY": "agency/hyplug", "GITHUB_STEP_SUMMARY": str(self.summary), "TMPDIR": str(self.dir)}

    def run_script(self, name: str, **env: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run([str(SCRIPTS / name), COMMIT], cwd=ROOT, env={**self.env, **env}, capture_output=True, text=True)

    def calls_made(self) -> list[str]:
        return self.calls.read_text(encoding="utf-8").splitlines() if self.calls.exists() else []


def runs(*states: tuple[str, str | None]) -> str:
    return json.dumps({"workflow_runs": [{"status": s, "conclusion": c} for s, c in states]})


class CiPassed(Stand_ins):
    def test_goes_on_once_ci_passed_on_that_very_commit(self):
        done = self.run_script("ci-passed.sh", RUNS=runs(("completed", "success")))
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(self.calls_made(), [f"api repos/agency/hyplug/actions/workflows/ci.yml/runs?head_sha={COMMIT}&per_page=20"])

    def test_a_passing_rerun_counts(self):
        done = self.run_script("ci-passed.sh", RUNS=runs(("completed", "failure"), ("completed", "success")))
        self.assertEqual(done.returncode, 0, done.stdout)

    def test_stops_in_plain_words_unless_ci_passed(self):
        cases = {
            "still checking": (runs(("in_progress", None), ("completed", "failure")), "CI is still checking this version"),
            "failed": (runs(("completed", "failure")), 'CI did not pass on this version::CI ended "failure" on 0123456'),
            "cancelled": (runs(("completed", "cancelled")), 'CI did not pass on this version::CI ended "cancelled"'),
            "never ran": (runs(), "CI has not run on this version"),
        }
        for case, (answer, says) in cases.items():
            with self.subTest(case=case):
                self.summary.unlink(missing_ok=True)
                done = self.run_script("ci-passed.sh", RUNS=answer)
                self.assertEqual(done.returncode, 1)
                self.assertIn(f"::error title={says}", done.stdout, "shown at the top of the run's page")
                self.assertIn("server", self.summary.read_text(encoding="utf-8"), "says the server was not touched")


    def test_says_so_when_github_does_not_answer(self):
        done = self.run_script("ci-passed.sh", GH_FAILS="1", RUNS="")
        self.assertEqual(done.returncode, 1)
        self.assertIn("::error title=Could not ask GitHub whether CI passed::", done.stdout)


class SignInAndUpdate(Stand_ins):
    def test_signs_in_knowing_the_servers_own_key_and_asks_only_for_the_update(self):
        done = self.run_script("update-server-over-ssh.sh", SSH_EXIT="0", **SECRETS)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        [call] = [json.loads(line) for line in self.calls_made()]
        args = call["args"]
        self.assertEqual(args[-2:], ["root@203.0.113.7", f"update {COMMIT}"])
        for option in ("StrictHostKeyChecking=yes", "BatchMode=yes", "IdentitiesOnly=yes", "GlobalKnownHostsFile=/dev/null"):
            self.assertIn(option, args)
        self.assertEqual(args[args.index("-p") + 1], "22")
        self.assertEqual(call["known_hosts"], "203.0.113.7 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIServer root@srv\n")
        self.assertNotIn("\r", call["key"], "a key pasted with Windows line ends still works")
        self.assertEqual(call["key_mode"], "0o600", "ssh refuses a key others can read")
        self.assertFalse(Path(call["key_file"]).exists(), "the key is gone once done")
        version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
        self.assertIn(f"### HyPlug {version} is on the server", self.summary.read_text(encoding="utf-8"))

    def test_another_port_and_sign_in_name(self):
        done = self.run_script("update-server-over-ssh.sh", HYPLUG_SERVER_USER="deploy", HYPLUG_SERVER_PORT="2222", **SECRETS)
        self.assertEqual(done.returncode, 0, done.stderr)
        [call] = [json.loads(line) for line in self.calls_made()]
        self.assertEqual(call["args"][call["args"].index("-p") + 1], "2222")
        self.assertIn("deploy@203.0.113.7", call["args"])
        self.assertTrue(call["known_hosts"].startswith("[203.0.113.7]:2222 ssh-ed25519 "))

    def test_says_what_went_wrong(self):
        cases = {"255": "Could not sign in to the server", "64": "The server refused the request", "17": "The update did not finish"}
        for code, says in cases.items():
            with self.subTest(exit=code):
                done = self.run_script("update-server-over-ssh.sh", SSH_EXIT=code, **SECRETS)
                self.assertEqual(done.returncode, int(code), "the run fails")
                self.assertIn(f"::error title={says}::", done.stdout)
                self.assertIn(says, self.summary.read_text(encoding="utf-8"))

    def test_without_the_servers_details_it_says_which_are_missing_and_signs_in_nowhere(self):
        done = self.run_script("update-server-over-ssh.sh", HYPLUG_SERVER="203.0.113.7")
        self.assertEqual(done.returncode, 1)
        self.assertIn("Missing secrets: HYPLUG_SERVER_KEY HYPLUG_SERVER_HOST_KEY", done.stdout)
        self.assertIn("github-update-setup.sh", done.stdout)
        self.assertEqual(self.calls_made(), [])


class TheWorkflow(unittest.TestCase):
    def test_runs_only_when_pressed(self):
        triggers = WORKFLOW[WORKFLOW.index("\non:\n"):WORKFLOW.index("\nconcurrency:")]
        self.assertEqual(triggers.split(), ["on:", "workflow_dispatch:"], "never by itself: no push, schedule or pull request")
        self.assertIn("group: update-server\n  cancel-in-progress: false", WORKFLOW, "one update at a time, never cut short")

    def test_main_then_ci_then_the_server(self):
        steps = re.findall(r"^      - (?:name: (.+)|uses: (.+))$", WORKFLOW, re.M)
        names = [name or uses.split("@")[0] for name, uses in steps]  # an action without its pinned version
        self.assertEqual(names, ["Only main goes to the server", "actions/checkout", "Has CI passed on this version?", "Update the server"])
        first = WORKFLOW[WORKFLOW.index("- name: Only main"):WORKFLOW.index("- uses: actions/checkout")]
        self.assertIn("if: github.ref != 'refs/heads/main'", first)
        self.assertIn("exit 1", first)
        self.assertIn('ci-passed.sh "$GITHUB_SHA"', WORKFLOW)
        self.assertIn('update-server-over-ssh.sh "$GITHUB_SHA"', WORKFLOW, "the very commit CI passed on")

    def test_the_servers_secrets_reach_only_the_last_step_and_never_a_command_line(self):
        last = WORKFLOW[WORKFLOW.index("- name: Update the server"):]
        before = WORKFLOW[:WORKFLOW.index("- name: Update the server")]
        self.assertNotIn("secrets.HYPLUG", before)
        for name in ("HYPLUG_SERVER", "HYPLUG_SERVER_KEY", "HYPLUG_SERVER_HOST_KEY"):
            self.assertIn(f"{name}: ${{{{ secrets.{name} }}}}", last)
        for line in WORKFLOW.splitlines():
            if "secrets." in line:
                self.assertRegex(line.strip(), r"^[A-Z_]+: \$\{\{ secrets\.[A-Z_]+ \}\}$", "secrets go in env only")
        self.assertIn("permissions:\n  contents: read\n  actions: read\n", WORKFLOW, "reads only")


if __name__ == "__main__":
    unittest.main()
