## What and why

<!-- What does this change do for recruiters or for the system, and why? -->

## Checklist

- [ ] `task verify` passes locally (and any regenerated files are committed)
- [ ] Contract changes are additive, or breaking changes are intentional and called out above
- [ ] New or changed behaviour has tests; every bug fix includes a test that fails without the fix
- [ ] New database tables with tenant data have row-level security (a test checks this)
- [ ] New migrations only (committed migrations are never edited)
- [ ] Sensitive data (salary, identity documents) stays behind its permission, including in logs, audit entries and AI prompts
- [ ] Docs updated if the architecture, a module's purpose or a workflow changed
- [ ] A screen change updates its Help topic (web/src/help: Bola answers how-to questions from it), then `task gen` for the server's copy
- [ ] The whole branch diff was code-reviewed on this branch and its findings fixed here (AGENTS.md rule 14)
- [ ] `docs/whats-new.md` has this VERSION's entry: what changed for recruiters and, if useful, what to check
