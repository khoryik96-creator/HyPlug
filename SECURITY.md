# Security

HyPlug holds candidates' personal data and salaries for recruitment agencies.
This page says how to report a security problem, how known holes in what
HyPlug is built on are found, and how fast they are fixed.

## Reporting a problem

Please report it privately, never in a public issue. Use **Report a
vulnerability** on the repository's **Security** tab (GitHub's private
reporting; the owner turns it on once under Settings > Code security). Say
what you found, how to reproduce it and what it could expose. Please don't
access other people's data or harm a running server to prove it.

You get an answer within 3 working days. The fix is made under the targets
below, and you are told when it is out.

## Supported versions

Only the newest version (the number beside HyPlug's name in the top bar, the
`VERSION` file on `main`) is supported. A server is brought up to it with
**Update the server**.

## How known holes are found

| Source | What it watches | When |
|---|---|---|
| Dependabot (`.github/dependabot.yml`) | Go modules, the AI worker's Python packages, the web app's and CV Studio's Node packages, the Docker base images, the GitHub Actions | Weekly pull requests; security fixes as soon as they are published (with Dependabot alerts on) |
| CI: "Known vulnerabilities in dependencies" | `govulncheck` (Go, including the standard library, only code HyPlug calls) and Trivy on every lock file | Every push and pull request, and weekly |
| CI: the Docker images job | Trivy on the four images HyPlug builds (API and worker, AI worker, web app, backups) | Every push and pull request, and weekly |
| CI: third-party images | Trivy on the images production runs unchanged: the database and the HTTPS front (the optional Word-like editor is kept up to date by hand) | Reported on every run; the weekly run fails on a critical one |

A high or critical hole with a fix available fails CI, so it cannot be merged
past. A Go hole in code HyPlug actually calls fails CI whatever its severity:
it cannot be accepted, only fixed (Go ships such fixes in patch releases).
Run the same checks on your computer with `task audit` (needs internet and
Docker).

The owner turns on, once, under the repository's Settings > Code security:
Dependabot alerts, Dependabot security updates and private vulnerability
reporting. A Dependabot pull request is merged like any other: CI green, and
`VERSION` raised in the same update to `main`.

## How fast it is fixed

Counted from when a fix is available:

| Severity | Fixed on `main` within | On the server |
|---|---|---|
| Critical | 7 days | The same day as the fix is merged |
| High | 30 days | At the next update, within 7 days of the fix |
| Medium | 90 days | At the next update |
| Low | At the next routine update | At the next update |

**Update the server** builds with fresh base images and fetches the newest
database and HTTPS images, so their security fixes arrive with it. Press it at
least once a month, and soon after a fix for a high or critical hole is merged.
The server's own operating system installs security updates by itself
(unattended-upgrades, see
[the deploy playbook](docs/playbooks/deploy-to-a-server.md)).

## When a fix is not possible yet

Sometimes a hole has no fix yet, or the fix is in an image HyPlug does not
build. Then it is either fixed another way (the part is removed, or the code
that is affected is not used) or accepted for a limited time. An accepted risk
is written in `.trivyignore.yaml`, with why it is safe enough and the date it
must be looked at again (at most about six months). An expired entry fails the
scan again, so nothing is accepted forever by accident.

## Protecting main on GitHub

Every change reaches `main` through a pull request whose checks have passed,
and nobody can rewrite `main`'s history. GitHub enforces this, not the code,
so the repository owner sets it up once (Settings > Rules > Rulesets > New
branch ruleset):

1. Name it `main`, set **Enforcement status** to **Active**, and under
   **Target branches** add **Include default branch**.
2. Turn on **Restrict deletions** and **Block force pushes**.
3. Turn on **Require a pull request before merging** (no approvals needed while
   one person owns the repository; raise it when there is a second reviewer).
4. Turn on **Require status checks to pass**, tick **Require branches to be up
   to date before merging**, and add these checks (they appear after CI has run
   once): *CI tools*, *Known vulnerabilities in dependencies*, *Go backend and
   contract*, *Go lint*, *Go backup tests as root, and a newly generated
   module*, *Python AI worker*, *Web app*, *End to end (API + Go worker +
   Python worker)* and *Docker images build*.
5. Leave the **Bypass list** empty, and save.

Then helpers can no longer push to `main` directly: an entry in
[docs/WORKING-ON.md](docs/WORKING-ON.md) goes in the branch's first commit, as
[AGENTS.md](AGENTS.md) already allows. The Update button (Actions > Update the
server) is unchanged: it installs only a `main` whose CI passed.

## Rules every change follows

The development rules in [AGENTS.md](AGENTS.md) and
[docs/guardrails.md](docs/guardrails.md) apply to every change: contract-first
APIs, permissions on every operation, row-level security on every tenant
table, no secrets in code or logs, and no salary or fee values in logs, audit
entries or AI prompts. The one exception is the owner's: what Bola looks up for
someone whose role shows it ([docs/ai-worker.md](docs/ai-worker.md)).
