# Phase-10 independent review packet (v4.32.0)

- **Кому:** независимому human-reviewer или модели другой семьи (не deepseek).
- **Что ревьюится:** Phase-10 — optional codebase-memory-mcp detection + read-only adapter (`M-CODE-MEMORY`), `integrations.codebaseMemory`, `mygrace code-memory`, tests, bridge/pilot docs, release v4.30.0–v4.32.0.
- **Ревизия:** `ebdae04` (code head, docs-only commits after it allowed); feature-коммит Phase-10 — `ba544c0` (`v4.30.0`), поверх `d70fdea` (`v4.29.1`); далее `9f03617` (v4.30.1 radar ordering), `eb84134` (v4.30.2 durable review fixes), `516c10d` (v4.30.3 Windows cleanup), `7b8bb3b` (Qwen4 round-3 fixes), `ebdae04` (v4.32.0: classifyCodeMemoryOutcome, test/validate-docs.test.ts, Phase-11 comparison/upstream evidence).
- **Статус:** Qwen4 Max static cross-family review already performed (see `docs/reviews/Phase-10-qwen4-independent-review.md`; current recorded verdict **pass** at round 9 (static-only; dynamic NOT PERFORMED)); this packet remains for a human/other-family **dynamic** review. Independent dynamic verification/pen-test remains NOT PERFORMED; do not record a static review as satisfying `--require-independent`.

## 1. Как проверить

Требуются Bun, репозиторий на `ebdae04` (или документально эквивалентный head), текущий human trust для project-declared команд (`mygrace trust --check` должен быть current).
CBM-бинарник для ручного smoke — pinned v0.13.0; в тестах он **не нужен** (используются fake-бинарники).

```bash
cd /home/putopelatudo/Downloads/MyGrace_DS4pro-main
git rev-parse HEAD                                # ebdae04...; docs-only commits after review are allowed (`git diff ebdae04 -- src test` empty)
mygrace trust --check --path .                    # должно быть current (иначе попроси владельца записать trust)
bun test test/grace-code-memory.test.ts test/grace-config.test.ts test/grace-integrations.test.ts test/grace-doctor.test.ts
bun test
bun run typecheck
mygrace verify --all --path .
mygrace ci --tests --path .
bun run validate:docs && bun run validate:skills && bun run validate:marketplace && bun run check:generated
mygrace lint --strict --frozen --path .
```

Ручной smoke с реальным CBM (не обязателен для вердикта, но проверяет реальный CLI-контур):

```bash
MYGRACE_CODEBASE_MEMORY_BIN=/tmp/cbm/codebase-memory-mcp mygrace code-memory status --path .
MYGRACE_CODEBASE_MEMORY_BIN=/tmp/cbm/codebase-memory-mcp mygrace code-memory query search_graph \
  --project mygrace --args '{"name_pattern":"^resolveIntegration$","format":"json"}' --path . --format json
```

Если бинарника нет: pinned linux-amd64 архив — `codebase-memory-mcp-linux-amd64.tar.gz`, 50 931 535 байт,
SHA-256 `599b1acb8330842e7a696265e33fbf00b9a251a52feb7e95fbb8fc84c9d20b89`; не запускай upstream installer ради review.

## 2. Что читать (scope)

| Область | Файлы |
|---|---|
| Adapter / CLI | `src/grace-code-memory.ts`; `src/grace.ts` (регистрация `code-memory`) |
| Detection/config | `src/grace-config.ts` (`integrations.codebaseMemory`); `src/grace-integrations.ts` (`codebaseMemory`) |
| Tests | `test/grace-code-memory.test.ts`, `test/grace-config.test.ts`, `test/grace-integrations.test.ts`, `test/grace-doctor.test.ts` |
| Контракт/верификация | `docs/modules/M-CODE-MEMORY.xml`, `V-M-CODE-MEMORY.xml`, `V-M-INTEGRATIONS.xml`, `M-CLI.xml`, `M-CONFIG.xml` |
| Docs/pilot | `docs/harness/codebase-memory-bridge.md`, `docs/codebase-memory-pilot.md`, `docs/codebase-memory-pilot-expanded.md`, `docs/security-self-audit.md`, `SECURITY.md` |
| Evidence/решения | `docs/decisions/Phase-10.md`, `docs/reviews/Phase-10.md`, `docs/plans/Phase-10.xml`, `docs/requirements.xml` (UC-021) |
| Release | `package.json` 4.32.0, `CHANGELOG.md`, тег `v4.32.0` (публикация после human trust; ранее `v4.31.0`); CBM-бинарник в tarball отсутствует |

## 3. Модель угроз и чек-лист

Отметь `yes/no/n/a` и, если `no`, укажи `file:line`/сценарий.

### A. Read-only и границы доступа
- [ ] Разрешены ровно 13 read-only CBM tools; `index_repository`, `delete_project`, `manage_adr`, `ingest_traces` и любые неизвестные имена отклоняются **до** resolve/spawn (`CBM_TOOL_NOT_ALLOWED`, exit 2).
- [ ] `mygrace code-memory status` advisory (exit 0); отсутствие/несовместимая версия/disabled не ломает core gates; query preconditions — exit 2, runtime — exit 1.
- [ ] MyGRACE не устанавливает CBM, не индексирует репозитории, не включает hooks/daemon/Lens/auto-index/persistence и не пишет `.codebase-memory`.

### B. Запуск и инъекции
- [ ] Spawn только argv-only (`shell:false`), `windowsHide:true`; tool — из allowlist; bin — из config/env/PATH, без shell-интерполяции.
- [ ] Args: только JSON object, ≤64 KiB, `__proto__`-safe, project инжектится только при отсутствии; ничто не попадает в argv как shell-фрагмент; JSON передаётся через stdin.
- [ ] Timeout из config; на timeout/oversize процесс убивается; stdout cap 8 MiB, stderr ограничен; ошибки не печатают секреты/огромный вывод.
- [ ] `integrationChildEnv` удаляет секреты/лишние env; проверено тестом, что `MYGRACE_INTEGRATIONS`/секрет не наследуются (кроме разрешённого).
- [ ] Envelope parser: `structuredContent` → JSON text → plain text; `isError`/nonzero → `CBM_TOOL_ERROR`; битый JSON/oversize → `CBM_INVALID_OUTPUT`; не исполняет output.

### C. Config/detection
- [ ] `integrations.codebaseMemory` дефолт `enabled:auto`, `bin:null`, `versionRange:">=0.13 <0.14"`, `timeoutMs:30000`; неизвестные ключи/типы/диапазоны отклоняются.
- [ ] Detection order config → `MYGRACE_CODEBASE_MEMORY_BIN` → PATH; `--version` probe; 0.13.0 accepted, 0.12.9/0.14.0 unsupported; `MYGRACE_INTEGRATIONS=off`/enabled:false disable; no pack/npx/auto-install fallback.
- [ ] `integrations status`/doctor показывают `codebaseMemory`; missing — info, enabled:true — warning; hint ведёт на ручную pinned-установку, не на auto-install.

### D. Tests и документация
- [ ] Тесты fake-only, без сети и без реального 50 MB бинарника; Windows-safe (execution cases are POSIX-gated and skipped on win32; tick n/a there); покрывают success/status/query, allowlist/blocked/unknown, args, env, timeout, invalid output, exit codes.
- [ ] Bridge/pilot честны: DSH не официальный клиент; write-tools/hook/daemon/50 MB/352 MB/510 issues отмечены; Octocode comparison (выполнено в Phase-11; повторная проверка опциональна)/other OS/cross-repo/Lens/hooks/upstream SLSA/benchmarks — NOT tested; no independent review claim; Qwen/CBM claims не преувеличены.
- [ ] CLI 21, MCP 23, core skills 17; Phase-10 frozen; release assets/SBOM/checksums v4.32.0 проверяемы; CBM binary не входит в tarball.

### E. Независимость
- [ ] Я — не член команды реализации deepseek и не действовал(а) только по этому же контексту; я не получал(а) готовый вердикт от implementer.
- [ ] Мой вывод основан на прочитанном коде/тестах и выполненных командах (перечисли ниже).

## 4. Вердикт (заполняет reviewer)

```text
Reviewer: <имя/организация или модель+семья>
Relationship to implementer: <independent human / other model family / none>
Date (UTC):
Head: ebdae04c7708ecfe5ce7467abdc255e0b1423971
Verdict: pass | fail | partial
Independent: yes | no
Findings:
  - [severity] file:line — finding; scenario/evidence; minimal fix
Commands run + exit codes:
Limitations of this review:
Signature/confirmation: <optional>
```

Не редактируй код в рамках review; findings передай владельцу. После получения реального вердикта MyGRACE сможет записать
`verifierModel`/`verifierFamily`/`verdict` в V-M-CODE-MEMORY и перефризить Phase-10 (это изменит trust → потребуется human
`mygrace trust`). До этого момента статус остаётся **Independent dynamic cross-review: NOT PERFORMED** (static Qwen4 review recorded separately; see `docs/reviews/Phase-10-qwen4-independent-review.md`).

## 5. Вне scope этого review

Полный аудит upstream CBM-бинарника, его C-кода, SLSA/VirusTotal/бенчмарков; пентест ОС/DSH; Octocode comparison (выполнено в Phase-11; повторная проверка опциональна); другие ОС;
реальные IaC/cross-repo/Lens/model/hooks/write-tools (расширенный пилот — отдельно в `docs/codebase-memory-pilot-expanded.md`).
