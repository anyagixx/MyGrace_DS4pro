# Phase-10 independent cross-family static review — Qwen4 Max

- **Reviewer:** Qwen4 Max (`qwen4-max`), **Qwen family** (Alibaba); different family from the DeepSeek implementer.
- **Method:** direct Qwen4 Max call via the local DSH Qwen subscription plugin (qwen.ai subscription account already signed in); no shared conversation context, no implementer-supplied verdict accepted on faith; **static review only — no commands were executed by the reviewer**.
- **Round 1:** head `516c10da52fa8566edc5ea608aed676f1e80bad8` (v4.30.3); verdict **partial**, `INDEPENDENT: yes`; input diff `d70fdea..516c10d` + docs (no SECURITY/README/package full files), 87,271 input / 4,964 output tokens.
- **Round 2:** head `81be396d917312686e702d5ad96875ecfbe29d3f` (docs-only on code head `516c10d`); verdict **partial**, `INDEPENDENT: yes`; full diff + full SECURITY/README/AGENTS/CHANGELOG/package.json/packet, 175,226 input / 6,710 output tokens. Findings B1–B4 + L-new-1..3 were addressed in the next docs commit; final round recorded below when available.
- **Limits (explicit):** this is a static cross-family review of the supplied diff/docs, **not** dynamic independent verification or a pen-test; the reviewer could not run tests, inspect the release tarball, or audit upstream CBM. It must **not** be recorded as satisfying `--require-independent` or Phase-6 dynamic verification. The Qwen subscription/account credentials were not exposed; only the model response is recorded.
- **Independence:** Qwen is a different model family; however the reviewer read the implementer's review documents as materials, and static review alone is not a substitute for dynamic independent verification.

## Round 1 — verdict partial (head 516c10d)

```text
REVIEWER_MODEL: qwen4-max
REVIEWER_FAMILY: qwen
RELATIONSHIP: independent (different family from implementer deepseek; no shared context, no implementer-supplied verdict accepted on faith)
HEAD_REVIEWED: 516c10da52fa8566edc5ea608aed676f1e80bad8
VERDICT: partial
INDEPENDENT: yes

FINDINGS:

- [medium] src/grace-code-memory.ts:~590–630 (`killChild`, inside `executeCodeMemory`) — the timeout/output-cap kill is NOT a hard bound for descendants that leave the process group. Evidence: the only descendant kill is `process.kill(-child.pid, "SIGKILL")` plus `child.kill("SIGKILL")`; `detached: process.platform !== "win32"` (~line 540) puts only the direct child in a new group. A CBM-spawned helper that calls setsid()/double-forks (plausible: bridge §"Ограничения" says "CBM CLI может внутренне поднимать временный runtime/daemon") survives SIGKILL of the group and keeps the inherited stdout/stderr write ends open. The adapter then destroys its read ends at +250 ms (`finish()`), so the orphan gets EPIPE/SIGPIPE only if it writes again; a silent holder can persist indefinitely after MyGRACE exits. The regression test proves only the same-group case: test/grace-code-memory.test.ts FAKE_SCRIPT `hang-descendant` spawns with `{stdio:["ignore","inherit","inherit"]}` and no `detached`, i.e. it stays in the killed group. So V-M-CODE-MEMORY scenario-4 ("hard settle bound") and fresh-self-review finding #2 ("Fixed … POSIX detached process group + group kill") are true for the *promise*, overclaimed for *descendant cleanup*. Smallest fix: state the residual explicitly in V-M-CODE-MEMORY note-2 / bridge / SECURITY ("group-kill does not reach setsid/double-forked descendants; this is not a sandbox"), and add a fake-binary case with `detached:true` in the holder to document actual behavior. No code change strictly required if documented honestly.

- [medium] docs/reviews/Phase-10-independent-review-packet.md:1–40 vs head — the packet a cross-family reviewer is told to follow is stale and internally inconsistent with v4.30.3. Evidence: title "(v4.30.1)", "**Ревизия:** `9f03617` (`v4.30.1`)", "Фикс `9f03617` — только порядок валидации radar-версии, не CBM-адаптер", verdict template `Head: 9f036172099ab5b64a67cda95479953a833754c4`, scope table "package.json 4.30.1". But the supplied diff contains the CBM adapter fixes attributed to v4.30.2/v4.30.3 elsewhere (src/grace-code-memory.ts `settleAfterKill`/group kill; src/grace-doctor.ts:168 adding `status.codebaseMemory`; src/grace-integrations.ts:~702 `probeVersion(bin, settings.timeoutMs, env)`), and docs/verification/V-M-DOCTOR.xml note-2 explicitly labels the doctor fix "v4.30.2". Also the packet's real-binary smoke uses `query search_graph --args '{"query":"resolveIntegration","format":"json"}'` while pilot §4 and bridge use `name_pattern` for `search_graph` — unverified argument shape presented as a working command. Consequence: a reviewer following the packet literally reviews the wrong revision and may record a verdict against a pre-fix tree. Smallest fix: update packet head/revision/tag to 516c10d (v4.30.3), drop the "only radar ordering" sentence, correct the smoke args to the pilot-verified `name_pattern` form (or mark it unverified).

- [medium] docs/modules/M-CODE-MEMORY.xml note-3; docs/codebase-memory-pilot.md §"Что проверялось"/§"Метод"; docs/adoption.md v4.30.0 bullet; docs/decisions/Phase-10.md D2 + "Independent verification"; docs/reviews/Phase-10.md R6 — numeric evidence drift that the project's own validators do not catch. Evidence from the diff: adapter tests are stated as "40 tests / 397 expects" (module note-3, pilot ×2), "40 fake-binary tests" (adoption), "40 fake-binary adapter tests, 106 config/integration/doctor tests" (decisions), while V-M-CODE-MEMORY evidence and V-M-INTEGRATIONS evidence say 41/400 and 107 (707 expects); decisions "Accepted risks" says coverage 91.43/87.13 and Phase-10.md R6 says "1138 tests/51 files", vs 1140 and 91.35/87.12 in scorecard/function-matrix/architecture. This is precisely the class the fresh self-review claimed to have closed (finding #6/#7 "stale command count docs", "pilot count inaccuracies"). Smallest fix: single-source these counts (or sweep the five files) and extend scripts/validate-docs.ts to check test/expect/coverage numbers, not just command/skill counts.

- [medium] docs/harness/codebase-memory-bridge.md §"Trusted operator configuration"; SECURITY.md anchor referenced there; docs/security-self-audit.md Phase-10 addendum — the central residual-risk claim cannot be verified from the supplied materials. The diff contains no SECURITY.md hunk and no README/AGENTS/CHANGELOG/package.json hunks, although MATURITY/architecture/packet assert those were updated (21 commands, `#optional-codebase-memory-mcp-adapter-v4300` anchor, version 4.30.x). I therefore cannot confirm (a) the trust-gate-free execution of project-relative `integrations.*.bin` is actually documented in SECURITY.md, (b) the anchor resolves, (c) no CBM asset entered package.json `files`. Given the review packet itself flags this as the top medium risk, an independent pass on documentation honesty is not possible without those files. Smallest fix: include SECURITY.md/README/AGENTS/CHANGELOG/package.json diffs (or the files) in the packet before any `verdict=pass` is recorded.

- [low] src/grace-code-memory.ts:~245–275 (`normalizeRequest`) — the 64 KiB guarantee holds only for string `--args`. For the programmatic object path (`parseArgsObject` returns `raw` when `isPlainRecord(raw)`), the size check happens after `JSON.stringify(args)`; a deeply nested or multi-hundred-MB caller-supplied object is fully serialized before rejection, and a cyclic object throws only via the stringify catch. Not reachable from the CLI (args arrive as a string, pre-checked with `Buffer.byteLength`), so this is API-hardening, not an exploitable path. Smallest fix: cheap depth/keys guard or incremental size accounting before stringify; document that the cap is enforced pre-parse only for the CLI string form.

- [low] src/grace-code-memory.ts:~300–330 (`contentTextOf`) + ~430 (`parseCodeMemoryEnvelope`) — envelope validation is laxer than the contract implies. `contentTextOf` silently `continue`s over non-record blocks and non-text blocks, and `structuredContent` is returned without any shape check, so `{"structuredContent": 42}` or `{"content":[{}] , "structuredContent":"x"}` are accepted as success payloads. Tests cover `structuredContent:null` and image-only content but not scalar/garbage structuredContent. Impact is limited (output is declared untrusted reference), but M-CODE-MEMORY's "defensive envelope parsing" reads stronger than the code. Smallest fix: require `structuredContent` to be a record/array, or add a note that any JSON value is passed through as untrusted data; add one negative test.

- [low] src/grace-code-memory.ts:~640–660 (`child.stdin?.on("error", () => {})` and `stdin.end` in try/catch) — stdin write failures are swallowed unconditionally. If CBM exits before consuming stdin (EPIPE) and still prints a valid envelope with exit 0, the adapter reports success for a call whose arguments were never read. The fake binaries always read stdin to `end`, so no test exercises partial/no-read stdin. Smallest fix: record a `stdinFailed` flag and surface it as a note (status) or degrade to CBM_TOOL_ERROR when the child exited 0 without consuming input; add a fake mode that exits without reading stdin.

- [low] src/grace-code-memory.ts:~700–760 (`listingRecognized` table fallback) — the plain-table parser is whitespace-heuristic and can mis-attribute columns. `rootPath = tokens.slice(1,-1).join(" ")`, `branch = tokens.at(-1)` assumes exactly one trailing token and no spaces in the project name; a branch containing whitespace or a name with spaces yields silently wrong `name/rootPath/branch`. It also treats any line matching `/^\s*projects:\s*\d+/` as a header regardless of tool. Only the canonical 3-column single-token case is tested (`mode:"table"`). Since status output is advisory this is low severity, but it is presented as "conservative" parsing of real 0.13.0 output while only one real shape was observed. Smallest fix: require the `(cols: …)` marker to match the expected column set exactly, else return `recognized:false` (note) instead of guessing; add a fixture with a spaced root path.

- [low] src/grace-code-memory.ts:~560–575 (`timer.unref()`) + `settleAfterKill` — the timeout timer is unref'd while child pipe handles normally keep the loop alive; if the child exits and all streams close but a `close` event is somehow missed, an unref'd timer will not keep the process alive to fire, and conversely the 250 ms `settleTimer` is *not* unref'd, so it can extend process lifetime by up to 250 ms after the decision. Minor, but the asymmetry is undocumented and untested. Smallest fix: comment the intent, or unref both and rely on the awaited promise.

- [low] src/grace-code-memory.ts query path (`queryCodeMemory` → `runCodeMemoryInvocation`) — no per-invocation audit record. ADR-11 lint providers get timeout+audit; the CBM adapter spawns an operator-configured binary with agent-supplied JSON and writes nothing to `.mygrace/audit.log`. Not claimed anywhere, so not an overclaim, but it weakens the "governed entrypoint" framing in decisions D4. Smallest fix: either add an audit line (tool, bin, source, exit, duration) or state explicitly in the bridge that CBM queries are not audited.

- [low] test/grace-code-memory.test.ts (`posixTest` gating) + test/grace-integrations.test.ts `makeFakeCodebaseMemory` win32 branch — Windows coverage is thinner than "cross-platform" suggests. All spawn/timeout/cap/env/CLI-envelope cases are POSIX-skipped; on win32 the integration fixture creates a `.cmd` but the only non-POSIX probe test uses `process.execPath`, so `.cmd` resolution/probing is created-but-unexercised, and Windows descendant/kill semantics are untested (V-M note-2 admits "untested descendant behavior"). Also `expect(child.PATH).toBe("")` asserts an empty PATH rather than a realistic scrubbed PATH. Honest but incomplete; the fresh review already flags `.cmd` as unproven. Smallest fix: add a win32-gated test that actually probes the generated `.cmd`, and label Windows support "unverified" in MATURITY/bridge rather than only in a V-M note.

- [low] docs/reviews/Phase-10.md R6 / docs/decisions/Phase-10.md D7 vs docs/plans/Phase-10.xml — release/version bookkeeping is muddled: plan and decisions say "release v4.30.0", packet says v4.30.1, MATURITY/scorecard/function-matrix say v4.30.3, and Phase-10 is marked `status="done"` with freeze at v4.30.3 while independent review is NOT PERFORMED. Not dishonest (each doc states NOT PERFORMED), but a reader cannot tell which artifact the acceptance gates were measured on. Smallest fix: one "current version / measured-at revision" line per evidence doc.

VERIFIED_FROM_MATERIALS:
- Allowlist boundary is structurally sound and default-deny: `READ_ONLY`/`BLOCKED` Sets, `normalizeRequest` rejects non-string, empty, trimmed-unknown and blocked names before `resolveIntegration` and before any spawn; `CBM_READ_ONLY_TOOLS` has exactly the 13 names listed in bridge/M-CODE-MEMORY and they are disjoint from the 4 blocked names (asserted in test "exposes exactly the 13 read-only tools and 4 blocked write tools"). Refusal-before-spawn is proven non-tautologically by asserting the fake binary's marker log never appears (`existsSync(fake.log) === false`) for blocked/unknown/invalid-args/disabled cases — that is a real oracle, not a restatement of the constant.
- No shell interpolation: argv is the fixed shape `[bin,"cli","--quiet","--json",tool]`, `shell:false`, `windowsHide:true`; tool names come only from the allowlist; args travel exclusively on stdin. The spaces-in-path + `; touch /tmp/...` payload test checks argv equality and exact stdin bytes, which does demonstrate argv-only behavior.
- Prototype-pollution posture is adequate for this data flow: `isPlainRecord` requires `Object.prototype`/null proto, `hasOwn` uses `Object.prototype.hasOwnProperty.call`, args are shallow-copied so injection cannot mutate caller objects (tested), and `__proto__` from `JSON.parse` becomes an own data property that is never merged into a live prototype. No recursive merge exists.
- Project handling: `args.project` wins over `--project`, injection only when absent, control-character rejection on both paths, and the post-injection 64 KiB re-check is genuinely tested with a near-limit blob ("after project injection").
- Env scrubbing is delegated to the existing `integrationChildEnv({}, options.env)` and the test asserts MYGRACE_*/OPENAI/ANTHROPIC/AWS secrets absent while DISABLE_TELEMETRY/DO_NOT_TRACK/ARCHIFY_UPDATE_CHECK_DISABLED are forced — consistent with ADR-9 and with the probe-env fix now passing `env` into `probeVersion`.
- Exit-code/envelope mapping matches the documented table in code: preconditions EXIT.USAGE(2) for unavailable/unsupported/not-allowed/invalid-args, EXIT.FINDINGS(1) for tool error/timeout/invalid output; `codeMemoryStatus` forces `exitCode=OK, ok=true` even for warning findings, and CLI tests assert real process exit statuses (0/1/2) plus JSON `error.code`, not just internal objects.
- Config surface matches docs: defaults `auto/null/">=0.13 <0.14"/30000`, key allowlist `CODEBASE_MEMORY_KEYS`, unknown-key/type/range/timeout validation errors asserted in test/grace-config.test.ts; detection order config→MYGRACE_CODEBASE_MEMORY_BIN→PATH with executable name `codebase-memory-mcp`, no pack/npx fallback, and hint explicitly avoids "setup install".
- Doctor visibility fix is real (src/grace-doctor.ts entries now include `status.codebaseMemory`) and the new doctor test asserts detail text, `warning:true`, and the INTEGRATION_UNAVAILABLE warning with hint content; the unchanged agentReach/trendradar rows are disclosed rather than claimed fixed.
- CLI wiring/count claims are consistent across grace.ts registration, M-CLI notes, V-M-CLI scenario-1, architecture layering (21) and graph-index dependency addition; MCP catalog file is untouched, supporting "MCP stays 23".
- Documentation honesty is largely good and unusually explicit: DSH-not-a-client, write tools really write (expanded pilot), Lens screenshot shows onboarding only, cross-repo failed with the exact upstream error, checksum≠provenance, upstream 10x/2.1x/SLSA/cosign/VirusTotal unverified, `Independent: no` on both same-family reviews, and the R5 installer dry-run process violation is recorded rather than hidden. The expanded pilot's corrected counts (449/8,110/19,111 vs 458/8,315/19,708, DB 8,334/19,726) are self-consistent and explain the delta.
- Two unrelated fixes ride along and look correct/benign: radar version normalization moved before network fetch (usage error independent of connectivity), and guidance test cleanup now awaits `server.stop` + retries rmSync for Windows EBUSY.

NOT_VERIFIED / LIMITS:
- I executed nothing. All test counts (41/400, 107/707, 148, 1140/51), coverage (91.35/87.12), verify 42/42, `ci --tests`, lint/frozen, validators, pack-smoke and release assets are implementer claims I could not reproduce; several are mutually inconsistent (see finding above).
- Whether the 13 names are exactly CBM 0.13.0's read-only set, and whether `query_graph` is server-side read-only, cannot be established from these materials. The only support is the same-family reviewer's assertion that CREATE/SET/DELETE/DETACH DELETE/MERGE are rejected; no upstream schema/source is supplied. `query_graph` accepts arbitrary Cypher from agent-controlled `--args`, so the read-only guarantee for that tool rests entirely on upstream enforcement — an unverified trust assumption, not a MyGRACE-enforced boundary. Same for `detect_changes`/`compare_graphs`/`check_index_coverage` possibly writing cache/sidecars.
- SECURITY.md, README.md, AGENTS.md, CHANGELOG.md, package.json, scripts/validate-docs.ts, grace-integrations.ts `probeVersion`/`integrationChildEnv` bodies, grace-test.ts `runCommandOutcome`, and docs/freeze.json are not in the supplied diff; claims about them (anchor, counts, tarball contents, scrubbing implementation, freeze hashes) are unverified.
- Real-binary behavior beyond the lead's `status` + `search_graph` smoke: the other 11 allowlisted tools, all error paths, table output for other tools, Windows/macOS/arm64, hooks/daemon/Lens interactive, cross-repo, IaC at scale, upstream security pipeline — all unverified (and mostly declared out of scope).
- Actual descendant cleanup on timeout (setsid case), Windows kill/settle semantics, and `.cmd` probing are untested in the supplied suite.

NOTES:
- Why `partial` and not `pass`: the adapter's core boundary (default-deny allowlist, pre-spawn refusal, argv-only, stdin args, scrubbed env, coded exits) is well built and non-tautologically tested, and I found no high-severity escape or write path in the supplied code. But I cannot support a clean pass because (a) the "hard timeout bound" claim overstates descendant cleanup, (b) the review packet points at the wrong revision and contains an unverified smoke command, (c) headline evidence numbers contradict each other across five documents, and (d) the SECURITY/README/package.json material needed to validate the top residual risk and the "no binary shipped" gate was not supplied. None of these require redesign; all are small, concrete fixes.
- Why not `fail`: nothing in the diff shows a mutating tool reaching spawn, a shell fragment reaching argv, a secret reaching the child, or a core gate depending on CBM. The project-relative `integrations.*.bin` execution without a trust gate is a real risk but is a pre-existing ADR-9 pattern, explicitly accepted and (per the diff's own references) documented; I treat it as accepted-with-disclosure rather than a Phase-10 blocker — conditional on my actually seeing SECURITY.md, which I could not.
- On independence: I am a different model family from the implementer, had no prior context, and did not adopt the same-family reviewers' conclusions — indeed I disagree with two of their "Fixed"/"verified" framings (descendant kill completeness; `query_graph` read-only being treated as established). However, an honest cross-family review recorded from static materials alone should be labeled as such: if this is written into V-M-CODE-MEMORY, record `verifierModel: qwen4-max`, `verifierFamily: qwen`, `verdict: partial`, plus an explicit limitation "static review, no command execution; SECURITY.md/README/package.json not supplied; upstream CBM tool semantics unverified". Do not upgrade to `pass` on my behalf, and do not treat this as a security audit or pen-test.
- Suggested smallest path to a recordable pass: (1) fix packet head→516c10d and the `search_graph` smoke args; (2) reconcile 40/397→41/400, 106→107, 1138→1140, 91.43/87.13→91.35/87.12 in module/pilot/adoption/decisions/reviews; (3) add one sentence to V-M-CODE-MEMORY note-2 + bridge + SECURITY that group-kill does not reach setsid/double-forked descendants and that `query_graph` read-only relies on upstream Cypher enforcement (unverified); (4) supply the SECURITY/README/AGENTS/CHANGELOG/package.json diffs; (5) optionally add the detached-holder and no-stdin-read fake modes. Then re-freeze with human trust.
```

## Round 2 — re-review after fixes (head 81be396)

# Qwen4 Max — independent re-review, MyGRACE Phase-10 (v4.30.3)

**Reviewer:** Qwen4 Max (Qwen family) · **Implementer family:** deepseek · no shared context, no implementer-supplied verdict adopted
**Head reviewed:** `81be396d917312686e702d5ad96875ecfbe29d3f` (docs-only on top of code head `516c10d`)
**Method:** static review of the supplied diff + full SECURITY/README/AGENTS/CHANGELOG/package.json/packet. **No commands executed.**

```text
VERDICT: partial
INDEPENDENT: yes
```

Not a rubber-stamp: medium findings 1 and 4 are resolved, finding 2 is *mostly* resolved but the packet still points at a missing artifact, and finding 3 is only partially reconciled — several current-state counts in the supplied materials still contradict each other, including one inside `docs/architecture.md` that the project's own truth-gate claims to enforce. Two new low/medium documentation defects were found that did not exist in my first pass. None is a code/security blocker; all are cheap doc fixes.

---

## 1. Disposition of the four medium findings

### M1 — "hard timeout bound" overclaim → **RESOLVED (documentation), residual risk correctly bounded**

Evidence checked against code, not just prose:

- `src/grace-code-memory.ts` `executeCodeMemory()`: `detached: process.platform !== "win32"`; `killChild()` does `process.kill(-child.pid, "SIGKILL")` with a direct-child fallback; `settleAfterKill()` arms a 250 ms `setTimeout(() => finish(null))`; `finish()` destroys `stdin/stdout/stderr`. So the *promise* is genuinely bounded and same-group pipe holders are killed.
- The overclaim is gone from every place I flagged:
  - `docs/modules/M-CODE-MEMORY.xml` note-2: "POSIX group-kill does not reach setsid/double-forked descendants: the promise is bounded (250 ms settle), but a detached silent holder can outlive the call; this is not a sandbox."
  - `docs/verification/V-M-CODE-MEMORY.xml` note-2: same, plus "Windows descendant behavior is untested".
  - `docs/harness/codebase-memory-bridge.md` §"Остаточные ограничения безопасности": explicit setsid/double-fork survivor + container/user isolation advice.
  - CHANGELOG 4.30.2 wording is now scoped to "settle within a 250 ms bound", not "descendants are cleaned up".

Residual (accepted, documented, **not** a blocker): a `setsid` descendant can survive; `CBM_TIMEOUT` message says "did not finish within N ms" while the child may have been killed for output-cap first (`outputTooLarge` path also calls `killChild`+`settleAfterKill`, and `runCodeMemoryInvocation` checks `timedOut` before `outputTooLarge`). Ordering means a cap-kill that races the timer reports `CBM_TIMEOUT` rather than `CBM_INVALID_OUTPUT`. Low severity, cosmetic; see L-new-2.

One honest caveat about the regression test: `test/grace-code-memory.test.ts` `hang-descendant` spawns the holder **without** `detached`, i.e. it stays in the child's group. It therefore proves the group-kill + settle bound for the *same-group* case only. It does **not** exercise the setsid survivor path that the docs now describe. That is consistent with the docs (which say the survivor is *not* handled), so no overclaim — but do not read this test as coverage of the residual risk.

### M2 — stale independent-review packet → **PARTIALLY RESOLVED; one exact blocker remains**

Fixed and verified:
- Packet header now `v4.30.3`, revision `516c10d`, full lineage `ba544c0` → `9f03617` → `eb84134` → `516c10d`, base `d70fdea`.
- Smoke args corrected to `name_pattern` in both the packet (§1) and the bridge examples, matching the pilot's actual observed CLI flag (`--name-pattern '^resolveIntegration$'`, pilot §"Фактические read-only запросы" item 4). The previously unverified `query` form is gone from the smoke path.
- `git diff 516c10d -- src test` empty is stated as the equivalence criterion; consistent with "code identical".

**Remaining blocker B1 (medium):** the packet, plan, decisions and bridge all cite an artifact that is **not in the supplied materials and not in the diff**:

- `docs/reviews/Phase-10-independent-review-packet.md` §4 template: `Head: 516c10da52fa8566edc5ea608aed676f1e80bad8` — fine.
- but `docs/plans/Phase-10.xml` `<pilot-baseline>` (second one): "Independent Qwen4 static review is recorded in `docs/reviews/Phase-10-qwen4-independent-review.md`."
- `docs/decisions/Phase-10.md` §Independent verification: "**Status:** see `docs/reviews/Phase-10-qwen4-independent-review.md` (current record; Qwen4 static cross-family review)".
- `docs/reviews/Phase-10-fresh-self-review.md` closing line: "Qwen4 cross-family review status and its findings: see `Phase-10-qwen4-independent-review.md`".

That file appears **nowhere** in the diff `d70fdea..81be396` (the diff adds `Phase-10.md`, `Phase-10-fresh-self-review.md`, `Phase-10-independent-review-packet.md` — three review files, not four). Meanwhile:
- `docs/reviews/Phase-10.md` still asserts "**Independent:** no", "Independent cross-review: NOT PERFORMED";
- `V-M-CODE-MEMORY.xml` `<evidence source="internal self-review; independent review NOT PERFORMED ...">`;
- `docs/adoption.md` v4.30.0 bullet: "independent review remains NOT PERFORMED";
- `docs/scorecard.md`: "**Independent review:** NOT PERFORMED".

So the repository simultaneously (a) claims a recorded Qwen4 cross-family review at a path that does not exist in the supplied tree, and (b) claims independence NOT PERFORMED everywhere else. This is exactly the class of defect I raised as M2 (stale/dangling review provenance), now in a new location. It is also a *freeze-relevant* inconsistency: `phase freeze` hashes `docs/reviews/<Phase>.md` and `docs/decisions/<Phase>.md`; a dangling reference inside a frozen decision file is a truth defect, not a style nit.

Note also the internal contradiction inside `docs/decisions/Phase-10.md` itself: the same section says "**Verifier:** none" and "**Known gaps:** independent review/pen-test …" while pointing at a "current record" of an independent review. And the packet's own §E checkbox ("я не получал(а) готовый вердикт от implementer") cannot be satisfied by a reviewer handed this packet with a pre-written pointer to a favourable record.

**Smallest fix (choose one, both are one-line edits):**
- (preferred) Create `docs/reviews/Phase-10-qwen4-independent-review.md` containing this review verbatim (verdict `partial`, `INDEPENDENT: yes`, head `81be396`, limitations = static/no commands), then update `docs/reviews/Phase-10.md` to record "cross-family static review performed (Qwen4), verdict partial; independent *dynamic* verification still NOT PERFORMED", and refreeze Phase-10 (`mygrace phase freeze Phase-10 --force`, human `mygrace trust` afterwards since V-M/decisions change); **or**
- Delete the three dangling references to `Phase-10-qwen4-independent-review.md` (plan `<pilot-baseline>`, decisions §Independent verification "Status" line, fresh-self-review closing line) and keep the uniform "NOT PERFORMED" status until a real record exists.

Do **not** leave a pointer to a non-existent record while claiming NOT PERFORMED elsewhere.

### M3 — numeric evidence drift → **PARTIALLY RESOLVED; two exact blockers remain**

Reconciled correctly (verified by grep-equivalent reading of the supplied text):
- adapter tests **41 / 400 expects**: consistent in `M-CODE-MEMORY.xml` note-3, `V-M-CODE-MEMORY.xml` evidence, pilot §Что проверялось, adoption v4.30.0 bullet, fresh-self-review finding 2. ✔
- config/integration/doctor **107 / 707**: `V-M-INTEGRATIONS.xml` evidence and fresh-self-review finding 5 agree; `V-M-CODE-MEMORY` evidence says combined 148 = 41 + 107. ✔ arithmetic checks out.
- full suite **1140 / 51 files**: README (×4 places), architecture snapshot, function-matrix, scorecard row 5, adoption, decisions. ✔
- coverage **91.35 / 87.12**: adoption, decisions, function-matrix counters, scorecard row 5. ✔
- modules/phases/verifications **42 / 10 / 42**: README at-a-glance, architecture, function-matrix, scorecard. ✔
- CHANGELOG 4.30.0 retains historical 40 tests / 1138 / 91.43 / 87.13 **inside the 4.30.0 section**, which is legitimate historical bookkeeping, and decisions explicitly state "measured at v4.30.3 / 516c10d". ✔ Acceptable.

**Remaining blocker B2 (medium) — `docs/architecture.md` still says 20 commands in the snapshot paragraph.** The diff updates the layering diagram (`citty command tree (21 commands)`), the module table (`21 top-level commands: … code-memory …`) and the enforcement row (`21 commands, 23 MCP tools, 17 skills`), but the snapshot block immediately above still reads:

> `(42 modules, 10 phases with 9 done and 1 pending, 42 verifications, 1140 tests / 51 files, lint 0/0) … The CLI exposes **20 top-level commands**; the MCP server exposes **23 tools**.`

This is a live, self-contradictory count in the canonical architecture doc — the same file now says 21 in three places and 20 in one. Worse, `docs/architecture.md`'s own enforcement table claims `scripts/validate-docs.ts` enforces "counted claims come from source (21 commands…)", and CHANGELOG 4.0.0 states validate-docs scans `docs/architecture.md` and catches stale `20 commands`. Either the validator does not cover this phrasing (`**20 top-level commands**` vs `20 commands`), or the claimed gate is weaker than documented. Both possibilities are findings.

*Smallest fix:* change that sentence to `**21 top-level commands**`. Then add a `validate-docs` pattern for `(\d+) top-level commands` (the fresh-self-review already tracks "validator does not catch stale heading anchors" as follow-up — extend it to this phrasing too), otherwise the same drift will recur.

**Remaining blocker B3 (low→medium) — `docs/function-matrix.md` header still says 20 CLI.** The diff bumps the version line to v4.30.3 and adds the `code-memory` row, but the intro paragraph is unchanged:

> `Это практическая карта всех поверхностей MyGRACE: CLI (20 команд), MCP (23 инструмента), 17 навыков …`

while the same file's counters footer says "21 CLI-команда" and the table now contains a `code-memory` row. Same class as B2.

*Smallest fix:* `CLI (21 команда)`.

Additional numeric inconsistencies I could **not** resolve statically (report, don't guess):
- `docs/decisions/Phase-10.md` D2 cites "**25/107** integration/config/doctor tests" while `V-M-INTEGRATIONS` evidence says 107 total for the three files and `V-M-DOCTOR` note-1 says doctor has **15** tests. 25 is presumably the codebaseMemory-specific subset, but it is unlabelled and reads like a total. *Fix:* write "25 codebaseMemory-specific cases within the 107 config/integration/doctor tests".
- `V-M-INTEGRATIONS.xml` counterexample for scenario-7 still says "V-M command passed **82 tests**" (a v4.29-era number) while the evidence block right below says 107. Historical counterexample text is arguably fine, but it is the exact drift pattern I flagged. *Fix:* drop the count from the counterexample or annotate it "(at v4.29.1)".
- `docs/scorecard.md` row 5 attributes 91.35/87.12 to the "**v4.30.0** release gate" while decisions attribute the same numbers to v4.30.3/`516c10d`. One of the two attributions is wrong. *Fix:* say "measured at v4.30.3 (516c10d)".
- `docs/function-matrix.md` SBOM row changed "102 компонента на v4.29.0" → "на v4.30.0" with no evidence supplied that the component count was re-measured; dependencies in `package.json` are unchanged, so 102 is plausible, but the re-dating is an unverified edit. Low.

### M4 — missing SECURITY/README/AGENTS/CHANGELOG/package.json → **RESOLVED**

All five supplied in full and consistent with the diff. Specific verifications below (§3).

---

## 2. New findings from this pass

**L-new-1 (low, security-doc precision) — SECURITY.md CBM section understates one execution path.**
`SECURITY.md` §"Optional codebase-memory-mcp adapter" says the project-relative `bin` "is probed/executed by `integrations status`, `doctor` and `code-memory status` without a trust gate". True but incomplete: `code-memory query` also resolves and spawns the same `bin` (`queryCodeMemory` → `resolveIntegration("codebaseMemory", …)` → `runCodeMemoryInvocation(status.bin, …)`), and `resolveIntegration` itself runs `--version` on it. Also, `SECURITY.md` §"What MyGRACE executes" item 2 still enumerates only `dsh, rtk, caveman, bun, node, pnpm` for doctor probes, and §7's enforcement table has no row for integrations probing repo-controlled `bin`. The trusted-operator-config warning exists (good), but the canonical "what executes" list is now incomplete.
*Smallest fix:* in the CBM section add "`code-memory query` also spawns this binary"; in §"What MyGRACE executes" item 2 append "and optional integration binaries from `integrations.*.bin` / `MYGRACE_*_BIN` / PATH (trusted operator configuration, see the CBM section)".

**L-new-2 (low) — timeout/output-cap error precedence can mislabel a cap kill.**
In `executeCodeMemory`, both the timer and the oversize branch call `killChild(); settleAfterKill()`. In `runCodeMemoryInvocation` the checks are ordered `launchError → timedOut → outputTooLarge`. If the 30 s timer fires while an oversize kill is settling (or vice versa with `timedOut` already true), the user gets `CBM_TIMEOUT` for what was an output-cap event. The existing oversize test uses `timeoutMs: 20_000` so it never races. Cosmetic, but it makes the typed-error contract slightly non-deterministic under load.
*Smallest fix:* check `outputTooLarge` before `timedOut`, or set a single `killReason` enum at the first kill site and report that.

**L-new-3 (low) — `V-M-CODE-MEMORY.xml` scenario-4 claims coverage the tests do not provide for Windows.** Already disclosed in note-2 ("Windows descendant behavior is untested"), so this is honesty-adjacent rather than an overclaim; keeping it as a tracked low. All execution tests are `posixTest` (`test.skipIf(process.platform === 'win32')`), including the CLI-surface cases; on Windows only allowlist/args/envelope/missing-binary/help run. The bridge and V-M note say so. Fine — but `docs/reviews/Phase-10-independent-review-packet.md` §D asks the reviewer to tick "Windows-safe" without qualification; a reviewer on Windows will see ~half the suite skipped.
*Smallest fix:* packet §D bullet → "Windows-safe (execution cases are POSIX-gated and skipped on win32; tick n/a there)".

**Previously-reported lows — status confirmed, none blocking:** object-path size guard is post-`JSON.stringify` (`normalizeRequest`) and documented as CLI-only limit; `structuredContent` accepted with any shape (`parseCodeMemoryEnvelope` returns it verbatim if non-null) — documented as defensive-parse residual; `child.stdin.on("error", () => {})` swallows EPIPE deliberately with a comment; `listingRecognized` table parser is heuristic and falls back to a `notes[]` entry when unrecognized (tested); `timer.unref()` without `settleTimer.unref()` asymmetry (bounded 250 ms, harmless); no `.mygrace/audit.log` record for CBM queries — explicitly documented in M-CODE-MEMORY note-2, V-M note-2 and bridge; thin Windows coverage — documented; release bookkeeping — CHANGELOG now complete for 4.30.0–4.30.3.

I additionally verified two things I had flagged as *unverified* last time and can now confirm positively from code:
- **prototype-pollution safety:** `isPlainRecord` requires `Object.prototype`/`null` proto; `hasOwn` uses `Object.prototype.hasOwnProperty.call`; project injection uses `hasOwn(args,"project")` and a shallow copy, so `{"__proto__":{...}}` from `JSON.parse` cannot pollute and `args.project` inheritance cannot spoof injection. ✔
- **refusal-before-spawn:** `normalizeRequest` runs before `resolveIntegration` in `queryCodeMemory`, and the test asserts `existsSync(fake.log) === false` for blocked/unknown/bad-args/disabled paths. ✔ (Note: `--version` probing *does* happen for unsupported-version cases; the test correctly expects `[["--version"]]` there. Docs say "before spawn" for *tools*, which is accurate.)

---

## 3. Do SECURITY/README/AGENTS/CHANGELOG/package.json support the trusted-bin and no-binary-shipped claims?

**Trusted-bin documentation: yes, adequate.**
- `SECURITY.md` explicitly labels `integrations.*.bin` (incl. `codebaseMemory.bin`) "**trusted operator configuration**", names the three probing surfaces, states no trust gate, calls it a pre-existing ADR-9 pattern, gives the mitigation (absolute path / operator-controlled config / `MYGRACE_CODEBASE_MEMORY_BIN`), and states "`mygrace trust` does not cover CBM".
- Corroborated in `docs/harness/codebase-memory-bridge.md` §"Trusted operator configuration" (with an anchor link into SECURITY), `M-CODE-MEMORY.xml` note-2, `V-M-CODE-MEMORY.xml` note-2, `docs/security-self-audit.md` Phase-10 addendum, and CHANGELOG 4.30.2.
- Code matches the claim: `resolveIntegration` probes `--version` with no trust consultation; `grace-doctor.ts` `buildIntegrationsCheck` now includes `status.codebaseMemory` in `entries` and derives `requiredProblems` from it, so required-missing is a visible warning (test asserts `report.integrations.detail` contains `codebaseMemory` and `warning === true`).
- Gap: L-new-1 above (query path + canonical execute list). Documentation is otherwise honest and sufficient for an operator to make an informed decision.

**No-binary-shipped: yes, supported by the supplied materials.**
- `package.json` `files` whitelist contains `src`, `templates`, `skills/mygrace`, `packages/{mygrace-status-panel,mygrace-guard,pstack-pack,archify-pack,skill-packs}`, `skills/{pstack,dev-skills,devops-security}`, docs, `dist`. **No CBM directory, no CBM archive, no `packages/codebase-memory*`.** ✔
- `dependencies` unchanged: `@modelcontextprotocol/sdk`, `citty`, `fast-xml-parser`, `yaml` — no CBM runtime dep. ✔
- No installer/download code path for CBM anywhere in `src/grace-code-memory.ts` (only `spawn` of an already-resolved bin) and no `setup install --codebase-memory` flag in `grace-install.ts` per the diff/README/AGENTS. ✔
- Version manifests all bumped consistently to 4.30.3: `package.json`, `.claude-plugin/marketplace.json` (×3), `plugins/{claude,gemini,opencode}` plugin.json, `extensions/mygrace/qwen-extension.json`, `openpackage.yml`, README current-version line, MATURITY last-reviewed, scorecard snapshot, function-matrix version. ✔
- **Caveat (static-review limit):** I cannot enumerate the actual tarball. `files` is a whitelist so absence is strongly implied, but `dist/` is shipped and built by `scripts/build-node.ts` (not supplied); I cannot prove no CBM asset is embedded there. `pack:smoke` / `publish:dry` are the enforcing gates and were not run by me.

**README/AGENTS surface counts:** README is internally consistent at 21 (heading `## CLI commands (21)`, anchor `#cli-commands-21`, at-a-glance, catalog table, CLI table row for `code-memory`, integrations table row, dedicated CBM section). AGENTS `## Commands (21 CLI)` + the `code-memory` bullet + the v4.30.0 optional-inputs bullet are consistent. The stale-20 problem is confined to `docs/architecture.md` (B2) and `docs/function-matrix.md` (B3).

---

## 4. Limitations of this review (static, no execution)

1. **Nothing was run.** No `bun test`, no `typecheck`, no `mygrace lint/verify/ci/trust`, no validators, no `pack:smoke`/`publish:dry`, no real CBM binary. All test-count/coverage/lint claims (41/400, 107/707, 1140/51, 91.35/87.12, 0/0) are **reported by the implementer, not reproduced by me**. My verdict is about code/doc correctness and honesty, not a green CI attestation.
2. **Partial materials.** Not supplied: `scripts/validate-docs.ts`, `scripts/validate-skills.ts`, `scripts/pack-smoke.ts`, `scripts/build-node.ts`, `src/grace-test.ts` (`runCommandOutcome`, `parseOutputFormat`), `src/grace-integrations.ts` in full (`probeVersion`, `integrationChildEnv`, `findExecutableOnPath`, `versionSatisfies`), `docs/freeze.json`, `docs/reviews/README.md`, `docs/review-rules.md`, `mygrace.config.json`, `.github/workflows/*`. Consequences: I cannot verify (a) that `validate-docs` actually catches the B2/B3 phrasings, (b) that `integrationChildEnv` scrubs exactly what the env test asserts beyond the test's own assertions, (c) freeze hashes / refreeze state, (d) `runCommandOutcome` maps thrown `MyGraceError.exitCode` to process exit codes as the CLI tests expect (the tests assert it, I read only the call sites), (e) tarball contents.
3. **Upstream CBM semantics remain unverified by me and by the implementer.** Specifically: `query_graph` accepts arbitrary agent-supplied Cypher; read-only-ness depends entirely on upstream CBM rejecting `CREATE/SET/DELETE/MERGE`. The pilot/fresh-self-review report observing rejection on v0.13.0, but that is an observation, not an audit, and it is correctly labelled unverified in M-CODE-MEMORY note-2 / V-M note-2 / bridge. **The MyGRACE allowlist is not a Cypher parser and must not be described as a read-only guarantee for `query_graph`.** Current docs get this right. Also unverified: absence of network in CBM generally, CBM's internal temporary daemon behaviour, hooks/installer side effects, SLSA/cosign/VirusTotal, upstream benchmarks, cross-repo (fails in the expanded pilot), macOS/Windows/arm64.
4. **Independence scope.** I am a different model family from the implementer and received no implementer verdict; I did read the implementer's own self-review documents as *materials under review*, which is unavoidable and does not make this a same-family review. However this is a **static cross-family review only** — it is not the dynamic independent verification that `--require-independent` / Phase-6 envisages, and it must not be recorded as satisfying that gate.
5. **Docs-only delta assumption.** I accept the stated claim that `81be396` changes no `src`/`test` relative to `516c10d`; I could not run `git diff` to confirm. If that assumption is false, this verdict does not carry over.

---

## 5. Exact blockers to reach `pass`

| # | Sev | Location | Defect | Smallest fix |
|---|---|---|---|---|
| **B1** | medium | `docs/plans/Phase-10.xml` (2nd `<pilot-baseline>`); `docs/decisions/Phase-10.md` §Independent verification "Status"; `docs/reviews/Phase-10-fresh-self-review.md` closing line | Three references to `docs/reviews/Phase-10-qwen4-independent-review.md`, which is absent from the diff/tree, while `docs/reviews/Phase-10.md`, V-M evidence, adoption and scorecard all say independent review NOT PERFORMED; decisions also says "Verifier: none" in the same section | Either add that file with this review (verdict `partial`, INDEPENDENT yes, head `81be396`, static-only limitations) and reconcile `Phase-10.md` + refreeze + human trust; **or** delete the three references and keep uniform NOT PERFORMED |
| **B2** | medium | `docs/architecture.md` snapshot paragraph | "The CLI exposes **20 top-level commands**" contradicts 21 in the same file's diagram, module table and enforcement row | Change to `**21 top-level commands**`; extend `validate-docs` to match `\d+ top-level commands` |
| **B3** | low→medium | `docs/function-matrix.md` intro | "CLI (20 команд)" contradicts the same file's "21 CLI-команда" footer and its new `code-memory` row | Change to `CLI (21 команда)` |
| **B4** | low | `docs/scorecard.md` row 5; `docs/decisions/Phase-10.md` D2; `V-M-INTEGRATIONS.xml` scenario-7 counterexample | Coverage attributed to "v4.30.0 release gate" vs decisions' v4.30.3/516c10d; unlabelled "25/107"; stale "82 tests" | Attribute coverage to v4.30.3 (516c10d); label 25 as the codebaseMemory subset; drop/date the 82 |

Non-blocking, recommended: L-new-1 (SECURITY execute-list + `code-memory query`), L-new-2 (cap/timeout precedence), L-new-3 (packet §D Windows wording), plus the previously accepted lows which are correctly documented as residual and **do not block `pass`**.

**Assessment of the lows:** none of the residual lows (object-path guard, lax `structuredContent`, swallowed stdin EPIPE, heuristic table parser, timer unref asymmetry, no CBM audit record, POSIX-gated Windows coverage, setsid survivor) blocks a `pass`. Each is either an explicitly documented non-goal of an *optional, opt-in, advisory* adapter, or a bounded cosmetic issue with no privilege/integrity consequence. The read-only boundary that actually matters — allowlist before spawn, argv-only, scrubbed env, prototype-safe args, bounded output/promise — is implemented and tested as claimed.

**Why not `pass` yet:** B1 is a provenance/truth defect in frozen governance artifacts (the exact category this project's own review rules and `--require-independent` exist to prevent), and B2/B3 are live self-contradictions in canonical docs whose accuracy the project claims to machine-enforce. All four are minutes of editing. Fix them, refreeze with human trust, and I would expect to move to `pass` on a re-review of the same code — subject to the standing limitation that I still will not have executed anything.

## Round 3 / final status

Pending. All B1–B4 blockers were fixed in the docs commit following round 2; L-new-1..3 were also addressed or documented. The final Qwen4 response will be appended here and reflected in V-M/docs/adoption/scorecard/reviews.
