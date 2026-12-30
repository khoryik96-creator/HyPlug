"""The server's side of the Update the server button: update-server.sh goes to
a given commit of main exactly; update-from-github.sh (what the button's key
runs, whatever it asks) accepts only "update <commit>" and prints without the
web address; github-update-setup.sh lets in a key that can do nothing else.
Run in throwaway git repositories, with stand-ins for docker and curl."""

from __future__ import annotations

import os
import shutil
import signal
import stat
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DOMAIN = "app.contoh-agency.example"
SCRIPTS = ("update-server.sh", "update-from-github.sh", "github-update-setup.sh", "env-value.sh")

# docker records how it was called, and fails a step when asked to
# (DOCKER_FAILS=build fails "docker compose ... build"); curl answers that
# HyPlug is up. An AI worker runs when AI_RUNNING names its image, and the
# update's build of it is AI_BUILT. DOCKER_SLOW=stop takes a while to stop
# it (the worker finishing the call it reads). The reader of recorded calls,
# old_1, runs when SPEECH_RUNNING names its image; asked for two, new_1 is
# there too (LEFT_OVER: another from an update cut off). Each says how it is
# (OLD_STATE, NEW_STATE; UP_STATE after the restart), who reads in it
# (OLD_READS, NEW_READS; UP_READS), its database password (OLD_LOGIN,
# NEW_LOGIN) and another setting of the new one (NEW_SETS; UP_SETS).
FAKE_DOCKER = """#!/bin/sh
echo "docker $*" >>"$CALLS"
gone() { grep -qE "^docker rm (-f )?$1\\$" "$CALLS"; }
restarted() { grep -q -e "up -d --remove-orphans" "$CALLS"; }
case " $* " in
  *" ps -a -q speech "*)
    [ -z "${LEFT_OVER:-}" ] || gone left_1 || echo left_1
    [ -z "${SPEECH_RUNNING:-}" ] || gone old_1 || echo old_1
    if grep -q -e "--scale speech=2" "$CALLS" && [ -z "${NOT_MADE:-}" ]; then gone new_1 || echo new_1; fi
    exit 0 ;;
  *" ps -a -q ") [ -z "${PARTS:-}" ] || echo "$PARTS"; exit 0 ;;
  *"com.docker.compose.service"*" part_api "*) echo "  api: running since 2026-12-29T20:00:41Z, started again 3 times"; exit 0 ;;
  *"com.docker.compose.service"*" part_gone "*) echo "No such object: part_gone" >&2; exit 1 ;;
  *" inspect -f {{.State.Status}} "*)
    if restarted; then echo "${UP_STATE-running healthy}"; exit 0; fi ;;
  *" cat /tmp/speech-ready "*) if [ -n "${UP_READS:-}" ] && restarted; then echo "$UP_READS"; exit 0; fi ;;
  *" inspect -f {{range .Config.Env}}"*) if [ -n "${UP_SETS:-}" ] && restarted; then echo "$UP_SETS"; exit 0; fi ;;
esac
case " $* " in
  *" inspect -f {{.State.Status}} "*" old_1 "*) echo "${OLD_STATE-running healthy}"; exit 0 ;;
  *" inspect -f {{.State.Status}} "*" new_1 "*) echo "${NEW_STATE-running healthy}"; exit 0 ;;
  *" inspect -f {{.State.Status}} "*" left_1 "*) echo "$LEFT_OVER"; exit 0 ;;
  *" inspect -f {{range .Config.Env}}"*" old_1 "*) printf 'PATH=/bin\nHP_AI_DATABASE_URL=%s\n' "${OLD_LOGIN:-}"; exit 0 ;;
  *" inspect -f {{range .Config.Env}}"*" new_1 "*)
    printf 'PATH=/bin\nHP_AI_DATABASE_URL=%s\n%s\n' "${NEW_LOGIN:-}" "${NEW_SETS:-HP_AI_DICTATION_PARAKEET=on}"; exit 0 ;;
  *" exec old_1 cat /tmp/speech-ready "*) echo "${OLD_READS:-parakeet}"; exit 0 ;;
  *" logs --tail 15 old_1 "*) printf '{"msg": "why it ends"}\n{"msg": "recording read", "dictation_id": "dic_1"}\n'; exit 0 ;;
  *" exec new_1 cat /tmp/speech-ready "*) echo "${NEW_READS:-parakeet}"; exit 0 ;;
  *" inspect -f {{.Image}} old_1 "*) echo "$SPEECH_RUNNING"; exit 0 ;;
  *" inspect -f {{.Config.Image}} old_1 "*) echo deploy-speech; exit 0 ;;
  *" image inspect -f {{.Id}} deploy-speech "*) echo "${SPEECH_BUILT:-}"; exit 0 ;;
  *" inspect -f {{index .Config.Labels "*" old_1 "*) echo "${OLD_SETTINGS:-}"; exit 0 ;;
  *" config --hash speech "*) [ -z "${NEW_SETTINGS:-}" ] || echo "speech $NEW_SETTINGS"; exit 0 ;;
  *" ps -q ai-worker "*) [ -z "${AI_RUNNING:-}" ] || echo c0ffee; exit 0 ;;
  *" inspect -f {{.Image}} c0ffee "*) echo "$AI_RUNNING"; exit 0 ;;
  *" inspect -f {{.Config.Image}} c0ffee "*) echo deploy-ai-worker; exit 0 ;;
  *" image inspect -f {{.Id}} deploy-ai-worker "*) echo "${AI_BUILT:-}"; exit 0 ;;
esac
case " $* " in *" build "*) echo "build notes left out: ${BUILDX_NO_DEFAULT_ATTESTATIONS:-no}" >>"$CALLS.builds" ;; esac
case " $* " in *" ${DOCKER_SLOW:-none} "*) sleep 2 ;; esac
[ -n "${DOCKER_FAILS:-}" ] || exit 0
case " $* " in *" $DOCKER_FAILS "*) echo "$DOCKER_FAILS failed" >&2; exit 17 ;; esac
"""
FAKE_CURL = '#!/bin/sh\nexit 0\n'
COMPOSE = "docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml "
# Fresh base images and third-party images first, then the restart (the
# first update, then weekly or when asked).
UPDATE_STEPS = ["build --pull", "pull --ignore-buildable", "up -d --remove-orphans"]
# Other updates: built on the images here, so what did not change is not
# rebuilt or restarted (the AI worker, reading a recorded call).
ROUTINE_STEPS = ["build", "up -d --remove-orphans"]
# After a restart, the images it replaced are removed (only those no longer named or used).
PRUNE = "docker image prune -f"
# What the update asks Docker without changing anything (is the AI worker's image new?).
QUERIES = (COMPOSE + "ps -q ai-worker", COMPOSE + "ps -a -q", COMPOSE + "config --hash speech",
           "docker inspect ", "docker image inspect ", "docker exec ", "docker logs ")
# The new reader of recorded calls started beside the one that reads.
BESIDE = "up -d --no-deps --no-recreate --scale speech=2 speech"


GIT_ENV = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.test", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@example.test", "GIT_CONFIG_GLOBAL": "/dev/null"}


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True,
                          env={**os.environ, **GIT_ENV}).stdout.strip()


class Server(unittest.TestCase):
    """origin (main: c1, c2, c3; another branch: c4) and the server's
    checkout, on main at c1 with its deploy/.env."""

    def setUp(self) -> None:
        for tool in ("git", "sh", "sed", "ssh-keygen"):
            self.assertIsNotNone(shutil.which(tool), f"{tool} is needed on the server")
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        bin_dir = self.dir / "bin"
        bin_dir.mkdir()
        for name, body in (("docker", FAKE_DOCKER), ("curl", FAKE_CURL)):
            (bin_dir / name).write_text(body, encoding="utf-8")
            (bin_dir / name).chmod(0o755)
        self.calls = self.dir / "calls"
        self.bin = bin_dir
        self.memory(8.0)
        self.env = {"PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "HOME": str(self.dir / "home"), "CALLS": str(self.calls),
                    "MEMINFO": str(self.dir / "meminfo"), **GIT_ENV}
        (self.dir / "home").mkdir()

        origin = self.dir / "origin.git"
        git(self.dir, "init", "-q", "--bare", "-b", "main", str(origin))
        work = self.dir / "work"
        git(self.dir, "clone", "-q", str(origin), str(work))
        (work / "deploy").mkdir()
        for name in SCRIPTS:
            shutil.copy(ROOT / "deploy" / name, work / "deploy" / name)
        self.commits = {}
        for n in (1, 2, 3):
            (work / "VERSION").write_text(f"1.{n}.0\n", encoding="utf-8")
            git(work, "add", "-A")
            git(work, "commit", "-q", "-m", f"c{n}")
            self.commits[n] = git(work, "rev-parse", "HEAD")
            if n == 1:
                git(work, "push", "-q", "origin", "main")
                self.server = self.dir / "srv"
                git(self.dir, "clone", "-q", str(origin), str(self.server))
        git(work, "push", "-q", "origin", "main")
        git(work, "checkout", "-q", "-b", "other")
        (work / "VERSION").write_text("9.9.9\n", encoding="utf-8")
        git(work, "commit", "-q", "-am", "c4")
        self.commits[4] = git(work, "rev-parse", "HEAD")
        git(work, "push", "-q", "origin", "other")
        (self.server / "deploy" / ".env").write_text(f"HP_DOMAIN={DOMAIN}\n", encoding="utf-8")

    def memory(self, gb: float) -> None:
        """The memory the server has free, as Linux says it."""
        (self.dir / "meminfo").write_text(f"MemTotal: {32 << 20} kB\nMemAvailable:   {int(gb * (1 << 20))} kB\n", encoding="utf-8")

    def head(self) -> str:
        return git(self.server, "rev-parse", "HEAD")

    def docker_calls(self) -> str:
        return self.calls.read_text(encoding="utf-8") if self.calls.exists() else ""

    def compose_steps(self) -> list[str]:
        """What each docker call asked Docker Compose to do, in order (the
        clean-up after a restart, checked on its own, left out), and which
        reader of recorded calls was stopped or taken away."""
        calls = [call for call in self.docker_calls().splitlines() if call != PRUNE and not call.startswith(QUERIES)]
        for call in calls:
            if not call.startswith(("docker stop ", "docker rm ")):
                self.assertTrue(call.startswith(COMPOSE), f"{call}: the server's two compose files, every time")
        return [call.removeprefix(COMPOSE).removeprefix("docker ") for call in calls]

    def button(self, request: str, **env: str) -> subprocess.CompletedProcess[str]:
        """What the server runs when the button's key signs in asking request."""
        return subprocess.run(["sh", str(self.server / "deploy" / "update-from-github.sh")], cwd=self.env["HOME"],
                              env={**self.env, "SSH_ORIGINAL_COMMAND": request, **env}, capture_output=True, text=True)


class UpdateToACommit(Server):
    def test_the_update_says_how_the_parts_ran_before_it_replaces_them(self):
        # People could not sign in, the update mended it, and with the old
        # containers went every trace of why.
        done = self.button(f"update {self.commits[2]}", PARTS="part_gone\npart_api")
        self.assertEqual(done.returncode, 0, f"one it cannot read never stops the update: {done.stdout}{done.stderr}")
        self.assertRegex(done.stdout, r"This server last started 20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ")
        said = done.stdout.index("api: running since 2026-12-29T20:00:41Z, started again 3 times")
        self.assertLess(said, done.stdout.index("Building"), "before anything is built or restarted")

    def test_the_button_updates_to_the_commit_ci_passed_not_beyond(self):
        done = self.button(f"update {self.commits[2]}")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(self.head(), self.commits[2], "the version CI passed on, though main has moved on since")
        self.assertEqual(self.compose_steps(), UPDATE_STEPS)
        self.assertIn("HyPlug 1.2.0 is running.", done.stdout)
        self.assertIn("HyPlug is running at https://(your web address)", done.stdout)
        self.assertNotIn(DOMAIN, done.stdout + done.stderr, "the run's output is public")

    def test_a_commit_that_is_not_on_main_changes_nothing(self):
        done = self.button(f"update {self.commits[4]}")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("is not a commit of main: nothing changed", done.stdout)
        self.assertEqual(self.head(), self.commits[1])
        self.assertEqual(self.docker_calls(), "", "nothing rebuilt")

    def test_a_server_set_back_on_purpose_stays_where_it_is(self):
        git(self.server, "checkout", "-q", "--detach", self.commits[1])
        done = self.button(f"update {self.commits[3]}")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("The server is not on main", done.stdout)
        self.assertEqual(self.head(), self.commits[1])
        self.assertEqual(self.docker_calls(), "")

    def test_an_update_fetches_fresh_images_before_restarting(self):
        # The base images' and the database's and HTTPS front's security
        # fixes come with every update: built with --pull, the images used as
        # they are pulled, and only then the restart.
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, env=self.env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.compose_steps(), UPDATE_STEPS)
        out = done.stdout
        self.assertLess(out.index("Building"), out.index("Getting the newest database and HTTPS front images"))
        self.assertLess(out.index("Getting the newest database"), out.index("Restarting"))
        # The images it replaced are removed once it restarted, so updates do not fill the disk.
        self.assertEqual([c for c in self.docker_calls().splitlines() if not c.startswith(QUERIES)][-1], PRUNE)

    def update(self, *args: str, **env: str) -> list[str]:
        """Runs an update by hand; the compose steps it took."""
        self.calls.unlink(missing_ok=True)
        done = subprocess.run(["sh", "deploy/update-server.sh", *args], cwd=self.server, env={**self.env, **env},
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.out = done.stdout
        return self.compose_steps()

    def test_a_changed_ai_worker_is_stopped_on_its_own_before_the_restart(self):
        # "up" stops every changed container before it starts any: the AI
        # worker finishing the call it reads there kept the app down for
        # minutes. Stopped first, on its own, the app goes on serving.
        self.update()
        changed = self.update(AI_RUNNING="sha256:old", AI_BUILT="sha256:new")
        self.assertEqual(changed, ["build", "stop ai-worker", "up -d --remove-orphans"])
        self.assertLess(self.out.index("HyPlug keeps running"), self.out.index("Restarting what changed"))
        self.assertEqual(self.update(AI_RUNNING="sha256:same", AI_BUILT="sha256:same"), ROUTINE_STEPS,
                         "left as it was, it keeps reading the call")
        self.assertEqual(self.update(AI_RUNNING="sha256:old"), ROUTINE_STEPS, "Docker says nothing: up as before")
        self.assertEqual(self.update(), ROUTINE_STEPS, "none running: up starts it")

    def test_images_are_built_without_notes_that_give_unchanged_ones_a_new_id(self):
        # Docker's note of when it built an image is part of the image's id:
        # with it, an AI worker nobody changed looked new at every update.
        self.update(AI_RUNNING="sha256:same", AI_BUILT="sha256:same")   # the first one, on fresh base images
        self.update(AI_RUNNING="sha256:same", AI_BUILT="sha256:same")
        self.assertEqual(Path(f"{self.calls}.builds").read_text(encoding="utf-8").splitlines(), ["build notes left out: 1"] * 2)

    CHANGED = {"AI_RUNNING": "sha256:old", "AI_BUILT": "sha256:new"}
    READER = {"SPEECH_RUNNING": "sha256:old", "SPEECH_BUILT": "sha256:new"}
    SWAP = [BESIDE, "stop old_1", "rm old_1"]

    def refused(self, **env: str) -> str:
        """An update that ends before anything restarts; what it said."""
        self.calls.unlink(missing_ok=True)
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, env={**self.env, **env},
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("nothing was restarted, HyPlug goes on as it was", done.stderr)
        return done.stderr

    def test_a_new_reader_of_calls_reads_before_the_old_one_stops(self):
        # Replaced by "up", nobody reads until the new one has checked and
        # loaded its models: twenty people's calls wait.
        self.update()
        self.assertEqual(self.update(**self.READER), ["build", *self.SWAP, "up -d --remove-orphans"])
        self.assertLess(self.out.index("beside the one that reads"), self.out.index("Letting the old one finish"))
        self.assertEqual(self.update(**self.READER, **self.CHANGED),
                         ["build", *self.SWAP, "stop ai-worker", "up -d --remove-orphans"], "before anything else stops")
        # Left as it was, it goes on reading; other settings make a new container too.
        same = {"SPEECH_RUNNING": "sha256:same", "SPEECH_BUILT": "sha256:same", "OLD_SETTINGS": "aa11"}
        self.assertEqual(self.update(**same, NEW_SETTINGS="aa11"), ROUTINE_STEPS)
        self.assertEqual(self.update(**same, NEW_SETTINGS="bb22"), ["build", *self.SWAP, "up -d --remove-orphans"])
        self.assertEqual(self.update(**same), ROUTINE_STEPS, "Compose says nothing: up as before")
        self.assertEqual(self.update(**self.READER, OLD_STATE="running starting"), ROUTINE_STEPS,
                         "one that does not read has nothing to go on with: up replaces it")
        # Fast reading turned off by the owner: that new one is as asked for.
        for off in ("HP_AI_DICTATION_PARAKEET=off", "HP_AI_DICTATION_PARAKEET=OFF ", "HP_AI_DICTATION_MODEL=small"):
            self.assertEqual(self.update(**self.READER, NEW_READS="off", NEW_SETS=off),
                             ["build", *self.SWAP, "up -d --remove-orphans"], off)
        self.assertEqual(self.update(**self.READER, OLD_READS="whisper", NEW_READS="whisper"),
                         ["build", *self.SWAP, "up -d --remove-orphans"], "a server where it never read right")

    def test_a_new_reader_of_calls_that_does_not_read_right_restarts_nothing(self):
        self.update()
        self.slept()
        self.assertIn("did not get ready", self.refused(**self.READER, **self.CHANGED, NEW_STATE="running starting"))
        self.assertEqual(self.compose_steps(), ["build", BESIDE, "rm -f new_1"], "taken away again, the old one left reading")
        self.assertIn("docker logs --tail 15 new_1", self.docker_calls(), "why, in the run's output")
        self.assertEqual(self.slept(), 300, "five minutes to get ready")
        self.assertIn("reads wrong on this server", self.refused(**self.READER, NEW_READS="whisper"))
        self.assertEqual(self.compose_steps(), ["build", BESIDE, "rm -f new_1"])
        # An image made without the fast readers: every call would wait for Whisper.
        for kept in ("HP_AI_DICTATION_PARAKEET=on", "HP_AI_DICTATION_MODEL=turbo"):
            self.assertIn("came without the fast readers", self.refused(**self.READER, NEW_READS="off", NEW_SETS=kept))
            self.assertEqual(self.compose_steps(), ["build", BESIDE, "rm -f new_1"])
        self.assertIn("did not get ready", self.refused(**self.READER, NOT_MADE="1", DOCKER_FAILS="--scale"))
        self.assertEqual(self.compose_steps(), ["build", BESIDE])

    def test_two_readers_of_calls_need_the_memory_for_both(self):
        self.update()
        self.memory(3.9)
        self.assertEqual(self.update(**self.READER), ROUTINE_STEPS, "too little free: up replaces it")
        self.memory(4.1)
        self.assertEqual(self.update(**self.READER), ["build", *self.SWAP, "up -d --remove-orphans"])
        (self.dir / "meminfo").unlink()
        self.assertEqual(self.update(**self.READER), ROUTINE_STEPS, "Linux says nothing: up as before")

    def test_one_that_reads_worse_than_the_one_it_replaced_is_said(self):
        # With too little memory for two, nobody has seen it read before "up" replaces the old one.
        self.update()
        self.memory(3.5)
        for reads, why in (("whisper", "reads wrong on this server"), ("off", "came without the fast readers")):
            self.calls.unlink()
            done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, capture_output=True, text=True,
                                  env={**self.env, **self.READER, "UP_READS": reads})
            self.assertEqual((done.returncode, self.compose_steps()), (1, ROUTINE_STEPS), done.stdout + done.stderr)
            self.assertIn(f"The new reader of recorded calls {why}: HyPlug runs, but Whisper reads every call", done.stderr)
        self.assertEqual(self.update(**self.READER, UP_READS="off", UP_SETS="HP_AI_DICTATION_PARAKEET=off"), ROUTINE_STEPS, "as asked for")
        self.assertEqual(self.update(**self.READER, OLD_READS="whisper", UP_READS="whisper"), ROUTINE_STEPS, "no worse than before")

    def test_a_new_database_password_comes_with_the_restart_as_before(self):
        # The database gets it from "up": a new reader beside the old one
        # could not sign in, and no update went on any more.
        self.update()
        got = self.update(**self.READER, OLD_LOGIN="old-pw", NEW_LOGIN="new-pw", NEW_STATE="running starting")
        self.assertEqual(got, ["build", BESIDE, "rm -f new_1", "up -d --remove-orphans"], "up replaces it")
        self.assertIn("The database gets its new password", self.out)
        self.assertNotIn("-pw", self.out, "the run's output is public")
        self.assertEqual(self.update(**self.READER, OLD_LOGIN="pw", NEW_LOGIN="pw"), ["build", *self.SWAP, "up -d --remove-orphans"])

    def test_a_reader_of_calls_that_never_reads_after_the_restart_is_said(self):
        # The first one, or one "up" replaced: it has reported nowhere yet, so
        # Settings > System knows nothing of it.
        self.update()
        self.slept()
        running = {"SPEECH_RUNNING": "sha256:same", "SPEECH_BUILT": "sha256:same", "OLD_STATE": "exited unhealthy"}
        self.calls.unlink()
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, capture_output=True, text=True,
                              env={**self.env, **running, "UP_STATE": "restarting unhealthy"})
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn(f"HyPlug is running at https://{DOMAIN}", done.stdout)
        self.assertIn("The reader of recorded calls did not get ready: HyPlug runs", done.stderr)
        self.assertIn("docker inspect -f Started again {{.RestartCount}} times", self.docker_calls())
        self.assertIn('{"msg": "why it ends"}', done.stderr)
        self.assertNotIn("dic_1", done.stderr, "nothing of a call: the run's output is public")
        self.assertEqual(self.slept(), 300, "five minutes to get ready")
        self.assertEqual(self.update(**running), ROUTINE_STEPS)
        self.assertEqual(self.slept(), 0, "it reads: nothing to wait for")

    def slept(self) -> int:
        """The seconds an update has waited since last asked; from the first time on it does so in no time."""
        (self.bin / "sleep").write_text('#!/bin/sh\necho "$1" >>"$CALLS.slept"\n', encoding="utf-8")
        (self.bin / "sleep").chmod(0o755)
        log = Path(f"{self.calls}.slept")
        seconds = sum(map(int, log.read_text(encoding="utf-8").split())) if log.exists() else 0
        log.unlink(missing_ok=True)
        return seconds

    def test_readers_of_calls_left_by_an_update_cut_off_are_taken_away(self):
        # The first that reads stays: here the one before was never ready.
        self.update()
        same = {"SPEECH_RUNNING": "sha256:same", "SPEECH_BUILT": "sha256:same", "LEFT_OVER": "running unhealthy"}
        self.assertEqual(self.update(**same), ["build", "stop left_1", "rm left_1", "up -d --remove-orphans"])
        self.assertEqual(self.update(**{**self.READER, "LEFT_OVER": "exited unhealthy"}),
                         ["build", "stop left_1", "rm left_1", *self.SWAP, "up -d --remove-orphans"])
        # None of them reads: which one stays is "up"'s to say.
        self.assertEqual(self.update(**same, OLD_STATE="exited unhealthy"), ROUTINE_STEPS)

    def test_a_failed_restart_starts_the_stopped_ai_worker_again(self):
        # Stopped on purpose, Docker would leave it stopped, even after a reboot.
        self.update()
        self.calls.unlink()
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, capture_output=True, text=True,
                              env={**self.env, **self.CHANGED, "DOCKER_FAILS": "up"})
        self.assertEqual(done.returncode, 1)
        self.assertEqual(self.compose_steps(), ["build", "stop ai-worker", "up -d --remove-orphans", "stop ai-worker", "start ai-worker"])
        self.assertIn("The AI worker was started again", done.stderr)
        self.calls.unlink()
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, capture_output=True, text=True,
                              env={**self.env, "AI_RUNNING": "sha256:same", "AI_BUILT": "sha256:same", "DOCKER_FAILS": "up"})
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(self.compose_steps(), ["build", "up -d --remove-orphans"], "one it did not stop is left be")

    def stopping(self, until: str = "stop ai-worker", **env: str) -> subprocess.Popen[str]:
        """An update under way, the AI worker being stopped (slowly)."""
        self.update()
        self.calls.unlink()
        env = env or {**self.CHANGED, "DOCKER_SLOW": "stop"}
        run = subprocess.Popen(["sh", "deploy/update-server.sh"], cwd=self.server, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               text=True, start_new_session=True, env={**self.env, **env})
        for _ in range(100):
            if until in self.docker_calls():
                return run
            time.sleep(0.05)
        run.kill()
        self.fail(f"the update never came to {until}")

    def test_an_update_stopped_while_the_new_reader_starts_takes_it_away(self):
        run = self.stopping("new_1", **self.READER, NEW_STATE="running starting")
        os.kill(run.pid, signal.SIGTERM)
        _, err = run.communicate(timeout=30)
        self.assertEqual(run.returncode, 1, err)
        self.assertEqual(self.compose_steps(), ["build", BESIDE, "rm -f new_1"], "the old one goes on reading")

    def test_a_dropped_connection_while_the_ai_worker_stops_does_not_leave_it_stopped(self):
        # The button's SSH session dropping: SIGHUP to the whole session,
        # and what the update prints goes nowhere any more.
        run = self.stopping()
        os.killpg(run.pid, signal.SIGHUP)
        run.stdout.close()
        run.stderr.close()
        run.wait(30)
        self.assertEqual(self.compose_steps()[:3], ["build", "stop ai-worker", "up -d --remove-orphans"],
                         "the update goes on to the restart")

    def test_an_update_stopped_while_the_ai_worker_stops_starts_it_again(self):
        run = self.stopping()
        os.kill(run.pid, signal.SIGTERM)
        _, err = run.communicate(timeout=30)
        self.assertEqual(run.returncode, 1, err)
        self.assertEqual(self.compose_steps(), ["build", "stop ai-worker", "stop ai-worker", "start ai-worker"],
                         "no restart begun, and the AI worker running again")

    def test_base_images_are_fetched_afresh_weekly_or_when_asked_not_at_every_update(self):
        # Fetching them at every update rebuilt and restarted the AI worker
        # every time, mid-call; weekly, their security fixes still come in.
        self.assertEqual(self.update(), UPDATE_STEPS, "the first update fetches them")
        self.assertEqual(self.update(), ROUTINE_STEPS, "the next, the same week, builds on them")
        self.assertEqual(self.update("--fresh-images"), UPDATE_STEPS, "unless asked")
        stamp = self.server / "deploy" / ".images-refreshed"
        week_ago = time.time() - 8 * 24 * 3600
        os.utime(stamp, (week_ago, week_ago))
        self.assertEqual(self.update(), UPDATE_STEPS, "a week on, afresh again")
        self.assertEqual(self.update(), ROUTINE_STEPS)
        self.assertIn("\ndeploy/.images-refreshed\n", (ROOT / ".gitignore").read_text(encoding="utf-8"), "the stamp is not git's")
        git(self.server, "reset", "-q", "--hard", self.commits[1])
        self.calls.unlink()
        done = self.button(f"update {self.commits[3]}")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(self.compose_steps(), ROUTINE_STEPS, "the button too")

    def test_a_failed_routine_build_restarts_nothing_and_fetches_next_time_too(self):
        self.update()
        self.calls.unlink()
        done = self.button(f"update {self.commits[3]}", DOCKER_FAILS="build")
        self.assertEqual(done.returncode, 17)
        self.assertEqual(self.compose_steps(), ["build"])
        stamp = self.server / "deploy" / ".images-refreshed"
        os.utime(stamp, (time.time() - 8 * 24 * 3600,) * 2)
        self.assertEqual(self.update("--fresh-images", self.commits[3]), UPDATE_STEPS, "a flag and a commit together")
        self.assertEqual(self.head(), self.commits[3])

    def test_a_failed_build_or_download_says_so_and_restarts_nothing(self):
        # The version running keeps running: nothing is started again.
        for step, done_before in (("build", []), ("pull", ["build --pull"])):
            with self.subTest(fails=step):
                self.calls.unlink(missing_ok=True)
                done = self.button(f"update {self.commits[3]}", DOCKER_FAILS=step)
                self.assertEqual(done.returncode, 17, "the run fails with the update")
                self.assertIn(f"{step} failed", done.stdout, "the reason shows in the run")
                self.assertEqual(self.compose_steps(), [*done_before, UPDATE_STEPS[len(done_before)]], "it stops there")
                self.assertNotIn("up -d --remove-orphans", self.compose_steps(), "no restart")
                self.assertNotIn(PRUNE, self.docker_calls(), "the images the running version uses are kept")
                self.assertNotIn("is running", done.stdout)

    def test_the_key_can_ask_for_nothing_else(self):
        c = self.commits[3]
        for request in ("", "bash", "ls /", f"update {c[:7]}", f"update {c.upper()}", f"update {c} && reboot", f"update {c}\nreboot",
                        f"update {c};reboot", f"update  {c}", f"update {c[:39]}g", f"sh deploy/update-server.sh {c}"):
            with self.subTest(request=request):
                done = self.button(request)
                self.assertEqual(done.returncode, 64, done.stdout + done.stderr)
                self.assertIn("This key only updates HyPlug", done.stderr)
        self.assertEqual(self.head(), self.commits[1])
        self.assertEqual(self.docker_calls(), "")

    def test_by_hand_without_a_commit_it_still_takes_the_newest_main(self):
        done = subprocess.run(["sh", "deploy/update-server.sh"], cwd=self.server, env=self.env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.head(), self.commits[3])
        self.assertIn(f"HyPlug is running at https://{DOMAIN}", done.stdout, "by hand, the address is shown as before")


class SetUpTheButtonsKey(Server):
    def setup_key(self) -> subprocess.CompletedProcess[str]:
        host_key = self.dir / "ssh_host_ed25519_key"
        if not host_key.exists():
            subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "root@srv", "-f", str(host_key)], check=True)
        return subprocess.run(["sh", "deploy/github-update-setup.sh"], cwd=self.server, capture_output=True, text=True,
                              env={**self.env, "SSH_HOST_KEY_FILE": f"{host_key}.pub"})

    def test_lets_in_a_key_that_can_only_update_and_prints_what_github_needs(self):
        ssh = Path(self.env["HOME"]) / ".ssh"
        ssh.mkdir(mode=0o700)
        (ssh / "authorized_keys").write_text("ssh-ed25519 AAAAC3NzaOwnersOwnKey owner@laptop\n", encoding="utf-8")
        done = self.setup_key()
        self.assertEqual(done.returncode, 0, done.stderr)

        lines = (ssh / "authorized_keys").read_text(encoding="utf-8").splitlines()
        self.assertIn("ssh-ed25519 AAAAC3NzaOwnersOwnKey owner@laptop", lines, "the owner's own keys stay")
        button = [line for line in lines if line.endswith(" hyplug-github-update")]
        self.assertEqual(len(button), 1)
        prefix = f'command="sh {self.server}/deploy/update-from-github.sh",restrict ssh-ed25519 '
        self.assertTrue(button[0].startswith(prefix), button[0])
        self.assertEqual(stat.S_IMODE((ssh / "authorized_keys").stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(ssh.stat().st_mode), 0o700)

        out = done.stdout
        for n, name in enumerate(("HYPLUG_SERVER\n", "HYPLUG_SERVER_KEY ", "HYPLUG_SERVER_HOST_KEY\n"), start=1):
            self.assertIn(f"\n{n}. {name}", out, "each secret's name, then its value")
        self.assertIn((self.dir / "ssh_host_ed25519_key.pub").read_text(encoding="utf-8").strip(), out)
        end = "-----END OPENSSH PRIVATE KEY-----"
        private = out[out.index("-----BEGIN OPENSSH PRIVATE KEY-----"):out.index(end) + len(end)]
        key_file = self.dir / "printed"
        key_file.write_text(private + "\n", encoding="utf-8")
        key_file.chmod(0o600)
        public = subprocess.run(["ssh-keygen", "-y", "-f", str(key_file)], check=True, capture_output=True, text=True).stdout.split()
        self.assertEqual(public[:2], button[0].split()[2:4], "the key printed for GitHub is the one let in")
        self.assertEqual(sorted(p.name for p in ssh.iterdir()), ["authorized_keys"], "the key itself is not kept on the server")

    def test_running_it_again_replaces_the_key(self):
        first = self.setup_key()
        self.assertEqual(first.returncode, 0, first.stderr)
        keys = Path(self.env["HOME"]) / ".ssh" / "authorized_keys"
        before = keys.read_text(encoding="utf-8")
        again = self.setup_key()
        self.assertEqual(again.returncode, 0, again.stderr)
        after = [line for line in keys.read_text(encoding="utf-8").splitlines() if line.endswith(" hyplug-github-update")]
        self.assertEqual(len(after), 1, "one button key at a time")
        self.assertNotIn(after[0], before, "the old one stops working")


if __name__ == "__main__":
    unittest.main()
