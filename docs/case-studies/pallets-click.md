# Internal evaluation: `pallets/click` (v4.8.0)

**Status: author-run internal evaluation, not an external user or independent
evaluator.** It exercises `setup init --from-code` on a real third-party OSS
repository and records the bugs it exposed. It is published as evidence of
reproducibility, not as adoption validation. External users: 0 (see
`docs/adoption.md`).

## Subject

- Repository: `pallets/click` — https://github.com/pallets/click
- Commit: `656c391b60c93f2cb052967f7e9c66a8d678900d` (2026-12-09, "Remove deprecations 9.0 (#3929)")
- Size: 179 git-tracked files, 91 Python files, 59 test files under `tests/`.
- Structure: Python `src/` layout (`src/click` package, 17 `.py` source files),
  1 `pyproject.toml`, existing `.gitignore` without `.mygrace/`.

## Command

```bash
git clone --depth 1 https://github.com/pallets/click.git /tmp/eval-click
cd /tmp/eval-click
mygrace setup init --from-code --path . --name Click
mygrace lint --path . --strict
mygrace ci --path .
```

The environment did **not** have `pytest` installed, so `mygrace trust` /
`mygrace verify` were not executed; the evaluation covers draft generation,
lint and coverage integrity only. No source or test file was modified by
MyGRACE.

## First run (v4.7.0) — two real bugs found

The draft was created with `setup init --from-code` and auto-detected
`python / pytest / sourceDirs=src`.

| Metric | First run | After fixes (v4.8.0) |
|---|---|---|
| Drafted modules | 1 (`M-001`, `src/click`) | 1 (`M-001`, `src/click`) |
| Mapped test files | **7 of 59** | **55 of 59** |
| False test entries | `tests/test_exceptions/__init__.py`, `tests/test_types/__init__.py`, `tests/test_utils/__init__.py` | excluded (`__init__.py`/`conftest.py` are not tests) |
| Generated `V-M-001.xml` | 84 lines (over 60-line budget) | 57 lines |
| `lint --strict` | 0 errors, **1 warning** (`ENTITY_TOO_LARGE`) | 0 errors, 0 warnings |
| `ci` | **FAIL** (warning) | **PASS** |

### Bug 1 — test mapping was too narrow

The draft mapped only 7 test files (`test_formatting.py`, `test_shell_completion.py`,
`test_termui.py`, `test_testing.py`, `test_types.py`, `test_utils.py`, plus the
`tests/test_exceptions/__init__.py` false positive). Most of Click's tests are
feature-oriented or nested under `tests/test_<feature>/`, so filename-stem matching
missed them, and `isTestFile` treated `__init__.py` files under `tests/` as tests.

Fixed in v4.8.0:
- exclude `__init__.py` and `conftest.py` from test discovery;
- match a test's **parent directory** (`tests/test_exceptions/test_basic.py` →
  source stem `exceptions`);
- for a **single-module** draft (the whole source tree is one module), map all
  discovered test files to that module; the report tells the reviewer to verify
  the mapping semantically.

### Bug 2 — large test sets exceeded the verification line budget

With 55 `<file>` entries, the generated `V-M-001.xml` was 84 lines, above the
default `sizeBudgets.verification = [20, 60]`. `lint --strict` reported
`ENTITY_TOO_LARGE` and `ci` failed on a legitimate draft.

Fixed in v4.8.0: when a module has more than 28 matched test files, the generated
`<test-files>` block packs multiple `<file>` entries per line (valid XML, same
parsed list). Click's V-file is now 57 lines and lints clean. A regression fixture
with 35 test files covers this.

## Final result (v4.8.0)

```text
From-code draft: 1 module(s), 55 test file(s) mapped.
M-001  click  src/click  (17 source, 55 test file(s))

Lint: 0 errors, 0 warnings
Coverage: 1/1 modules verified, 55 test files declared, 0 missing
CI: PASS
```

- `docs/adoption-report.md`: 1 module, 55 matched tests, 0 modules needing tests,
  0 skipped source groups.
- `docs/verification/V-M-001.xml`: 57 lines, `pytest tests/...` check command,
  all 55 test files mapped.
- `mygrace next` reports `TRUST_COMMANDS` (expected: no trust record yet; pytest
  was unavailable in this environment, so verification was not run).
- Existing `.gitignore` was not rewritten; the CLI printed a note to add
  `.mygrace/` (deliberate policy: never rewrite a user's ignore rules).

## What this does and does not show

**Shows:**
- `--from-code` works on a real, non-trivial Python repository with a `src/`
  layout and pytest tests, and produces a lint/CI-clean draft.
- Auto-detection (`python`, `pytest`, `src/click`) is correct for this repo.
- Real-world use found two mapping/budget bugs that unit fixtures missed; both
  are fixed and regression-tested.

**Does not show:**
- The module boundary is coarse: one package directory became one module
  (`src/click`, 17 files). Splitting by domain or file requires a human/agent
  review; the report asks for it.
- Semantic test correctness: `--from-code` maps by name/package heuristics; it
  cannot prove that a test exercises a module's contract.
- Verification execution: `pytest` was absent, so `trust`/`verify` were not run.
- Token savings for this repo: not measured here.
- External adoption: this is the maintainer running their own tool.

## Reproduction

```bash
rm -rf /tmp/eval-click
git clone --depth 1 https://github.com/pallets/click.git /tmp/eval-click
cd /tmp/eval-click && git checkout 656c391b60c93f2cb052967f7e9c66a8d678900d
mygrace setup init --from-code --path . --name Click
mygrace lint --path . --strict
mygrace ci --path .
```

## v4.9.3: verify-kit + real CLI scenario (author-run)

A second clone of `pallets/click@656c391` was initialised with the v4.9.3
verification kit:

```bash
mygrace setup init --from-code --verify-kit --path . --name Click
```

Generated: `docs/verification/PLAYBOOK.md`, `features/README.md`,
`scenarios/README.md`, `scenarios/_kit.mjs`, `scripts/mygrace-verify/verify.mjs`.
As designed, the kit created **no fake feature map or scenario**; the reviewer
wrote one CLI map (`cli.command#1`) and one scenario that runs
`python3 -c "import click; print(click.Command(name='demo').name)"` with
`PYTHONPATH=src` through `_kit.mjs`'s `runCommand` and writes evidence.

| Check | Result |
|---|---|
| Draft V-M size | 56 lines (inside 20–60; 55 tests mapped) |
| Scenario runner | `PASS cli/import-smoke.mjs (93 ms) — 1 passed, 0 failed` |
| Evidence summary | commit `656c391…`, dirty=true, 1 scenario, evidence path recorded |
| `mygrace lint --strict` | 0 errors, 0 warnings |
| `mygrace ci` | PASS — 1/1 verified, 55 test files declared, 0 missing |

The evaluation also caught a regression in the v4.9.0 template: adding the
readiness comment block made a 55-test V-M 65 lines (over budget). v4.9.3 packs
large `<test-files>` blocks at ≤20 lines, so the generated V-M is 56 lines.

Limits: `pytest` was not installed, so the 55 mapped tests were not executed;
the scenario is a small import/construct smoke, not the Click suite; the map and
scenario were written by the author; evidence is local (`.mygrace/` gitignored);
this is still an internal evaluation, not external adoption. The runner/steps
are plain files, so the trust review remains a human responsibility.
