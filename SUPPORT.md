# Support

MyGRACE is an open-source project maintained on a best-effort basis. There is
no commercial support or SLA.

## Supported versions

- **4.x** receives fixes and documentation updates.
- Older major/minor lines are not supported unless a severe security issue is
  backportable.

## Where to get help

- Bugs and feature requests: open a GitHub issue with the exact version,
  runtime (Bun/Node), OS, command, and output. Include `mygrace doctor` output
  when the environment is involved.
- Adoption questions / case studies: use the **External case study** issue
  template and `docs/adoption-kit.md`.
- Security issues: follow `SECURITY.md` (do not open a public issue for
  vulnerabilities).
- Usage questions: check `README.md`, `docs/quickstart.md`, `docs/MATURITY.md`
  and the `mygrace-cli` / `mygrace-explainer` skills first.

## What to expect

- Best-effort triage; no guaranteed response time.
- Security reports are acknowledged as described in `SECURITY.md`.
- Experimental surfaces (see `docs/MATURITY.md`) may change or be removed; pin a
  version if you depend on them.
- The project currently has a single maintainer; see `MAINTAINERS.md` for the bus
  factor policy.

## Distribution

MyGRACE is distributed through GitHub Releases and source, **not npm**. Verify
the release tarball against `SHA256SUMS` and the build provenance attestation.
