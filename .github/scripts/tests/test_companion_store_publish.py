"""companion-store-publish.sh sends the companion's store package to the
Chrome Web Store: signs in as the service account (a JWT signed with its
key), uploads the zip, waits while the store reads it, and submits it. Run
against a stand-in for curl that plays Google; nothing leaves the machine."""

from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "companion-store-publish.sh"
RAISED = Path(__file__).resolve().parents[1] / "version-raised.sh"
API = "https://store.example.test"
TOKEN_URL = "https://token.example.test/token"
TOKEN = "ya29.invented-token"

# The stand-in for curl: records each call (its arguments, and the header file
# given with -K), and answers as Google would, by the address asked.
FAKE_CURL = r'''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
call = {"args": args}
if "-K" in args:
    call["auth"] = open(args[args.index("-K") + 1]).read()
with open(os.environ["CALLS"], "a") as f:
    f.write(json.dumps(call) + "\n")
url = next(a for a in args if a.startswith("http"))
answers = json.loads(os.environ["ANSWERS"])
for key, answer in answers.items():
    if key in url:
        if isinstance(answer, list):  # one answer per call, the last repeated
            n = sum(1 for line in open(os.environ["CALLS"]) if key in next(a for a in json.loads(line)["args"] if a.startswith("http")))
            answer = answer[min(n, len(answer)) - 1]
        if isinstance(answer, dict) and "refused" in answer:  # as curl --fail-with-body: the body, then 22
            print(json.dumps(answer["refused"]))
            sys.exit(22)
        print(json.dumps(answer))
        break
'''


def url(call: dict) -> str:
    return next(a for a in call["args"] if a.startswith("http"))


def b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class CompanionStorePublish(unittest.TestCase):
    def setUp(self) -> None:
        for tool in ("bash", "jq", "openssl"):
            self.assertIsNotNone(shutil.which(tool), f"{tool} runs the publishing script")
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        bin_dir = self.dir / "bin"
        bin_dir.mkdir()
        curl = bin_dir / "curl"
        curl.write_text(FAKE_CURL, encoding="utf-8")
        curl.chmod(0o755)
        self.path = f"{bin_dir}{os.pathsep}{os.environ['PATH']}"
        subprocess.run(["openssl", "genrsa", "-out", str(self.dir / "key.pem"), "2048"], check=True, capture_output=True)
        subprocess.run(["openssl", "rsa", "-in", str(self.dir / "key.pem"), "-pubout", "-out", str(self.dir / "pub.pem")],
                       check=True, capture_output=True)
        self.key = json.dumps({"type": "service_account", "client_email": "publisher@hyplug-store.iam.gserviceaccount.com",
                               "private_key": (self.dir / "key.pem").read_text(encoding="utf-8")})
        self.zip = self.dir / "linkedin-companion-store.zip"
        self.zip.write_bytes(b"PK\x05\x06" + bytes(18))
        self.calls_file = self.dir / "calls.jsonl"

    def run_script(self, answers: dict, **env: str) -> subprocess.CompletedProcess[str]:
        environ = {"PATH": self.path, "HOME": str(self.dir), "CALLS": str(self.calls_file), "ANSWERS": json.dumps(answers),
                   "CWS_API": API, "CWS_TOKEN_URL": TOKEN_URL, "CWS_POLL_SECONDS": "0",
                   "CWS_SERVICE_ACCOUNT_KEY": self.key, "CWS_PUBLISHER_ID": "pub-1", "CWS_ITEM_ID": "hdpdlaacbimdiahppddhdeidfnjdmdil"}
        environ.update(env)
        return subprocess.run(["bash", str(SCRIPT), str(self.zip)], env=environ, capture_output=True, text=True)

    def calls(self) -> list[dict]:
        if not self.calls_file.exists():
            return []
        return [json.loads(line) for line in self.calls_file.read_text(encoding="utf-8").splitlines()]

    GOOD = {"token": {"access_token": TOKEN}, ":upload": {"uploadState": "SUCCEEDED"}, ":publish": {"state": "PENDING_REVIEW"}}

    def test_signs_in_uploads_and_submits(self) -> None:
        result = self.run_script(self.GOOD)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        token, upload, publish = self.calls()
        # Signed in with a JWT for the store's scope, signed with the account's own key.
        self.assertEqual(url(token), TOKEN_URL)
        assertion = next(a for a in token["args"] if a.startswith("assertion=")).removeprefix("assertion=")
        header, claims, signature = assertion.split(".")
        self.assertEqual(json.loads(b64url_decode(header)), {"alg": "RS256", "typ": "JWT"})
        self.assertFalse(b64url_decode(claims).endswith(b"\n"), "the claims are the JSON alone")
        body = json.loads(b64url_decode(claims))
        self.assertEqual(body["iss"], "publisher@hyplug-store.iam.gserviceaccount.com")
        self.assertEqual(body["scope"], "https://www.googleapis.com/auth/chromewebstore")
        self.assertEqual(body["aud"], TOKEN_URL)
        self.assertEqual(body["exp"] - body["iat"], 600)
        (self.dir / "signed").write_text(f"{header}.{claims}", encoding="utf-8")
        (self.dir / "sig").write_bytes(b64url_decode(signature))
        verified = subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(self.dir / "pub.pem"), "-signature",
                                   str(self.dir / "sig"), str(self.dir / "signed")], capture_output=True, text=True)
        self.assertIn("Verified OK", verified.stdout)
        # The package to the item, then submitted, with the token from a file, never on the command line.
        self.assertEqual(url(upload), f"{API}/upload/v2/publishers/pub-1/items/hdpdlaacbimdiahppddhdeidfnjdmdil:upload")
        self.assertIn(f"@{self.zip}", upload["args"])
        self.assertEqual(url(publish), f"{API}/v2/publishers/pub-1/items/hdpdlaacbimdiahppddhdeidfnjdmdil:publish")
        for call in (upload, publish):
            self.assertEqual(call["auth"].strip(), f'header = "Authorization: Bearer {TOKEN}"')
        for call in self.calls():
            self.assertFalse(any(TOKEN in a for a in call["args"]), "the token is not in a process list")
        self.assertIn("Sent", result.stdout)

    def test_waits_while_the_store_reads_the_package(self) -> None:
        answers = {**self.GOOD, ":upload": {"uploadState": "IN_PROGRESS"},
                   ":fetchStatus": [{"lastAsyncUploadState": "IN_PROGRESS"}, {"lastAsyncUploadState": "SUCCEEDED"}]}
        result = self.run_script(answers)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual([url(c).rsplit(":", 1)[-1] for c in self.calls()[1:]], ["upload", "fetchStatus", "fetchStatus", "publish"])

    def test_a_package_the_store_refuses_is_not_submitted(self) -> None:
        answers = {**self.GOOD, ":upload": {"uploadState": "FAILED", "itemError": [{"error_detail": "The manifest is invalid."}]}}
        result = self.run_script(answers)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("The manifest is invalid.", result.stderr)
        self.assertFalse(any(url(c).endswith(":publish") for c in self.calls()))

    def test_without_the_stores_keys_it_sends_nothing(self) -> None:
        result = self.run_script(self.GOOD, CWS_SERVICE_ACCOUNT_KEY="", CWS_PUBLISHER_ID="", CWS_ITEM_ID="")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("not set up", result.stdout)
        self.assertEqual(self.calls(), [])

    def test_half_set_up_it_fails_and_names_what_is_missing(self) -> None:
        result = self.run_script(self.GOOD, CWS_PUBLISHER_ID="")
        self.assertNotEqual(result.returncode, 0, "a name mistyped must not pass as a green run")
        self.assertIn("CWS_PUBLISHER_ID", result.stderr)
        self.assertEqual(self.calls(), [])

    def test_googles_refusal_says_why(self) -> None:
        refused = {**self.GOOD, ":upload": {"refused": {"error": {"message": "The version must be higher."}}}}
        result = self.run_script(refused)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("The version must be higher.", result.stderr)
        self.assertFalse(any(url(c).endswith(":publish") for c in self.calls()))
        sign_in = {**self.GOOD, "token": {"refused": {"error": "invalid_grant", "error_description": "Invalid JWT Signature."}}}
        result = self.run_script(sign_in)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Invalid JWT Signature.", result.stderr)
        for step in (":fetchStatus", ":publish"):
            answers = {**self.GOOD, ":upload": {"uploadState": "IN_PROGRESS"},
                       ":fetchStatus": {"lastAsyncUploadState": "SUCCEEDED"}, step: {"refused": {"error": f"{step} refused"}}}
            result = self.run_script(answers)
            self.assertNotEqual(result.returncode, 0, step)
            self.assertIn(f"{step} refused", result.stderr)

    def test_a_key_that_is_not_a_service_accounts_stops_it(self) -> None:
        result = self.run_script(self.GOOD, CWS_SERVICE_ACCOUNT_KEY='{"web": {"client_id": "x"}}')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not a service account", result.stderr)
        self.assertEqual(self.calls(), [])



class VersionRaised(unittest.TestCase):
    """The store takes only a higher version: sent when raised, not when the same or lower (a bump reverted)."""

    def raised(self, before: str, now: str) -> int:
        return subprocess.run(["bash", str(RAISED), before, now], capture_output=True).returncode

    def test_only_a_higher_version_is_sent(self) -> None:
        self.assertEqual(self.raised("1.10.1", "1.10.2"), 0)
        self.assertEqual(self.raised("1.9.9", "1.10.0"), 0, "compared as versions, not as text")
        self.assertEqual(self.raised("1.10.1", "1.10.1"), 1)
        self.assertEqual(self.raised("1.10.2", "1.10.1"), 1, "a bump reverted")
        self.assertEqual(self.raised("", "1.10.1"), 2, "the version before unknown: not guessed")
        self.assertEqual(self.raised("null", "1.10.1"), 2)


if __name__ == "__main__":
    unittest.main()
