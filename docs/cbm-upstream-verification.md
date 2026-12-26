# codebase-memory-mcp v0.13.0 — upstream verification report

**Date:** 2026-12-27 (Europe/Moscow). **Status:** author-run, manual, single machine; **not independent** and not a security audit.
**Upstream release:** [DeusData/codebase-memory-mcp v0.13.0](https://github.com/DeusData/codebase-memory-mcp/releases/tag/v0.13.0), published 2026-12-09T20:37:26Z; tag `v0.13.0` → commit
`297cc707df4ec53f54e3abfe4e73713f545602a4`.
**Scope:** linux-amd64 release archive only. Operator-approved verification for [Phase-11](plans/Phase-11.xml) / [UC-022](requirements.xml); evidence for
[V-M-SUPPLY](verification/V-M-SUPPLY.xml) scenario 8. Local context: [codebase-memory bridge](harness/codebase-memory-bridge.md),
[Phase-10 pilot](codebase-memory-pilot.md), [M-CODE-MEMORY](modules/M-CODE-MEMORY.xml), [V-M-CODE-MEMORY](verification/V-M-CODE-MEMORY.xml),
[M-SUPPLY](modules/M-SUPPLY.xml), [SECURITY.md](../SECURITY.md).

This report records exactly what was checked, with tool versions, commands and exit codes, and what was **not** checked. It draws no conclusion beyond that evidence.
All downloads and extracted evidence live under `/tmp/cbm`; this task wrote only this document and added no CBM binary or asset to the repository. No MyGRACE
`trust`/`verify`/`ci`/commit was run. No token or secret value is printed here; environment variables were inspected by **name only**. The CBM binary was not
uploaded anywhere; only `codebase-memory-mcp --version` was run in this task (indexing/queries belong to the Phase-10 pilot).

## Result at a glance

| Subject | Result |
|---|---|
| Archive SHA-256 vs `checksums.txt` | **Verified**: `599b1acb...`; `sha256sum -c` exit 0. Also equals the GitHub release API asset digest and the subject digest in both the SLSA provenance and the GitHub release attestation. |
| Cosign keyless signature on `checksums.txt` and on the archive | **Verified**: `Verified OK`, exit 0 (cosign v3.1.7), with explicit identity `…/release.yml@refs/heads/main` and issuer `https://token.actions.githubusercontent.com`. Upstream's bare `cosign verify-blob --bundle … <file>` fails in cosign v3.1.7 without identity flags (exit 1) — see §4. |
| SLSA Build L3 provenance (archive) | **Verified**: `gh attestation verify … --bundle` exit 0; signer `_build.yml@refs/heads/main`; workflow/source commit `297cc707…` equals the `v0.13.0` tag commit; Rekor timestamp recorded. |
| SLSA Build L3 provenance (`checksums.txt`) | **Verified**: `gh attestation verify … --bundle` exit 0; signer `release.yml@refs/heads/main`. |
| SPDX SBOM attestation | **Signature verified** via `gh attestation verify` (exit 0; predicate `https://spdx.dev/Document/v2.3`; signer `release.yml@refs/heads/main`). Cosign rejected the predicate URI with `--type spdxjson` (see §5). |
| GitHub release attestation (`release/v0.2`) | **Observed only** (public API; signer `https://dotcom.releases.github.com`). All 12 downloaded files match its subject SHA-256 list; its signature was **not** independently verified here. |
| VirusTotal | **Not independently verified**: no API key/env/config found; no lookup and no upload. Upstream evidence TSVs were inspected and are self-consistent; upstream labels the shipped binary `5f0607…` clean (63/74 engines, 0 malicious, 0 suspicious). **Upstream-reported only.** |
| Upstream benchmarks / Smart CI | **Upstream-reported only**, not replicated (see §8). |
| Binary identity | **Verified locally**: archive has 4 members; extracted binary SHA-256 `5f060777…`, `--version` → `codebase-memory-mcp 0.13.0`. |

## 1. Scope and method

- Machine: Linux x86_64 (`Linux madsh 7.0.0-56-generic #56-Ubuntu SMP … x86_64 GNU/Linux`), network available only for public GitHub/Sigstore endpoints.
- Artifacts: `/tmp/cbm/cbm.tgz` (50,931,535 bytes, the linux-amd64 archive), `/tmp/cbm/checksums.txt` (2,658 bytes), `/tmp/cbm/codebase-memory-mcp`
  (352,478,816 bytes, extracted from the archive). Pinned tools downloaded to `/tmp/cbm/tools/` (`cosign` v3.1.7, `gh` v2.108.0) — never installed system-wide,
  never added to the repository.
- Method: re-run the archive SHA-256 check; verify the cosign blob signatures; fetch the public GitHub attestations for the archive and `checksums.txt` digests;
  verify the SLSA/SPDX bundles offline with `gh attestation verify --bundle` and `cosign verify-blob-attestation`; cross-check digests against the GitHub release
  API and the `v0.13.0` tag ref; inspect upstream VirusTotal evidence TSVs and benchmark/Smart CI docs. Upstream identity expectations were cross-checked against
  the upstream workflow sources at `v0.13.0` (`release.yml` signs blobs with `cosign sign-blob` and attests `checksums.txt`; `_build.yml` attests selected
  containers/candidates; `release.yml` calls `_build.yml`).
- Not done here: running the CBM harness, indexing or queries; executing upstream `install.sh`; VirusTotal lookup/upload; verifying non-linux-amd64 archives;
  building CBM from source; any independent dynamic or human review. Those remain explicitly unverified.

## 2. Artifact identity and checksums

Pinned files (all under `/tmp/cbm`; not in the repository):

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `codebase-memory-mcp-linux-amd64.tar.gz` (saved as `cbm.tgz`) | 50,931,535 | `599b1acb8330842e7a696265e33fbf00b9a251a52feb7e95fbb8fc84c9d20b89` |
| extracted binary `codebase-memory-mcp` | 352,478,816 | `5f0607774d6f84eabc72f1cda98f3dc8d57423a0189e4679921996753dea596e` |

Archive members (`tar -tzvf cbm.tgz`, exit 0): `codebase-memory-mcp` (executable), `LICENSE` (1,107 B), `install.sh` (14,110 B), `THIRD_PARTY_NOTICES.md`
(731,495 B). The binary `--version` prints `codebase-memory-mcp 0.13.0` (exit 0).

Verification checks:

- `sha256sum /tmp/cbm/cbm.tgz` → `599b1acb…` (exit 0). The `codebase-memory-mcp-linux-amd64.tar.gz` line in `checksums.txt` carries the same digest.
- `sha256sum -c` against the single matching line (`codebase-memory-mcp-linux-amd64.tar.gz: OK`, exit 0; the archive was linked as that filename in
  `/tmp/cbm/verify-sha/`). The non-`ui` line was used; the legacy `ui-*` alias shares the same digest upstream.
- GitHub release API (`GET /repos/DeusData/codebase-memory-mcp/releases/tags/v0.13.0`, HTTP 200): asset `codebase-memory-mcp-linux-amd64.tar.gz` has size
  50,931,535 and `digest: sha256:599b1acb…`; `checksums.txt` digest `sha256:c387432b…`; `sbom.json` digest `sha256:c85f27df…`; `target_commitish` is `main`.
- `GET /repos/DeusData/codebase-memory-mcp/git/ref/tags/v0.13.0` (HTTP 200) → commit `297cc707df4ec53f54e3abfe4e73713f545602a4`, which equals the workflow/source
  commit recorded in the SLSA provenance (`githubWorkflowSHA`/`buildConfigDigest`).
- The binary SHA-256 `5f060777…` equals the hash linked to VirusTotal in the v0.13.0 release notes and the hash in `release-selection.tsv` /
  `virustotal-candidate-results.tsv` for linux-amd64 (see §7). This link only shows the VT references concern the bytes we actually have; it does not verify
  the VT verdict.

## 3. Tools bootstrapped under /tmp

Only checksums from each tool's own release were used for the bootstrap; no independent distribution was contacted.

| Tool | Version | Source | Verification performed |
|---|---|---|---|
| cosign | `v3.1.7` (`GitCommit b885999e…`, Go `go1.27.3`, `linux/amd64`) | `https://github.com/sigstore/cosign/releases/download/v3.1.7/` | `sha256sum` `51c91de4d1a42872db0067b48518175e8cb08f6c1d53c21bdc8cb1c552f53afe` matches `cosign_checksums.txt`; own bundle `cosign-linux-amd64.sigstore.json` verified with this cosign → `Verified OK`, exit 0 (`--certificate-identity keyless@projectsigstore.iam.gserviceaccount.com --certificate-oidc-issuer https://accounts.google.com`). |
| gh | `2.108.0` (2026-12-16) | `https://github.com/cli/cli/releases/download/v2.108.0/` | `sha256sum` `09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e` matches `gh_2.108.0_checksums.txt`; `gh --version` exit 0. gh's own signature was not checked. |

Caveats: cosign's own bundle was verified by the same downloaded binary (self-verification; the bootstrap trust in the tool still rests on the release checksum);
`gh` has no signature verification here. Neither tool was added to the repo or PATH.

## 4. Cosign keyless blob signatures

Upstream `SECURITY.md` documents `cosign verify-blob --bundle <file>.bundle <file>`. With cosign v3.1.7 that bare command exits 1 in keyless mode
(`--certificate-identity or --certificate-identity-regexp is required`). The identity and issuer below were therefore supplied explicitly; both were
cross-checked against the certificate SANs (`openssl x509`) and the upstream `release.yml` workflow that runs `cosign sign-blob --yes --bundle "${f}.bundle" "$f"`.

Certificate details from the bundles: SAN `https://github.com/DeusData/codebase-memory-mcp/.github/workflows/release.yml@refs/heads/main`; issuer
`https://token.actions.githubusercontent.com`; Fulcio issuer `sigstore.dev` (`CN=sigstore-intermediate`); validity windows on 2026-12-09 (archive bundle
20:16:15–20:26:15 UTC; `checksums.txt` bundle 20:16:36–20:26:36 UTC).

Commands and results:

```text
$ cosign verify-blob --bundle checksums.txt.bundle checksums.txt
exit 1 — Error: --certificate-identity or --certificate-identity-regexp is required for verification in keyless mode

$ cosign verify-blob --bundle checksums.txt.bundle \
    --certificate-identity "https://github.com/DeusData/codebase-memory-mcp/.github/workflows/release.yml@refs/heads/main" \
    --certificate-oidc-issuer "https://token.actions.githubusercontent.com" \
    checksums.txt
Verified OK
exit 0

$ cosign verify-blob --bundle codebase-memory-mcp-linux-amd64.tar.gz.bundle \
    --certificate-identity "https://github.com/DeusData/codebase-memory-mcp/.github/workflows/release.yml@refs/heads/main" \
    --certificate-oidc-issuer "https://token.actions.githubusercontent.com" \
    cbm.tgz
Verified OK
exit 0
```

What this proves: the exact bytes of `checksums.txt` and of the archive were signed by a keyless certificate whose SAN is the upstream `release.yml` workflow on
`refs/heads/main` (validated by cosign against Sigstore's trust root/transparency log). What it does not prove: that the source is vulnerability-free, or that
the branch identity cannot change later; the commit binding is supplied by the SLSA provenance in §5.

## 5. SLSA Build L3 provenance (GitHub attestations)

The public GitHub Attestations API (`GET /repos/DeusData/codebase-memory-mcp/attestations/sha256:599b1acb…`, unauthenticated) returned **HTTP 200** with **4**
attestations for the archive digest. Saving each `.attestations[].bundle` from the API response gave:

| Bundle | Predicate type | Signer certificate SAN | Notes |
|---|---|---|---|
| `attestation-bundle-0` / `-1` (identical bundle files, SHA-256 `dfbb0912…`) | `https://in-toto.io/attestation/release/v0.2` | `https://dotcom.releases.github.com` (issuer `O=GitHub, Inc., CN=Fulcio Intermediate l1`) | GitHub release attestation; subjects = all 49 release assets + package URI `pkg:github/DeusData/codebase-memory-mcp@v0.13.0` (`sha1 297cc707…`); no `tlogEntries`; **not signature-verified here** |
| `attestation-bundle-2` | `https://spdx.dev/Document/v2.3` | `…/release.yml@refs/heads/main` (issuer `token.actions.githubusercontent.com`) | SPDX SBOM attestation for the six tar.gz archives; `tlogEntries` present |
| `attestation-bundle-3` | `https://slsa.dev/provenance/v1` | `…/.github/workflows/_build.yml@refs/heads/main` (issuer `token.actions.githubusercontent.com`) | SLSA Build L3 provenance; 17 subjects incl. the archive; `tlogEntries` present |

The archive and `checksums.txt` attestations were verified **offline** from their bundles with `gh` (v2.108.0). `gh auth status` exits 1 (not logged in) and
`GH_TOKEN`/`GITHUB_TOKEN` are unset, so the online form `gh attestation verify <file> --repo … --signer-workflow …` (without `--bundle`) exits 4
("gh auth login"): the online fetch was **not** performed. The offline bundles came from the public API above, downloaded without authentication.

```text
$ gh attestation verify cbm.tgz --repo DeusData/codebase-memory-mcp \
    --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/_build.yml \
    --bundle attestation-archive-slsa.json
exit 0

$ gh attestation verify checksums.txt --repo DeusData/codebase-memory-mcp \
    --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/release.yml \
    --bundle attestation-checksums-slsa.json
exit 0

$ gh attestation verify cbm.tgz --repo DeusData/codebase-memory-mcp \
    --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/release.yml \
    --predicate-type https://spdx.dev/Document/v2.3 \
    --bundle attestation-archive-spdx.json
exit 0
```

Details from `gh attestation verify … --format json` (exit 0, one verified attestation for the archive):
`subjectAlternativeName = https://github.com/DeusData/codebase-memory-mcp/.github/workflows/_build.yml@refs/heads/main`;
`issuer = https://token.actions.githubusercontent.com`; `githubWorkflowSHA = 297cc707df4ec53f54e3abfe4e73713f545602a4`;
`buildSignerURI = …/_build.yml@refs/heads/main`; `buildConfigURI = …/release.yml@refs/heads/main`; `runnerEnvironment = github-hosted`;
`runInvocationURI = https://github.com/DeusData/codebase-memory-mcp/actions/runs/48357980078/attempts/1`; verified timestamp type `Tlog` at
`https://rekor.sigstore.dev`, `2026-12-09T22:12:41+03:00`. The SLSA statement's workflow is `release.yml@refs/heads/main` with
`event_name=workflow_dispatch`, and the builder (`_build.yml`) is the reusable workflow; this matches upstream's documented `--signer-workflow …/_build.yml`.
The `checksums.txt` SLSA attestation (`attestation-checksums-1`) has subject `checksums.txt c387432b…`, signer `release.yml@refs/heads/main`, and
invocation `…/actions/runs/48357980078/attempts/2`.

The same bundles were also verified with `cosign verify-blob-attestation` (v3.1.7):
SLSA archive with `--type slsaprovenance1` → `Verified OK`, exit 0; SLSA `checksums.txt` with `--type slsaprovenance1` → `Verified OK`, exit 0.
For the SPDX bundle, cosign exited 1 with `Error: invalid predicate type, expected spdxjson got https://spdx.dev/Document/v2.3` (cosign type-name
mismatch, not a failed signature); `gh attestation verify` above verified it with exit 0.

### GitHub release attestation (observed only)

The release/v0.2 bundles list all 49 release assets as subjects plus the package URI `pkg:github/DeusData/codebase-memory-mcp@v0.13.0`
(sha1 `297cc707df4ec53f54e3abfe4e73713f545602a4`, the tag commit); the asset-name set equals the release API asset list. Comparing SHA-256 values for the 12
downloaded files (archive; `checksums.txt`; `checksums.txt.bundle`; archive `.bundle`; `sbom.json`; `virustotal-results.tsv`; `virustotal-associations.tsv`;
`virustotal-candidate-results.tsv`; `virustotal-evidence-checksums.txt`; `release-candidates.tsv`; `release-selection.tsv`; `virustotal-scan-set.tsv`) against
that subject list produced **12/12 matches**. The release-attestation bundle is signed by GitHub's release system (`https://dotcom.releases.github.com`); its
signature was not independently verified in this task, so it is supporting evidence only, not part of the verified chain.

## 6. SBOM metadata (upstream data)

`sbom.json` (SHA-256 `c85f27df6618f7c6912c47c72658bf7f6bdbd07fa723b8bac4dd0ad42b4e7e4a`, equal to the GitHub release attestation subject and the release API
asset digest): SPDX-2.3, name `codebase-memory-mcp-v0.13.0`, namespace `https://github.com/DeusData/codebase-memory-mcp/releases/v0.13.0`, created
`2026-12-09T20:16:05Z`, creator `Tool: codebase-memory-mcp-release-pipeline`, 16 packages, 0 relationships. Packages listed: sqlite3 3.51.3, yyjson 0.12.0,
mimalloc 3.5.3, xxhash 0.8.3, tre 0.8.0, tree-sitter 0.24.4, lz4 1.10.0, zstd 1.5.7, simplecpp 1.x, verstable 2.2.1, wyhash final-4.3,
adobe-glyph-list 2.0, adobe-core14-afm-metrics 1997, unicode-character-database 16.0.0, nomic-embed-code-token-embeddings 1.0,
tree-sitter-grammars-aggregate 165-grammars. The SPDX attestation verified in §5 carries this same document as its predicate (canonical JSON is equal to
`sbom.json`), and the `sbom.json` file digest matches the release API asset digest and the GitHub release attestation subject. The SBOM's **contents** were
not audited against the binary (upstream data only).

## 7. VirusTotal status

- Key availability check (names only, no values printed): no VirusTotal-related environment variable names; `~/.config/virustotal`, `~/.virustotal`, `~/.vt`
  and `~/.config/vt` are absent. No API key was used, no lookup was made, and the binary was **not uploaded**.
- **Independent VirusTotal verdict: NOT PERFORMED / not verified.** The upstream claim that the binaries are clean is not adopted as fact.
- Upstream evidence inspected (all covered by the 12/12 release-attestation digest match above):
  - Release notes v0.13.0 `Security Verification`: "Every binary published below was scanned by VirusTotal … Every shipped binary was clean"; linux-amd64
    binary digest `5f060777…` linked as clean.
  - `virustotal-candidate-results.tsv`: row for `5f060777…` has `completed_engines=63`, `total_engines=74`, `malicious=0`, `suspicious=0`,
    `policy_classification=clean`.
  - `virustotal-associations.tsv`: maps archive `codebase-memory-mcp-linux-amd64.tar.gz` (`599b1acb…`) to member binary `5f060777…`.
  - `virustotal-evidence-checksums.txt` lists `virustotal-associations.tsv`, `virustotal-results.tsv`, `virustotal-scan-set.tsv`; `sha256sum -c` on those
    three files → all `OK`, exit 0.
  - Note: the static VirusTotal table in the upstream README at `v0.13.0` still shows older hashes and links to `v0.11.0` evidence; for v0.13.0 the release
    notes and per-candidate TSVs are the applicable upstream statements. This is a documentation nuance, not a release failure.
- Conclusion: VirusTotal remains **upstream-reported only**; the digest-link match shows the referenced scan is for the binary we extracted, not that the
  scan verdict was independently retrieved.

## 8. Upstream benchmark and Smart CI claims (upstream-reported only)

Read only; none of these was replicated, and none is used as MyGRACE evidence. Sources: upstream `README.md` (Performance; Smart CI; release notes at
`v0.13.0`), `docs/BENCHMARK.md`, `docs/MEASURING_SAVINGS.md`, `docs/SMART_CI.md` from tag `v0.13.0`.

- **Token / call savings:** README reports a 31-repository preprint with **10× lower token use** and **2.1× fewer tool calls** vs file-by-file
  exploration (March 2026 backend measurements; points to arXiv 2603.27277), and an earlier five-query comparison of ~3,400 vs ~412,000 tokens for
  structural queries. README hedges these as scoped measurements ("can reduce", "see scoped measurements"), and `MEASURING_SAVINGS.md` requires paired,
  same-window, same-input measurements and warns not to turn one repository/model/machine result into a universal claim. Not replicated here.
- **v0.13.0 accuracy claim:** release notes score `CALLS` edges against compiler-derived truth on 120 repositories in 13 languages (vs main as of
  2026-11-13): precision 84.4% → 87.7%, recall 66.5% → 68.4%, wrong call edges ~233,000 → 174,000 (−25%), correct call pairs ~1.38M → 1.43M; only `CALLS`
  is judged. Not replicated here.
- **Language benchmark:** `docs/BENCHMARK.md` is the historical **v0.3.0** (March 1, 2026) benchmark; it does not measure v0.13.0. Not replicated.
- **Smart CI:** `docs/SMART_CI.md` marks it **experimental** (every answer carries `"experimental": true`); the test-narrowing layer applies only to
  C/C++ code following the repository's test-framework conventions/declared equivalents and requires a per-test coverage map produced by the adopter;
  otherwise the engine answers "run everything". The repository runs test narrowing on its own PRs by default; this is an upstream operational claim, not
  independently measured here.
- **Published backend timings** (README, Apple M3 Pro): Linux kernel full index ~3 min (28M LOC, 75K files → 4.81M nodes, 7.72M edges), Django full index
  ~6 s, Cypher query <1 ms, trace depth=5 <10 ms, dead-code detection ~150 ms. Upstream-reported, not replicated.

## 9. What was NOT verified

- VirusTotal verdict / absence of detections (no key, no lookup, no upload); only upstream TSVs and the digest linkage were inspected.
- Any benchmark, token/call-reduction, accuracy, or Smart CI claim in §8.
- Other release artifacts/platforms (darwin/windows/arm64/portable/ui aliases, MCPB bundles) — only linux-amd64 was examined.
- Source-code correctness, vulnerability freedom, or reproducibility by rebuilding CBM from source (no build was attempted); provenance is verified as a
  GitHub OIDC/Fulcio assertion only.
- Signature of the GitHub release/v0.2 attestation bundles; signature of the `gh` binary; cosign's own trust bootstrap beyond same-release checksum plus
  self-verification.
- CBM runtime behavior: no indexing, query, hook, daemon, watcher, write-tool, or network behavior was exercised in this task; upstream `install.sh` was not
  executed. (Phase-10 pilot details are separate: [pilot](codebase-memory-pilot.md).)
- SBOM package/content audit against the binary; audit of vendored libraries.
- Any dynamic or human security review / penetration test; no independent review was performed or claimed.
- MyGRACE package content/packaging (not re-run here; this report task added no repository files except this document and kept all downloads under `/tmp/cbm`).

## 10. Risks, limits and notes

- **Author-run, single machine, single day:** these results are not independent assurance; they are reproducible evidence of specific checks. Tools and
  bundles are from the public internet; availability and GitHub rate limits could change future runs.
- **Trust root:** Sigstore verification relies on cosign/gh validating Fulcio certificates against Sigstore's trust root and transparency log. The verified
  cosign identity is workflow-based (`refs/heads/main`), not a tag; the link to `v0.13.0` is the attested source commit
  `297cc707df4ec53f54e3abfe4e73713f545602a4` matching the tag ref. This proves which workflow/commit produced the artifact, not that the code is safe.
- **Bootstrap:** cosign's checksum came from the same release and its binary verified its own bundle; `gh` was checksum-verified only. Neither was
  installed from a package manager or verified by an independent channel.
- **VirusTotal:** absence of a key means "unverified", **not** "clean" and not "infected"; upstream-reported results are not endorsed.
- **Release-pipeline observations (no security/release problem found):** upstream release notes disclose "Passed on retry" (attempt 2); the `checksums.txt`
  SLSA invocation is also attempt 2, while the archive's `_build.yml` provenance is attempt 1. Both are covered by the verified signatures and are not
  treated as a failure.
- **Working state:** `/tmp/cbm` holds the extracted binary, bundles, tools and downloaded evidence; it is not part of the repository and must not be
  committed. No secrets or tokens were printed or written; gh was not authenticated.

## 11. Exact command log (selected; exit codes as observed)

Run from `/tmp/cbm` unless noted. Tool paths shortened to `cosign` = `/tmp/cbm/tools/cosign/cosign-linux-amd64` and `gh` =
`/tmp/cbm/tools/gh/gh_2.108.0_linux_amd64/bin/gh`.

| # | Command (abbreviated paths) | Exit | Result |
|---|---|---|---|
| 1 | `sha256sum cosign-linux-amd64` vs `cosign_checksums.txt` | 0 | `51c91de4…` match; `cosign version` → `v3.1.7` |
| 2 | `cosign verify-blob --bundle cosign-linux-amd64.sigstore.json --certificate-identity keyless@projectsigstore.iam.gserviceaccount.com --certificate-oidc-issuer https://accounts.google.com cosign-linux-amd64` | 0 | `Verified OK` |
| 3 | `sha256sum gh_2.108.0_linux_amd64.tar.gz` vs `gh_2.108.0_checksums.txt` | 0 | `09e70fd9…` match; `gh --version` → `gh version 2.108.0 (2026-12-16)` |
| 4 | `sha256sum cbm.tgz` | 0 | `599b1acb…` |
| 5 | `(cd verify-sha && sha256sum -c checksums-linux-amd64.txt)` | 0 | `codebase-memory-mcp-linux-amd64.tar.gz: OK` |
| 6 | `tar -tzvf cbm.tgz` | 0 | 4 members (binary, LICENSE, install.sh, THIRD_PARTY_NOTICES.md) |
| 7 | `sha256sum codebase-memory-mcp` | 0 | `5f060777…` (352,478,816 B) |
| 8 | `./codebase-memory-mcp --version` | 0 | `codebase-memory-mcp 0.13.0` |
| 9 | `cosign verify-blob --bundle dl-checksums.txt.bundle checksums.txt` | 1 | identity/issuer required in keyless mode |
| 10 | `cosign verify-blob --bundle dl-checksums.txt.bundle --certificate-identity https://github.com/DeusData/codebase-memory-mcp/.github/workflows/release.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com checksums.txt` | 0 | `Verified OK` |
| 11 | same as #10 with archive bundle and `cbm.tgz` | 0 | `Verified OK` |
| 12 | `gh auth status` | 1 | not logged into any GitHub host; no `GH_TOKEN`/`GITHUB_TOKEN` env names |
| 13 | `gh attestation verify cbm.tgz --repo DeusData/codebase-memory-mcp --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/_build.yml` (online, no `--bundle`) | 4 | gh auth required |
| 14 | same as #13 + `--bundle attestation-archive-slsa.json` | 0 | verified |
| 15 | same as #14 + `--format json` | 0 | 1 verified attestation; JSON includes SAN, commit, run, Rekor timestamp |
| 16 | `gh attestation verify checksums.txt --repo DeusData/codebase-memory-mcp --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/release.yml --bundle attestation-checksums-slsa.json` | 0 | verified |
| 17 | `gh attestation verify cbm.tgz --repo DeusData/codebase-memory-mcp --signer-workflow DeusData/codebase-memory-mcp/.github/workflows/release.yml --predicate-type https://spdx.dev/Document/v2.3 --bundle attestation-archive-spdx.json` | 0 | verified |
| 18 | `cosign verify-blob-attestation --bundle attestation-archive-slsa.json --certificate-identity https://github.com/DeusData/codebase-memory-mcp/.github/workflows/_build.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com --type slsaprovenance1 cbm.tgz` | 0 | `Verified OK` |
| 19 | same as #18 with `attestation-checksums-slsa.json`, identity `…/release.yml@refs/heads/main`, `--type slsaprovenance1 checksums.txt` | 0 | `Verified OK` |
| 20 | same as #18 with `attestation-archive-spdx.json`, identity `…/release.yml@refs/heads/main`, `--type spdxjson cbm.tgz` | 1 | invalid predicate type, expected spdxjson got `https://spdx.dev/Document/v2.3` (gh #17 verified instead) |
| 21 | `curl … /attestations/sha256:599b1acb…` | HTTP 200 | 4 attestations (release/v0.2 ×2, SPDX, SLSA v1) |
| 22 | `curl … /releases/tags/v0.13.0` | HTTP 200 | asset digests, published 2026-12-09T20:37:26Z, target_commitish `main` |
| 23 | `curl … /git/ref/tags/v0.13.0` | HTTP 200 | commit `297cc707…` = attested workflow/source commit |
| 24 | `(cd vt-evidence && sha256sum -c /tmp/cbm/dl-virustotal-evidence-checksums.txt)` | 0 | 3 files `OK` |
| 25 | env-name check; `ls` of VT config paths | 0 | no VT env var names; config paths absent |
| 26 | `openssl x509` on bundle certificates | 0 | SANs/issuers as recorded in §4–§5 |

## 12. Conclusion

Within the scope above, the linux-amd64 v0.13.0 archive's SHA-256 matches `checksums.txt` and the GitHub release API; its cosign signatures and the SLSA Build
L3 provenance for the archive and `checksums.txt` were verified cryptographically (offline bundles; signer `_build.yml`/`release.yml`; attestation source
commit equals the `v0.13.0` tag commit); the SPDX SBOM attestation was signature-verified via `gh`; and upstream's VirusTotal evidence TSVs are internally
consistent and cover the exact release assets examined. VirusTotal verdicts and all benchmark/Smart CI claims remain **upstream-reported only** and are not
endorsed. No genuine security or release problem was found in the evidence examined; no conclusion is drawn beyond it. This is an author-run verification,
not independent assurance; the remaining limits are listed in §9–§10.
