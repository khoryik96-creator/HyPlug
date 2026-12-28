# Efficient development and CI diagnosis

Read `AGENTS.md` and `docs/HANDOVER.md` when picking up work. Check the current
branch, existing changes, installed tools and database health before setup.
Reuse Go, uv, pnpm and browser caches, `ai/.venv` and `web/node_modules`. Install
dependencies only when missing or their lockfile changes. Start PostgreSQL
only if stopped; the cloud setup commands are in `HANDOVER.md`.

## Verification

Reproduce bugs at the lowest relevant layer and run focused tests while editing.
Check changed screens in the real app and inspect their screenshots. Rebuild
binaries after source or embedded migration changes before using them.

Finish editing and the review of the whole branch (below), stop the dev API,
workers and web server to avoid queue and memory contention, then run `task
verify` before pushing. Keep its log and exit status. Repeat full
verification after changes or failures that warrant it; do not repeat a
successful suite on an unchanged tree.

`task lint:shell` checks the CI scripts with ShellCheck. `task test:ci` runs their
tests from `.github/scripts/tests` using Python 3's standard library, without
the AI worker or external services. Both are included in `task verify` and CI.

Whatever touches how recorded calls are read (`ai/`, a query of the job queue,
a library, a model) may make them slower without any other test noticing: run
`task test:calls` (Linux, with the models of `task setup`; a few minutes, with
nothing else running). It reads the same recording with your version and with
the one on `main`, turn about, and fails where yours is slower (AGENTS.md, rule
15). It is not part of `task verify`; CI's job *Recorded calls stay fast* runs
it on every push and shows how long each took at the top of the run's page.

CI on the exact commit also covers the generated-module check, service
end-to-end tests, browser smoke tests and Docker builds. A green run counts for
those pre-merge checks under `HANDOVER.md`. Push the branch, inspect CI, merge
when requested, then check main CI.

End-to-end tests run alongside the language checks because they build their own
services. This reduces waiting but can spend CI minutes on end-to-end tests
even when another job fails. Every job must still pass before merging.

## Review before merge

Each feature reaches `main` as one finished version (AGENTS.md rule 14), so
the review happens on the branch, not after the merge:

1. `git fetch`, bring the newest `origin/main` into the branch (`git merge
   origin/main`; a branch already pushed is never force-pushed) and, if `main`
   moved, raise `VERSION` above it (and the What's new heading with it).
2. Run a code review of the whole branch diff, `git diff origin/main...HEAD`,
   on your own copy (in Claude Code: `/code-review` with the branch as its
   target; otherwise a careful read of the diff against AGENTS.md).
3. Fix every finding on the branch, each bug with a test that fails without
   the fix, and run the focused tests again. A finding left alone is named,
   with why, in the PR or the hand-over.
4. Write the version's entry at the top of `docs/whats-new.md`: a heading with
   the version number, then one or two lines starting with "- ", what changed
   for recruiters and, if useful, what to check, in the words HyPlug's screens
   use (no code, file or internal names; at most 300 characters a line). The
   app lists it after the update; `web/whatsNew.test.ts` fails while VERSION
   has none, and the build stops on an entry written in another form.
5. Then `task verify`, push, and ask for the merge. The version's roadmap row
   says what was built; the review's fixes are part of that version, not a row
   of their own.

## Slow CI and document tools

Inspect job and step timestamps, then the slow step's log. Compare with a recent
successful run to separate setup delays from test failures. If CLI log downloads
are blocked, use another available GitHub log client rather than repeating the
same failed request. Retry only the failed infrastructure job after diagnosing
the error; preserve successful jobs.

The AI and end-to-end jobs share the document-tool action in
`.github/actions/document-tools`. It caches downloaded `.deb` files by package
list, runner image and architecture. APT still refreshes signed package indexes
and validates versions and checksums; new package versions may need downloading.
Changing the runner image or package list creates a fresh cache. A cold cache
can require downloads in both jobs; later runs reuse the saved packages.

The installer keeps index updates bounded to 30 seconds and package downloads
to 90 seconds per attempt, then retries once. It recognises regional/runner
Ubuntu archive names in direct sources and `apt-mirrors.txt`, switches them to
the main archive, and warns explicitly if no URL changed. Package downloads
finish before configuration starts. Installation failures stop CI and never
skip document tests. The action also installs the CV fonts and font rules
from `deploy/fonts`; the downloaded fonts are cached by their list, script
and the action itself (it names the fontTools version that cuts them), and take
about five more minutes to fetch when one changes. Each caller has
a fifteen-minute limit.
