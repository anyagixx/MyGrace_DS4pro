# codebase-memory bridge — опциональный read-only адаптер к CBM

[codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp) (CBM) — сторонний статический анализатор и локальный граф кода, документации и IaC. MyGRACE v4.30.0
(Phase-10) добавляет **опциональную** интеграцию без бинарника в поставке, без runtime-зависимостей и без изменения core gates: `integrations.codebaseMemory`,
`mygrace code-memory status|query` и этот bridge. Контракт — [M-CODE-MEMORY](../modules/M-CODE-MEMORY.xml); реальные измерения v0.13.0 — в
[pilot-отчёте](../codebase-memory-pilot.md).

**Граница ответственности:** MyGRACE docs graph, Verification (`V-M-*`), `mygrace trust`, ADR/decisions и `mygrace diagram`/Archify остаются источником истины. CBM —
вспомогательный read-only источник кодовой картины; его вывод не является доказательством полноты или verification evidence.

## Зачем это опционально

- CBM строит локальный граф кода, документации и IaC; upstream заявляет 17 MCP tools, 165 языков, локальный SQLite и отсутствие telemetry/network в обычной работе. MyGRACE использует
  только 13 read-only CLI-инструментов из 17; 4 пишущих инструмента заблокированы.
- Полезен для больших и инфраструктурных репозиториев: K8s/Helm/Terraform/Ansible/CI/Docker, cross-service/cross-repo связи (позиционирование upstream; в пилоте измерен только
  code/docs-граф этого репозитория).
- **Octocode** — другой optional-адаптер: уже даёт file-level import edges и MODULE_MAP↔symbols для `impact --code-graph` / `trace --code`; CBM шире по языкам и IaC, но в этой фазе
  к `impact` / `trace` **не подключён**.
- **Archify** — про диаграммы/визуализацию и skill-пак; CBM — про статический анализ и графовые запросы. Ни один не заменяет docs graph или `mygrace diagram`.
- Ядро остаётся детерминированным и офлайн: CBM не обязателен, не входит в MCP-набор MyGRACE (23 tools) и core skills (17), не меняет trust-модель.

## Зафиксированная версия и артефакты (2026-12-26)

| Параметр | Значение |
|---|---|
| Upstream / лицензия | [DeusData/codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), MIT (pure C) |
| Релиз | v0.13.0 (2026-12-09); на 2026-12-25 ~50k stars, ~4.2k forks, 510 open issues, активен |
| Архив | `codebase-memory-mcp-linux-amd64.tar.gz` — 50 931 535 байт |
| SHA-256 архива | `599b1acb8330842e7a696265e33fbf00b9a251a52feb7e95fbb8fc84c9d20b89` |
| Бинарник | 352 478 816 байт; `--version` → `codebase-memory-mcp 0.13.0` |
| Содержимое архива | `codebase-memory-mcp`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `install.sh` |
| Тестируемый диапазон MyGRACE | `>=0.13 <0.14` |

SHA-256 сверен с `checksums.txt` того же релиза. Это доказывает совпадение с публикуемым checksum-листом, но не происхождение само по себе: материалы SLSA/cosign/VirusTotal
upstream — внешние свидетельства, независимо MyGRACE не проверялись. В поставку MyGRACE бинарник и ассеты CBM **не входят**.

## Trusted operator configuration

`integrations.*.bin` (включая `codebaseMemory.bin`) — это **доверенная конфигурация оператора**, а не данные, которым можно доверять в незнакомом checkout: `integrations status`, `doctor`, `code-memory status` и `code-memory query` разрешают/запускают этот путь без trust-gate (`--version` probing, затем query-spawn) (существующий паттерн ADR-9). В недоверенных репозиториях не задавай project-relative `bin` в `mygrace.config.json`; используй абсолютный путь или `MYGRACE_CODEBASE_MEMORY_BIN`. Подробнее — [SECURITY.md](../../SECURITY.md#optional-codebase-memory-mcp-adapter-v4300).

## Ручная установка и проверка (без auto-install)

Оператор ставит CBM сам; MyGRACE никогда не скачивает, не устанавливает и не обновляет его.

1. Скачайте архив и `checksums.txt` из release v0.13.0 в отдельный каталог (в пилоте — `/tmp/cbm`) и сверьте SHA-256 для linux-amd64 с digest выше
   (`sha256sum codebase-memory-mcp-linux-amd64.tar.gz`).
2. Распакуйте архив и положите `codebase-memory-mcp` вручную (например, в `~/.local/bin/`) либо укажите путь через `integrations.codebaseMemory.bin` / `MYGRACE_CODEBASE_MEMORY_BIN`;
   проверьте `codebase-memory-mcp --version` → `0.13.0` и `mygrace integrations status`.
3. Проиндексируйте проект **самим CBM** (например, `codebase-memory-mcp cli index_repository --repo-path . --name mygrace`), без участия MyGRACE. В пилоте использовался cache-only
   индекс: `.codebase-memory` в репозитории не создавался.

**Не используйте `curl | bash`.** Upstream `install.sh` по умолчанию берёт `releases/latest/download` (не pinned v0.13.0) и настраивает обнаруженных клиентов; по наблюдению lead
установщик также включает hooks. Если всё же запускаете installer, прочитайте его и используйте `--skip-config` (в help есть `--skip-config` и `--hooks|--no-hooks`). Для пиннинга
и ручного контроля проще положить бинарник вручную.

MyGRACE **не** автоустанавливает, не бандлит и не автообновляет CBM, не запускает hooks/daemon/auto-index/persistence, не выставляет write-tools и не пишет
`.codebase-memory/graph.db.zst`. Индексацию оператор запускает отдельно; адаптер лишь читает уже существующий индекс.

## Конфигурация и detection

```json
{
  "integrations": {
    "codebaseMemory": { "enabled": "auto", "bin": null, "versionRange": ">=0.13 <0.14", "timeoutMs": 30000 }
  }
}
```

- Блок опционален; при отсутствии применяются значения по умолчанию из [M-CONFIG](../modules/M-CONFIG.xml) (v4.30.0). `enabled`: `auto` (по умолчанию), `true`
  (отсутствие/несовместимость становится warning), `false` (выключено).
- Порядок поиска: `integrations.codebaseMemory.bin` → `MYGRACE_CODEBASE_MEMORY_BIN` → `PATH` (имя `codebase-memory-mcp`). Проба — `--version`, берётся первый semver; версия вне
  диапазона не используется. `MYGRACE_INTEGRATIONS=off` выключает все адаптеры.
- `mygrace integrations status` показывает available/supported/version/bin/source/expectedRange/hint; `mygrace doctor` выводит строку интеграций и actionable findings. Отсутствие
  CBM — info/advisory (warning только при `enabled: true`), core gates не падают; `integrations status` всегда завершается с exit 0.

## CLI: `mygrace code-memory`

```bash
mygrace code-memory status [--format text|json] [--path <root>]
mygrace code-memory query <tool> [--project <cbm-project>] [--args '<json>'] [--format text|json] [--path <root>]
```

`status` (text/json envelope) — advisory: бинарник/версия/диапазон/подсказка и, если CBM доступен, проекты из read-only `list_projects`; exit 0 даже при unavailable/unsupported/disabled. `query`
выполняет один allowlisted read-only инструмент. JSON-аргументы (объект, ≤64 KiB) передаются в CBM через **stdin**; `project` выбирается через `--project` или `args.project` и
подставляется адаптером, если отсутствует. Shell не используется.

CBM вызывается как `codebase-memory-mcp cli --quiet --json <tool>` — argv-only, scrubbed env (без унаследованных секретов; форсируются `DISABLE_TELEMETRY=1`, `DO_NOT_TRACK=1`),
timeout `timeoutMs`, лимит вывода 8 MiB. Ответ парсится защитно: `structuredContent` → JSON в `content` → plain text; `isError` становится `CBM_TOOL_ERROR`. Вывод — untrusted
reference data.

Allowlist (13 read-only): `list_projects`, `index_status`, `check_index_coverage`, `get_graph_schema`, `get_architecture`, `get_file_outline`, `get_code_snippet`,
`search_graph`, `search_code`, `trace_path`, `query_graph`, `detect_changes`, `compare_graphs`. Заблокированы до spawn: `index_repository`, `delete_project`, `manage_adr`,
`ingest_traces`, а также любое неизвестное имя.

Примеры (реальные результаты v0.13.0 — в [pilot-отчёте](../codebase-memory-pilot.md)):

```bash
mygrace code-memory query search_graph --project mygrace --args '{"name_pattern":"^resolveIntegration$","limit":5}'
mygrace code-memory query get_architecture --project mygrace --args '{"aspects":["languages","entry_points"]}'
mygrace code-memory query trace_path --project mygrace --args '{"function_name":"resolveIntegration","direction":"outbound","depth":1,"limit":5}'
mygrace code-memory query detect_changes --project mygrace --args '{"scope":"files","changed_limit":5}'
mygrace code-memory query query_graph --project mygrace --args '{"query":"MATCH (f:Function) RETURN f.name LIMIT 3"}'
```

Ошибки и exit-коды (`query`; `status` — всегда 0):

| Код | Exit | Когда |
|---|---|---|
| `CBM_UNAVAILABLE` | 2 | бинарник отсутствует/выключен/не найден |
| `CBM_VERSION_UNSUPPORTED` | 2 | версия вне `versionRange` |
| `CBM_TOOL_NOT_ALLOWED` | 2 | пишущий или неизвестный tool, отказ до spawn |
| `CBM_INVALID_ARGS` | 2 | args не JSON-объект, >64 KiB или неверная форма |
| `CBM_TOOL_ERROR` | 1 | CBM вернул `isError` или ненулевой exit (ограниченный detail) |
| `CBM_TIMEOUT` | 1 | превышен `timeoutMs` |
| `CBM_INVALID_OUTPUT` | 1 | не разобран envelope/JSON или вывод >8 MiB |

## DSH и ручная MCP-граница

- CBM v0.13.0 перечисляет 46 automatic/conditional client surfaces; **DSH среди них нет** (проверено по `--help` 2026-12-26). Официальной DSH-интеграции, hooks или плагина MyGRACE не
  добавляет и конфиги DSH не правит.
- Рекомендуемый путь — `mygrace code-memory` (allowlist 13 read-only). Если оператор вручную добавляет CBM MCP-строку в DSH-конфиг, ручная конфигурация открывает все 17 CBM tools,
  включая 4 пишущих: настройте permissions/approval DSH и не выдавайте агенту write-tools без review; hooks/daemon/Lens для этого не нужны.
- У upstream есть `--tool-profile=analysis|scout` (ограниченная поверхность), но MyGRACE на него не полагается: allowlist адаптера — авторитетная граница. MyGRACE не настраивает
  клиентов автоматически.

## Безопасность и trust

- CBM-бинарник, его кэш (`~/.cache/codebase-memory-mcp/`, в пилоте `mygrace.db` ~22 MB) и опциональный `.codebase-memory/graph.db.zst` — сторонние untrusted-данные. Индекс может
  содержать чувствительный код/доки; ограничьте доступ к кэшу и не индексируйте секреты.
- Адаптер: без сети, argv-only (`shell: false`), scrubbed env, timeout, output cap; только read-only tools; никаких записей в проект и никакой индексации.
- `mygrace trust` покрывает только project-declared commands и **не делает CBM доверенным**; trust-запись не заменяет review бинарника. CBM не участвует в `mygrace verify`/`ci`.
- Вывод CBM — untrusted reference text (prompt-injection surface), не verification evidence и не доказательство полноты статического анализа; ошибки и устаревание графа возможны.
  Перепроверяйте выводы в коде/доках.
- `checksums.txt`, SLSA/cosign/VirusTotal — upstream-свидетельства; совпадение SHA-256 проверено, независимого security review CBM не было. Установщик upstream по умолчанию
  настраивает клиентов и hooks; ручная MCP-конфигурация открывает write-tools. См. [security self-audit](../security-self-audit.md) и [SECURITY.md](../../SECURITY.md).

## Остаточные ограничения безопасности

- POSIX group-kill при timeout/output-cap убивает direct child и потомков в его process group; **setsid/double-forked** потомки могут пережить вызов (promise ограничен 250 ms settle, но silent holder возможен). Это не sandbox; для строгой изоляции запускай CBM в отдельном контейнере/пользователе.
- `query_graph` принимает произвольный read-Cypher от агента; гарантия read-only опирается на upstream-проверку CBM (CREATE/SET/DELETE отклоняются в v0.13.0 по наблюдению, но это не аудит upstream). MyGRACE-allowlist не является Cypher-парсером.
- CBM-запросы **не** пишутся в `.mygrace/audit.log` (в отличие от project-команд/trust-исполнения); аудит CBM ведётся на стороне CBM/оператора.
- Windows/macOS/arm64 runtime не проверялись; Windows `.cmd` probing и kill/settle-семантика не покрыты тестами; считай Windows-поддержку непроверенной.
- `integrations.*.bin` — trusted operator configuration (см. выше), не доверяй project-relative bin в незнакомом checkout.

## Ограничения и non-goals

- DSH не входит в 46 поддерживаемых CBM клиентов; hooks/daemon/watcher/Lens и auto-index не используются. CBM CLI может внутренне поднимать временный runtime/daemon; постоянный
  daemon, hooks и watcher MyGRACE не запускает и не настраивает. Это не sandbox.
- Бинарник крупный: архив ~50 MB, распакованный ~352 MB; кэш ~22 MB на этом репозитории и содержит данные кода. Это не «лёгкая» зависимость.
- 510 открытых issues upstream на 2026-12-25: проект активен, но стабильность не гарантирована; статический анализ бывает неполным/устаревшим (в пилоте — 14 XML parse partials и 122
  unresolved calls).
- Нет автоматической интеграции в `impact` / `trace`, provider-режима, CBM Lens и write-tools; нет динамического независимого review (Qwen4 static cross-family review записан отдельно; partial). Upstream-заявления о 10x token reduction / 2.1x fewer calls и
  Smart CI (экспериментальный, только C/C++) MyGRACE не проверял. Версия вне `>=0.13 <0.14` не используется; MyGRACE не устанавливает и не обновляет CBM.

## Независимый review

Свежий same-family review (не независимый): [fresh self-review](../reviews/Phase-10-fresh-self-review.md). Пакет для человеческого/другой-семьи review: [`docs/reviews/Phase-10-independent-review-packet.md`](../reviews/Phase-10-independent-review-packet.md). Статический cross-family review Qwen4 Max записан в [Phase-10-qwen4-independent-review.md](../reviews/Phase-10-qwen4-independent-review.md) (current verdict partial; static only). Динамический независимый review/пентест — `Independent cross-review: NOT PERFORMED`; пакет остаётся для human/other-family dynamic review.

## Решение Phase-10

- CBM полезен как **опциональная** code/IaC intelligence для больших и инфраструктурных репозиториев, но не является core/default и не заменяет docs/V-M/trust, Archify или Octocode.
- В v4.30.0: bridge + read-only адаптер (`mygrace code-memory`) + тесты на fake CBM; 13 read-only tools, 4 write-tools заблокированы; CLI 21, MCP 23, core skills 17. Бинарник не
  поставляется; auto-install/update/hooks/daemon/auto-index/persistence отсутствуют.
- `impact`/`trace` не обогащаются CBM автоматически; будущая provider-интеграция возможна только после отдельной оценки, явного opt-in и независимой проверки.
- Числа, фактические запросы и честный список «не измерено» — в [pilot-отчёте](../codebase-memory-pilot.md).

## Связанные документы

- [codebase-memory pilot](../codebase-memory-pilot.md) · [M-CODE-MEMORY](../modules/M-CODE-MEMORY.xml) · [M-INTEGRATIONS](../modules/M-INTEGRATIONS.xml) ·
  [M-CONFIG](../modules/M-CONFIG.xml) · [M-CLI](../modules/M-CLI.xml) · [M-CODE-GRAPH](../modules/M-CODE-GRAPH.xml)
- [V-M-CODE-MEMORY](../verification/V-M-CODE-MEMORY.xml) · [V-M-INTEGRATIONS](../verification/V-M-INTEGRATIONS.xml) · [Phase-10 plan](../plans/Phase-10.xml) ·
  [UC-021](../requirements.xml)
- [security self-audit](../security-self-audit.md) · [SECURITY.md](../../SECURITY.md) · [README](../../README.md#optional-integrations-adr-9) · [Archify bridge](archify-bridge.md)
