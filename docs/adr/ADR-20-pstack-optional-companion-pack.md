# ADR-20 — pstack as an optional companion workflow pack

- **Status:** Accepted — Phase 2 productized installer (2026-12-17, after v4.22.0)
- **Context:** pstack (`cursor/plugins/pstack`, MIT, snapshot **0.15.51**,
  upstream commit `52d0bb07a1618e8b5e097efa206f5f5352ae5898`, 2026-12-16) is a
  Cursor-origin methodology pack: 60 skills, 22 playbooks behind `poteto-mode`,
  24 engineering principles, verification/formal-verification generators,
  `swarm`/`arena`/`interrogate` delegation patterns, decision trails and prose
  cleanup skills. It overlaps MyGRACE's goals (rigor, proof, verification,
  parallel work, less slop) but assumes Cursor tools, model slugs and artifact
  locations (`.cursor/skills`, `.cursor/rules`, Cursor transcript paths).
  MyGRACE uses its own indexes, contracts, verification/trust gates, DSH/opencode
  skill delivery and Agent Teams. Wholesale adoption in the core skill set
  would create a second source of truth and inflate the default catalog.
- **Decision:** treat pstack as an **optional companion workflow pack**, not as
  a MyGRACE core dependency. It is installed explicitly with
  `mygrace setup install --pstack` from a pinned archive shipped by MyGRACE;
  only one launcher skill appears in the DSH catalog. MyGRACE core skills,
  counts, gates, CLI/MCP and trust semantics remain unchanged. The PoC
  validated read-only and single-agent code workflows; Phase 2 productized the
  installer and kept the adapter/bridge thin.

## Status and scope

Completed:

- `docs/harness/pstack-dsh.md` — DSH adapter: tool/model/file/security mapping.
- `skills/pstack/SKILL.md` — bridge skill; loads the pack on demand. The 60
  pstack skills are not registered individually in the DSH catalog.
- PoC install under `~/.dsh/pstack-pack` with version/commit metadata,
  upstream LICENSE and the adapter copy; one read-only investigation recorded
  in `docs/pstack-poc.md` and one single-agent feature pilot recorded in
  `docs/pstack-code-poc.md`.
- Phase 2 installer: `mygrace setup install --pstack` (ADR-7 installer module)
  extracts the pinned archive to `$DSH_HOME/pstack-pack`, installs the single
  rewritten bridge skill to `$DSH_HOME/skills/pstack`, refuses unmanaged or
  differently pinned directories, supports `--dry-run`, idempotent reinstall
  and `--uninstall --pstack`. Tests/lint cover it; core 17 skills unchanged.
- Pack archive `packages/pstack-pack/assets/pstack-0.15.51.tgz`, manifest,
  MIT license and `THIRD_PARTY_NOTICES.md` entry; pinned, no auto-update/network.
- Agent Teams panel pilot: two DSH workers (disjoint source/test files) fixed
  `selectActiveSessionCwd` to scan all retained main-view rows; trust-gated
  `mygrace verify --module M-INSTALL` passed after the human trust checkpoint.
  Evidence and limits: `docs/pstack-agent-poc.md`.
- Verification bridge and formal/statechart opt-in mapping:
  `docs/harness/pstack-verification-bridge.md` (also shipped in the pack as
  `PSTACK_VERIFICATION_BRIDGE.md`) maps pstack verification generators into the
  MyGRACE verification kit and forbids `.cursor` outputs, automatic toolchain
  installs and formal gates. The bridge/adapter and pack archive are updated.
  The verification-generator pilot and an opt-in scratch TLA+ statechart pilot
  ran on 2026-12-17 (`docs/pstack-verification-poc.md`); they exposed the
  feature-map `#n` duplicate lint bug (fixed in v4.23.0) and a cumulative-stock
  model counterexample in the demo-store (fixed in v4.23.1, with the frozen
  catalog and whitespace-parsing gaps found by the verification pilot).
- First-class `M-PANEL` module and verification entry plus the Agent Teams
  multi-main-view tests; see `docs/pstack-phase3.md`.

Out of scope for this ADR/phase (future decisions):

- Core `skills/mygrace/grace-*` changes or skill-count changes; no new
  `M-PSTACK` module/command/MCP tool. The installer extends `M-INSTALL`.
- A separate DSH provider package (`packages/dsh-skill-pstack`) — the PoC
  showed the copy-based bridge + external pack is sufficient; a provider can
  replace it later without changing the pack contract.
- A persistent formal toolchain and generated formal skill kept in sync remain
  future; the opt-in pilot used a scratch-only pinned TLA+ jar and reported its
  counterexample without installing tools or changing demo-store. The Agent
  Teams multi-worker code scenario and trust-gated `mygrace verify` are complete
  (`docs/pstack-agent-poc.md`); the panel module and Phase 3 bridge are recorded
  in `docs/pstack-phase3.md`; the Phase 4 pilots are in
  `docs/pstack-verification-poc.md`.
- Cursor Automations/Bugbot/cloud agents, Cursor model routing
  (`~/.cursor/rules/pstack-models.mdc`), `cursor-team-kit` dependencies,
  `watch-pr`/shipping automation, formal TLA+/Lean runs and multi-model panels.

## Boundaries and invariants

1. **MyGRACE remains the system of record.** Indexes, requirements, contracts,
   phases, verification files, trust record and decisions live in `docs/` and
   `.mygrace/`. pstack plans/todos are ephemeral; `poteto-mode` steps must route
   through MyGRACE's planning/verification/execution skills for governed work.
2. **No `.cursor` writes.** pstack generators that would write
   `.cursor/skills/verify-*`, `.cursor/rules/pstack-models.mdc` or `.cursor`
   feature maps are adapted: verification output belongs in the MyGRACE
   verification kit (`docs/verification/PLAYBOOK.md`, feature maps, scenario
   scripts, `V-M-*`, `<module-checks>`/evidence); model choices belong to
   DSH/MyGRACE config, not Cursor rules.
3. **Trust and safety override pstack autonomy.** pstack permits many external
   actions; in MyGRACE, project-declared commands stay trust-gated, network/
   install/login/update and irreversible actions need explicit user intent, and
   no Cursor-only feature is silently enabled. pstack output and scripts are
   untrusted external content.
4. **Semantic markup is load-bearing.** `no-comments`/`comment-sicko` must
   exempt MyGRACE markers (`MODULE_CONTRACT`, `MODULE_MAP`, `CHANGE_SUMMARY`,
   `START_BLOCK`/`END_BLOCK`, XML annotations, contract doc comments).
   `no-prose`/`correct`/`reflect` may improve validators/tests/AGENTS but must
   not delete contracts or rewrite indexes without controller ownership.
5. **Delegation discipline.** `swarm`/`arena`/`interrogate` map to DSH
   subagents/Agent Teams with disjoint write scopes and controller-owned
   indexes/trust; no concurrent global writes. Model panels run only when
   models are actually available; otherwise `inherit-parent` and honest limits.
6. **License and distribution.** pstack is MIT (Copyright 2026 Lauren Tan).
   Since Phase 2 the pinned archive is distributed inside the optional
   `packages/pstack-pack` assets and extracted only on explicit opt-in; the
   archive preserves upstream LICENSE and attribution, and
   `THIRD_PARTY_NOTICES.md` carries the notice. The MyGRACE adapter and bridge
   are original MyGRACE material. This ADR is not legal advice.
7. **Human trust checkpoint.** Productization edits `M-INSTALL`/`V-M-INSTALL`
   docs/scenarios; a human reviews and re-records `mygrace trust` before
   trust-gated verification. The installer never records trust itself.

## Activation policy

pstack is off by default. It is enabled per session by an explicit user
request, by a session-start prompt that authorizes the MyGRACE + pstack workflow,
or by `pstack: enabled` in the project's `AGENTS.md`. Installation alone does
not activate it, and a previous session's authorization does not carry over.
The owner chose manual startup prompts over automatic AGENTS/guard injection;
the copy-paste prompt lives in `docs/harness/pstack-startup-prompt.md`.

## Install model (Phase 2)

- Explicit opt-in only: `mygrace setup install --pstack`; no network, no
  auto-update/auto-install. It needs the DSH profile patch and system `tar`.
- Extracts `packages/pstack-pack/assets/pstack-0.15.51.tgz` (full upstream pack
  plus `DSH_ADAPTER.md` and `PSTACK_PIN.json`) to `$DSH_HOME/pstack-pack`.
- Installs `skills/pstack/SKILL.md` to `$DSH_HOME/skills/pstack/SKILL.md` and
  rewrites the pack path in the bridge for the selected DSH home (default
  `~/.dsh`).
- Refuses an existing unmanaged or differently pinned `pstack-pack` without
  overwriting it; reinstall is idempotent; `--dry-run` writes nothing;
  `--uninstall --pstack` removes only the managed pack and bridge. Uninstall
  without `--pstack` leaves the optional pack alone.
- Core installer still installs the 17 `mygrace-*` skills and MCP row as
  before; pstack adds one optional `pstack` skill to the DSH catalog. The
  bridge's manual PoC commands are retained in `docs/pstack-poc.md` for history.

## Consequences

- Users can install/remove the pinned pstack workflow pack explicitly without
  changing MyGRACE's core gates, module/command/tool counts or default 17-skill
  set.
- The MyGRACE release tarball grows by the compressed pinned pack (about 3.2 MB)
  plus the bridge; installation is opt-in and the full pack stays out of the
  default skill catalog.
- The adapter may lag upstream pstack. Version/commit pinning, archive hash and
  explicit update review are required; no auto-update is provided.
- The installer has a new dependency on `tar` for the opt-in extraction and
  POSIX-focused tests; Windows behavior needs a manual check if used there.
- Phase 2 leaves verification-bridge/Agent Teams/trust-gated verification as
  follow-up pilots; if pstack proves unsuitable, removing the bridge and
  `~/.dsh/pstack-pack` (or the archive from the package) fully rolls it back.
