# Maintainers and bus-factor policy

## Current maintainer

- **anyagixx** — owner, releases, security response, dependency updates.
- No second maintainer or reviewer has commit rights as of v4.7.0. This is the
  project's largest structural risk and is stated openly in `ROADMAP.md`.

## Review and merge policy

- Every change goes through `bun run release:check` (typecheck, audit, coverage,
  tests, demo lint, self-CI, generated artifacts, docs validators, Node smoke,
  pack-smoke).
- Security-sensitive areas — trust hashing, MCP authorization, command policy,
  install/uninstall atomicity, CI/release workflows — require an explicit
  checklist review (see `SECURITY.md`) even when only one maintainer is active.
- Releases are tag-driven; `CHANGELOG.md` records user-visible changes and
  migration notes for breaking changes.
- No secrets or tokens in the repository; release attestations and checksums are
  produced by GitHub Actions.

## Bus-factor mitigations already in place

- The methodology, trust model and limitations are written down (`README.md`,
  `SECURITY.md`, `ROADMAP.md`, `docs/MATURITY.md`, this file) instead of living
  only in chat or one person's head.
- `mygrace lint --strict`, `mygrace ci` and `release:check` make the repository
  state self-describing and catch drift; the indexes and per-entity docs are the
  map.
- Releases ship a tarball, `SHA256SUMS` and build provenance; the Node bundles and
  source checkout are reproducible from the tag.
- Trust is local state (`.mygrace/`, gitignored); nothing essential to the
  project lives only in a local profile or private package, with the exception
  of the optional `mygrace-status-panel` package.

## Release cadence

- **No fixed schedule.** Patch releases for regressions, minor releases for
  additive features, major releases for breaking changes; releases happen when a
  coherent slice passes the gates, not on a calendar.
- 4.x is the supported line. Older lines receive no fixes unless a security issue
  is severe and backportable.

## Becoming a reviewer or co-maintainer

1. Land a few focused PRs/patches that pass the gates and improve the docs or
   tests.
2. Perform one external review or case study using `docs/adoption-kit.md`.
3. Review one security-sensitive change against the `SECURITY.md` checklist.
4. Agree on a review roster in a GitHub issue; the owner grants review/merge
   rights and records the change in this file.

## Decision records

Design decisions live in `ROADMAP.md` (ADRs) and `docs/migrations/`. If a
decision here conflicts with `ROADMAP.md`, the ADR wins; open an issue to
reconcile them.
