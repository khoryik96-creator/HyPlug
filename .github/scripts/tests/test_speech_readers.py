"""Dictation's two readers as they are built for the server: whisper.cpp with
its speech finder on one thread (deploy/whisper-cpp.sh), and the fast English
reader in the AI worker's image (deploy/ai.Dockerfile), where the worker looks
for it. CI builds the image with the tiny model, without the fast reader, so
what the image does for it is checked here."""

import pathlib
import re
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "deploy" / "whisper-cpp.sh"

FINDER = """struct whisper_vad_context_params whisper_vad_default_context_params(void) {
    whisper_vad_context_params result = {
        /*.n_thread                = */ 4,
        /*.use_gpu                 = */ false,
"""


class SpeechFinder(unittest.TestCase):
    """whisper.cpp's speech finder on one thread: 4 are no faster and take
    CPUs from whoever else is being read."""

    def build(self, source: str) -> subprocess.CompletedProcess:
        """Runs the script with a git that hands over this source, and a cmake
        that shows what it would build and stops."""
        with tempfile.TemporaryDirectory() as tmp:
            folder = pathlib.Path(tmp)
            (folder / "whisper.cpp").write_text(source, encoding="utf-8")
            commit = re.search(r"^COMMIT=(\w+)$", SCRIPT.read_text(encoding="utf-8"), re.M)
            assert commit
            fakes = {
                "git": f"""#!/bin/sh
case "$*" in
  *rev-parse*) echo {commit.group(1)} ;;
  *) for to in "$@"; do :; done; mkdir -p "$to/src"; cp "{folder}/whisper.cpp" "$to/src/whisper.cpp" ;;
esac
""",
                "cmake": '#!/bin/sh\nif [ "$1" = -S ]; then cat "$2/src/whisper.cpp" >&2; fi\nexit 7\n',
            }
            (folder / "bin").mkdir()
            for name, text in fakes.items():
                (folder / "bin" / name).write_text(text, encoding="utf-8")
                (folder / "bin" / name).chmod(0o755)
            return subprocess.run(
                ["bash", str(SCRIPT), str(folder / "out")],
                env={"PATH": f"{folder / 'bin'}:/usr/bin:/bin"}, capture_output=True, text=True, check=False,
            )

    def test_it_is_built_with_one_thread(self):
        done = self.build(f"int before = 4;\n{FINDER}")
        self.assertEqual(done.returncode, 7, done.stderr)  # as far as cmake
        self.assertIn("/*.n_thread                = */ 1,\n", done.stderr)
        self.assertIn("int before = 4;", done.stderr, "nothing else is changed")

    def test_a_release_that_writes_it_another_way_is_not_built(self):
        for source in (FINDER.replace("*/ 4", "*/ 8"), FINDER + FINDER):
            with self.subTest(source=source):
                done = self.build(source)
                self.assertEqual(done.returncode, 1, done.stderr)
                self.assertIn("the speech finder's threads are not where they were", done.stderr)


class FastReaderInTheImage(unittest.TestCase):
    """The fast English reader is fetched into the folder the worker reads it
    from, and every model with the files its fetching needs."""

    def setUp(self):
        self.image = (ROOT / "deploy" / "ai.Dockerfile").read_text(encoding="utf-8")
        self.dictation = ROOT / "ai" / "src" / "hiringplug_ai" / "dictation"

    def test_the_worker_looks_where_it_is_fetched(self):
        folder = re.search(r"dictation\.fetch_parakeet (\S+)", self.image)
        assert folder
        setting = re.search(r"HP_AI_DICTATION_PARAKEET_DIR=(\S+)", self.image)
        assert setting
        self.assertEqual(setting.group(1), folder.group(1))
        self.assertIn('"HP_AI_DICTATION_PARAKEET_DIR"', (self.dictation / "folder.py").read_text(encoding="utf-8"))

    def test_each_models_step_has_every_file_its_fetching_imports(self):
        worker = ROOT / "ai" / "src" / "hiringplug_ai"
        steps = re.findall(r"((?:^COPY ai/src/hiringplug_ai/(?:.|\\\n)+\n)+)^RUN (?:.|\\\n)*?-m hiringplug_ai\.(\S+)", self.image, re.M)
        self.assertEqual([module for _, module in steps], ["meaning.fetch", "dictation.fetch", "dictation.fetch_parakeet"])
        for step, module in steps:
            with self.subTest(module=module):
                needed, todo = set(), [f"{module.replace('.', '/')}.py"]
                while todo:
                    file = todo.pop()
                    if file in needed:
                        continue
                    needed.add(file)
                    for dots, name in re.findall(r"^from (\.+)(\w+) import", (worker / file).read_text(encoding="utf-8"), re.M):
                        todo.append(f"{name}.py" if dots == ".." else f"{file.partition('/')[0]}/{name}.py")
                self.assertEqual(set(re.findall(r"ai/src/hiringplug_ai/(\S+\.py)", step)), needed)

    def test_the_server_can_turn_it_off(self):
        compose = (ROOT / "deploy" / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("HP_AI_DICTATION_PARAKEET: ${HP_AI_DICTATION_PARAKEET:-on}\n", compose)


if __name__ == "__main__":
    unittest.main()
