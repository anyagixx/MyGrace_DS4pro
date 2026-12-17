# ADR-20 — pstack as an optional companion workflow pack (PoC)

- **Status:** Proposed / PoC (2026-12-17, after v4.22.0)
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
  a MyGRACE core dependency. A thin DSH adapter and a single launcher skill load
  the pinned external pack on demand. MyGRACE core skills, gates, CLI/MCP and
  trust semantics remain unchanged. The PoC installs the full upstream pack in a
  separate namespace (`~/.dsh/pstack-pack`), exposes one bridge skill
  (`~/.dsh/skills/pstack`), and exercises one read-only task under MyGRACE.

## Scope of this PoC

In scope:

- `docs/harness/pstack-dsh.md` — DSH adapter: tool/model/file/security mapping.
- `skills/pstack/SKILL.md` — launcher bridge installed as `pstack` in DSH. It
  points to the external pack; pstack skills are not individually registered in
  the DSH catalog (avoids 60 extra catalog entries during evaluation).
- Local pack install under `~/.dsh/pstack-pack` with version/commit metadata,
  upstream LICENSE and MyGRACE's adapter copy.
- One read-only investigation run through `poteto-mode` + the investigation
  playbook, recorded in `docs/pstack-poc.md`.
- ADR (this file), license/attribution note and install/rollback instructions.

Out of scope (future phases):

- Core `skills/mygrace/grace-*` changes, skill-count changes or new CLI/MCP
  tools. No `M-PSTACK` module or verification entry is created for the PoC.
- Full code-writing playbooks, Cursor Automations/Bugbot/cloud agents, Cursor
  model routing (`~/.cursor/rules/pstack-models.mdc`), `cursor-team-kit`
  dependencies, `watch-pr`/shipping automation, formal TLA+/Lean runs and
  multi-model panels.
- Packaging the pack as `packages/dsh-skill-pstack` or a `setup install --pstack`
  option. If the PoC succeeds, that becomes the productization path; the pack is
  pinned and opt-in, with no automatic install/update.

## Boundaries and invariants

1. **MyGRACE remains the system of record.** Indexes, requirements, contracts,
   phases, verification files, trust record and decisions live in `docs/` and
   `.mygrace/`. pstack plans/todos are ephemeral; `poteto-mode` steps must route
   through MyGRACE's planning/verification/execution skills for governed work.
2. **No `.cursor` writes.** pstack generators that would write
   `.cursor/skills/verify-*`, `.cursor/rules/pstack-models.mdc` or
   `.cursor` feature maps are adapted: verification output belongs in the
   MyGRACE verification kit (`docs/verification/PLAYBOOK.md`, feature maps,
   scenario scripts, `V-M-*`, `<module-checks>`/evidence); model choices belong
   to DSH/MyGRACE config, not Cursor rules.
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
6. **License.** pstack is MIT (Copyright 2026 Lauren Tan). The PoC does not
   vendor pstack into the MyGRACE package; the external pack keeps its LICENSE.
   Any future vendored/provider distribution must preserve copyright/license
   and update `THIRD_PARTY_NOTICES.md`. This ADR is not legal advice.

## Install model (PoC)

The pack is pinned by version and upstream commit. Installation is explicit and
local; no auto-update. The bridge skill lives in the repo and is copied to
`~/.dsh/skills/pstack/SKILL.md`; the pack is copied to `~/.dsh/pstack-pack/`
along with `PSTACK_PIN.json` and the adapter copy. Full commands and rollback
are recorded in `docs/pstack-poc.md`. A future product version should use a
separate provider package and explicit setup flag, never the core skill
directory.

## Consequences

- Users can invoke pstack's rigorous workflow from DSH inside a MyGRACE-governed
  project without changing MyGRACE's core gates or asking the model to discover
  60 new skills.
- The bridge adds one optional skill to the DSH catalog and 8 MB of external
  pack state outside the repo; MyGRACE release artifacts and trust record are
  unchanged.
- The adapter may lag upstream pstack. Version/commit pinning and explicit
  update review are required.
- If the PoC shows value, Phase 2 should productize the pack/provider and
  verification bridge; if not, removing the bridge and `~/.dsh/pstack-pack`
  fully rolls it back.
