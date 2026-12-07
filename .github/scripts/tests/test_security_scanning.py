"""Known security holes (ISO 27001 A.8.8): what keeps HyPlug told about them.

- Every GitHub Action from outside runs at an exact commit (a moved tag cannot
  change what runs), with its version in a comment for people and Dependabot.
- Dependabot watches every folder that has a dependency file, so a new one is
  never forgotten.
- CI also runs weekly, runs `task audit`, and scans every image it builds.
- Trivy, the scanner, runs from its official image pinned by digest.
- Every accepted hole (.trivyignore.yaml) says why, where, and until when (at
  most about 6 months), so it is looked at again.

Each check is a function that returns the problems it finds. The tests run it
on the real files and on broken copies, so a check that stopped catching
anything fails too.
"""

from __future__ import annotations

import datetime as dt
import fnmatch
import re
import subprocess
import unittest
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[3]
SHA = "11d5960a326750d5838078e36cf38b85af677262"


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


# --- Actions pinned to exact commits ---

USES = re.compile(r"^[ \t]*(?:-[ \t]+)?uses:[ \t]*(\S+)(.*)$", re.M)
PINNED = re.compile(r"[\w.-]+/[\w.-]+(?:/[\w.-]+)*@[0-9a-f]{40}|docker://\S+@sha256:[0-9a-f]{64}")
VERSION_COMMENT = re.compile(r"[ \t]+# v\d+\.\d+\.\d+\b")
# Their tags were taken over to run someone else's code (2026): never these.
BANNED = ("aquasecurity/trivy-action", "aquasecurity/setup-trivy")


def action_files(root: Path = ROOT) -> dict[str, str]:
    paths = sorted(root.glob(".github/workflows/*.y*ml")) + sorted(root.glob(".github/actions/*/action.y*ml"))
    return {str(p.relative_to(root)): p.read_text(encoding="utf-8") for p in paths}


def unpinned_actions(files: dict[str, str]) -> list[str]:
    problems = []
    for name, text in files.items():
        for ref, rest in USES.findall(text):
            if ref.startswith("./"):
                continue  # our own actions, in this repository
            if ref.split("@")[0].lower().startswith(BANNED):
                problems.append(f"{name}: {ref} must never be used (Trivy runs from .github/trivy)")
            elif not PINNED.fullmatch(ref) or not VERSION_COMMENT.match(rest):
                problems.append(f"{name}: {ref}{rest} is not pinned to a full commit with a '# vX.Y.Z' comment")
    return problems


# --- Dependabot watches every dependency file ---


def repo_files(root: Path = ROOT) -> list[str]:
    """Files in git, and new ones not ignored (a manifest about to be added counts)."""
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=root, capture_output=True, text=True, check=True,
    ).stdout
    return [f for f in out.splitlines() if (root / f).is_file()]


def needs(path: str) -> tuple[set[str], str] | None:
    """The Dependabot ecosystems that update this file, and its folder as Dependabot names it."""
    p = PurePosixPath(path)
    folder = "/" + str(p.parent) if str(p.parent) != "." else "/"
    name = p.name
    if p.parts[:2] == (".github", "workflows") and name.endswith((".yml", ".yaml")):
        return {"github-actions"}, "/"
    if p.parts[:2] == (".github", "actions") and name in ("action.yml", "action.yaml"):
        return {"github-actions"}, folder
    if name == "devcontainer.json":
        return {"devcontainers"}, "/"
    if name == "go.mod":
        return {"gomod"}, folder
    if name == "uv.lock":
        return {"uv"}, folder
    if name == "pyproject.toml":
        return {"uv", "pip"}, folder
    if name in ("package.json", "package-lock.json", "pnpm-lock.yaml"):
        return {"npm"}, folder
    if fnmatch.fnmatch(name, "requirements*.txt"):
        return {"pip"}, folder
    if re.fullmatch(r"(docker-)?compose[\w.-]*\.ya?ml", name):
        return {"docker-compose"}, folder
    if "dockerfile" in name.lower():
        return {"docker"}, folder
    return None


def dependabot_entries(text: str) -> list[tuple[str, list[str]]]:
    entries = []
    for block in re.split(r"^[ \t]*- (?=package-ecosystem:)", text, flags=re.M)[1:]:
        ecosystem = re.match(r"package-ecosystem:[ \t]*[\"']?([\w-]+)", block).group(1)
        folders = re.findall(r"^[ \t]+directory:[ \t]*[\"']?([^\"'\s#]+)", block, re.M)
        listed = re.search(r"^[ \t]+directories:[ \t]*\[(.*?)\]", block, re.M | re.S)
        if listed:
            folders += [a or b for a, b in re.findall(r"\"([^\"]+)\"|'([^']+)'", listed.group(1))]
        lines = re.search(r"^([ \t]+)directories:[ \t]*\n((?:\1[ \t]+- .*\n)+)", block, re.M)
        if lines:
            folders += re.findall(r"- [\"']?([^\"'\s#]+)", lines.group(2))
        entries.append((ecosystem, folders))
    return entries


def unwatched(files: list[str], dependabot: str, root: Path = ROOT) -> list[str]:
    entries = dependabot_entries(dependabot)
    problems = []
    for path in files:
        found = needs(path)
        if not found:
            continue
        ecosystems, folder = found
        if not any(
            ecosystem in ecosystems and any(fnmatch.fnmatchcase(folder, f.rstrip("/") or "/") for f in folders)
            for ecosystem, folders in entries
        ):
            problems.append(f"{path}: add {' or '.join(sorted(ecosystems))} for {folder} to .github/dependabot.yml")
    for ecosystem, folders in entries:
        if not folders:
            problems.append(f"{ecosystem}: an entry without a directory")
        for folder in folders:
            if not re.search(r"[*?\[]", folder) and not (root / folder.lstrip("/")).is_dir():
                problems.append(f"{ecosystem}: {folder} does not exist")
    return problems


# --- CI: weekly, `task audit`, and every image it builds scanned ---


def jobs(workflow: str) -> dict[str, list[str]]:
    """Each job's steps in order, as their text without comments."""
    body = workflow[workflow.index("\njobs:\n"):]
    found = {}
    for name, text in re.findall(r"^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)", body, re.M | re.S):
        steps = re.split(r"^      - ", text, flags=re.M)[1:]
        found[name] = ["\n".join(line for line in step.splitlines() if not line.lstrip().startswith("#")) for step in steps]
    return found


def ci_problems(workflow: str) -> list[str]:
    problems = []
    triggers = re.search(r"^on:\n((?:[ \t#].*\n|\n)*)", workflow, re.M)
    if not triggers or not re.search(r"^  schedule:\n    - cron: \"[^\"]+\"", triggers.group(1), re.M):
        problems.append("CI must also run on a schedule, to find holes published since the last change")
    group = re.search(r"^concurrency:\n(?:[ \t]+#.*\n)*[ \t]+group: (.*)$", workflow, re.M)
    if not group or not re.search(r"github\.event_name == 'schedule' && '[\w-]+' \|\| github\.ref\b", group.group(1)):
        problems.append("the weekly run needs a concurrency group of its own: it must never cancel a push's run")
    steps = {job: found for job, found in jobs(workflow).items()}
    if not any(re.search(r"\btask audit[ \t]*$", step, re.M) for found in steps.values() for step in found):
        problems.append("no job runs `task audit`")
    for job, found in steps.items():
        for i, step in enumerate(found):
            for image in re.findall(r"\bdocker build\b[^\n]*?\s-t\s+(\S+)", step):
                scan = re.compile(r"\btask audit:images --[^\n]*\s" + re.escape(image) + r"(\s|$)")
                if not any(scan.search(later) for later in found[i + 1:]):
                    problems.append(f"{job}: {image} is built but not scanned after it (task audit:images -- ... {image})")
    third = [step for found in steps.values() for step in found if "task audit:third-party" in step]
    if not any("FAIL_ON: ${{ github.event_name == 'schedule' && 'CRITICAL' || '' }}" in step for step in third):
        problems.append("the third-party images are scanned in CI, failing on a critical hole only on the weekly run")
    return problems


# --- Trivy's own image, and the Taskfile's scans ---


def trivy_image_problems(dockerfile: str) -> list[str]:
    lines = [line.strip() for line in dockerfile.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    if len(lines) == 1 and re.fullmatch(r"FROM aquasec/trivy:[\w.-]+@sha256:[0-9a-f]{64}", lines[0]):
        return []
    return [".github/trivy/Dockerfile: one line, FROM aquasec/trivy:<version>@sha256:<digest>"]


def tasks(taskfile: str) -> dict[str, str]:
    body = taskfile[taskfile.index("\ntasks:\n"):]
    return dict(re.findall(r"^  ([\w:-]+):\n(.*?)(?=^  [\w:-]+:\n|\Z)", body, re.M | re.S))


def compose_image(compose: str, service: str) -> str | None:
    """The image a compose file runs as it comes for a service (none when it is built here)."""
    block = re.search(rf"^  {re.escape(service)}:\n((?:[ \t]{{3,}}.*\n|[ \t]*\n)*)", compose, re.M)
    if not block or re.search(r"^[ \t]+build:", block.group(1), re.M):
        return None
    image = re.search(r"^[ \t]+image:[ \t]*(\S+)", block.group(1), re.M)
    return image.group(1) if image else None


def taskfile_problems(taskfile: str, root: Path = ROOT) -> list[str]:
    found, problems = tasks(taskfile), []
    if not re.search(r"task: audit:go\b.*task: audit:deps\b", found.get("audit", ""), re.S):
        problems.append("audit: runs audit:go and audit:deps")
    for name in ("audit:deps", "audit:images", "audit:third-party"):
        scans = re.findall(r"hyplug-trivy (?:fs|image)\b.*", found.get(name, ""))
        if not scans:
            problems.append(f"{name}: runs Trivy")
        for scan in scans:
            for flag in ("--ignorefile .trivyignore.yaml", "--ignore-unfixed", "--scanners vuln", "--exit-code"):
                if flag not in scan:
                    problems.append(f"{name}: {flag} on every scan")
    if "--include-dev-deps" not in found.get("audit:deps", ""):
        problems.append("audit:deps: --include-dev-deps (the build tools make what ships)")
    if "--image-src docker" not in found.get("audit:images", ""):
        problems.append("audit:images: --image-src docker (only the image built here, never one of that name online)")
    if not re.search(r"docker build\b.*\.github/trivy\b", found.get("audit:trivy", "")):
        problems.append("audit:trivy: Trivy is built from .github/trivy (its pinned image)")
    pairs = re.findall(r"image_of (deploy/\S+) ([\w-]+)", found.get("audit:third-party", ""))
    if len(pairs) < 2:
        problems.append("audit:third-party: scans the database's and Caddy's images")
    for path, service in pairs:
        compose = root / path
        if not compose.is_file() or not compose_image(compose.read_text(encoding="utf-8"), service):
            problems.append(f"audit:third-party: {path} has no service {service} running an image as it comes")
    return problems


# --- Accepted holes: why, where, and until when ---

LONGEST = dt.timedelta(days=200)


def statement(entry: str) -> str:
    found = re.search(r"^([ \t]*)statement:[ \t]*(.*)$", entry, re.M)
    if not found:
        return ""
    indent, value = len(found.group(1)), found.group(2).strip()
    if value not in ("", ">", ">-", "|", "|-"):
        return value.strip("\"'")
    lines = []
    for line in entry[found.end():].splitlines()[1:]:
        if line.strip() and len(line) - len(line.lstrip()) <= indent:
            break
        lines.append(line.strip())
    return " ".join(line for line in lines if line)


def accepted_risk_problems(text: str, today: dt.date) -> list[str]:
    entries = re.split(r"^[ \t]*- (?=id:)", text, flags=re.M)[1:]
    problems = []
    if len(entries) != len(re.findall(r"^[ \t]*(?:-[ \t]+)?id:", text, re.M)):
        problems.append("each entry starts with '- id:'")
    for entry in entries:
        hole = re.match(r"id:[ \t]*(\S+)", entry).group(1)
        if len(statement(entry)) < 20:
            problems.append(f"{hole}: say why it cannot harm HyPlug (statement)")
        if not re.search(r"^[ \t]+(paths|purls):", entry, re.M):
            problems.append(f"{hole}: say where it is (paths or purls), so it is accepted only there")
        until = re.search(r"^[ \t]+expired_at:[ \t]*[\"']?(\d{4}-\d{2}-\d{2})[\"']?[ \t]*$", entry, re.M)
        if not until:
            problems.append(f"{hole}: say until when (expired_at: YYYY-MM-DD)")
        elif dt.date.fromisoformat(until.group(1)) > today + LONGEST:
            problems.append(f"{hole}: accepted for at most about 6 months (expired_at {until.group(1)})")
    return problems


class ActionsArePinned(unittest.TestCase):
    def test_every_action_from_outside_runs_at_an_exact_commit(self):
        files = action_files()
        self.assertGreater(sum(len(USES.findall(text)) for text in files.values()), 10, "the workflows were read")
        self.assertEqual(unpinned_actions(files), [])

    def test_a_moving_tag_a_short_commit_or_a_banned_action_is_caught(self):
        good = f"      - uses: actions/checkout@{SHA} # v4.4.0\n      - uses: ./.github/actions/go-backend\n"
        self.assertEqual(unpinned_actions({"ok.yml": good}), [])
        for broken in (
            "      - uses: actions/checkout@v4\n",
            f"      - uses: actions/checkout@{SHA}\n",
            "      - uses: actions/checkout@11d5960 # v4.4.0\n",
            f"    - uses: actions/cache/restore@{SHA} # v4\n",
            f"        uses: aquasecurity/trivy-action@{SHA} # v0.35.0\n",
        ):
            self.assertTrue(unpinned_actions({"broken.yml": broken}), broken)


class DependabotWatchesEveryDependencyFile(unittest.TestCase):
    def test_every_folder_with_a_dependency_file_has_an_entry(self):
        files = repo_files()
        found = [path for path in files if needs(path)]
        for expected in ("backend/go.mod", "ai/uv.lock", "web/pnpm-lock.yaml", "deploy/docker-compose.yml", ".github/trivy/Dockerfile"):
            self.assertIn(expected, found)
        self.assertEqual(unwatched(files, read(".github/dependabot.yml")), [])

    def test_a_new_dependency_file_or_a_missing_folder_is_caught(self):
        dependabot = read(".github/dependabot.yml")
        for new in (
            "tools/new-thing/package-lock.json",
            "backend/cmd/other/go.mod",
            "deploy/extra/worker.Dockerfile",
            ".github/actions/new-step/action.yml",
            "ai/requirements-dev.txt",
        ):
            self.assertTrue(unwatched([new], dependabot), new)
        moved = dependabot.replace('"/.github/trivy"', '"/.github/nowhere"')
        self.assertNotEqual(moved, dependabot)
        self.assertEqual(len(unwatched([".github/trivy/Dockerfile"], moved)), 2, "not watched, and a folder that does not exist")


class CIFindsNewHoles(unittest.TestCase):
    def test_weekly_runs_task_audit_and_scans_every_image_it_builds(self):
        workflow = read(".github/workflows/ci.yml")
        self.assertIn("docker build", workflow)
        self.assertEqual(ci_problems(workflow), [])

    def test_a_missing_schedule_audit_or_image_scan_is_caught(self):
        workflow = read(".github/workflows/ci.yml")
        broken = {
            "no schedule": re.sub(r"  schedule:\n    - cron: .*\n", "", workflow),
            "no task audit": workflow.replace("run: task audit\n", "run: task lint\n"),
            "an image not scanned": workflow.replace(" hiringplug-backup\n", "\n"),
            "a new image": workflow.replace(
                "      - run: docker build -f deploy/backup.Dockerfile",
                "      - run: docker build -f deploy/new.Dockerfile -t hiringplug-new .\n      - run: docker build -f deploy/backup.Dockerfile",
            ),
            "the weekly run cancels a push's": workflow.replace("'schedule' && 'weekly' || github.ref", "'schedule' || github.ref"),
            "third-party always fails": workflow.replace("${{ github.event_name == 'schedule' && 'CRITICAL' || '' }}", "CRITICAL"),
        }
        for what, text in broken.items():
            self.assertNotEqual(text, workflow, f"{what}: the broken copy differs")
            self.assertTrue(ci_problems(text), what)


class TrivyRunsFromItsPinnedImage(unittest.TestCase):
    def test_one_line_pinned_by_digest(self):
        self.assertEqual(trivy_image_problems(read(".github/trivy/Dockerfile")), [])

    def test_a_tag_alone_a_bad_digest_or_more_lines_are_caught(self):
        good = read(".github/trivy/Dockerfile")
        for broken in (re.sub(r"@sha256:\w+", "", good), good.replace("@sha256:", "@sha256:0"), good + "RUN true\n", "FROM aquasec/trivy:latest\n"):
            self.assertTrue(trivy_image_problems(broken), broken)


class TheTaskfileScans(unittest.TestCase):
    def test_every_scan_counts_accepted_holes_and_reads_third_party_images_from_compose(self):
        self.assertEqual(taskfile_problems(read("Taskfile.yml")), [])
        self.assertIsNone(compose_image(read("deploy/docker-compose.yml"), "web"), "built here: scanned with audit:images")

    def test_a_scan_without_its_flags_or_a_renamed_service_is_caught(self):
        taskfile = read("Taskfile.yml")
        for old, new in (
            ("image_of deploy/docker-compose.yml postgres", "image_of deploy/docker-compose.yml database"),
            (" --include-dev-deps", ""),
            (" --image-src docker", ""),
            ("--ignorefile .trivyignore.yaml .", "."),
            ("cmds: [task: audit:go, task: audit:deps]", "cmds: [task: audit:go]"),
        ):
            self.assertIn(old, taskfile)
            self.assertTrue(taskfile_problems(taskfile.replace(old, new)), old)


class AcceptedHolesAreExplainedAndExpire(unittest.TestCase):
    GOOD = (
        "vulnerabilities:\n  - id: CVE-2025-1\n    paths: [usr/bin/x]\n    statement: >-\n"
        "      x never makes a TLS connection.\n    expired_at: 2027-03-01\n"
    )
    TODAY = dt.date(2026, 12, 1)

    def test_each_says_why_where_and_until_when(self):
        text = read(".trivyignore.yaml")
        self.assertTrue(re.search(r"^[ \t]*- id:", text, re.M), "the database image's gosu is accepted")
        self.assertEqual(accepted_risk_problems(text, dt.date.today()), [])

    def test_a_missing_reason_place_or_date_or_a_far_date_is_caught(self):
        self.assertEqual(accepted_risk_problems(self.GOOD, self.TODAY), [])
        for old, new in (
            ("expired_at: 2027-03-01", "expired_at: 2027-12-01"),
            ("    expired_at: 2027-03-01\n", ""),
            ("    paths: [usr/bin/x]\n", ""),
            ("      x never makes a TLS connection.\n", ""),
            ("  - id:", "  -  id:"),
        ):
            self.assertTrue(accepted_risk_problems(self.GOOD.replace(old, new), self.TODAY), old)


if __name__ == "__main__":
    unittest.main()
