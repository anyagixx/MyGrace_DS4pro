# codebase-memory-mcp pilot — v0.13.0 на репозитории MyGRACE

**Дата:** 2026-12-26. **Статус:** author-run pilot; независимый динамический review **не проводился**; Qwen4 static cross-family review адаптера записан отдельно (partial; см. [Qwen review](reviews/Phase-10-qwen4-independent-review.md)). Результаты относятся к одному репозиторию, одной платформе (linux-amd64) и одному дню.

Цель — проверить полезность [DeusData/codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp) (CBM) для MyGRACE на реальном бинарнике v0.13.0. Связанные документы:
[bridge](harness/codebase-memory-bridge.md), [M-CODE-MEMORY](modules/M-CODE-MEMORY.xml), [V-M-CODE-MEMORY](verification/V-M-CODE-MEMORY.xml), [Phase-10](plans/Phase-10.xml).

## Что проверялось и границы

- **Проверено:** ручная загрузка pinned-архива, сверка SHA-256, распаковка, `--version`, cache-only индексация этого репозитория CBM CLI (замер lead), read-only запросы к индексу
  `mygrace`, список поддерживаемых клиентов из `--help` и help/аргументы read-only инструментов. После реализации адаптера — отдельный ручной smoke `mygrace code-memory status` и
  `mygrace code-memory query search_graph` на реальном v0.13.0 (оба exit 0) и 41 fake-binary тест адаптера (после review-фиксов; см. [fresh review](reviews/Phase-10-fresh-self-review.md)).
- **Не проверялось:** `mygrace trust` / `verify` / `ci` в рамках самого пилота, установка/обновление CBM, hooks/daemon/watcher/Lens, write-tools, CBM Smart CI, другие
  ОС/архитектуры, другие репозитории, IaC и cross-repo сценарии, модель/Lens, независимое ревью. Подробный список — ниже.
- Пилот не записывал файлы в репозиторий: `.codebase-memory` не создавался, `mygrace.config.json` не правился. Адаптер во время измерений не запускался; после его реализации
  выполнен отдельный read-only smoke. Изменения рабочего дерева в этот день относятся к документации/коду Phase-10, а не к CBM.

## Артефакт

| Параметр | Значение |
|---|---|
| Upstream / лицензия | [DeusData/codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), MIT |
| Релиз | [v0.13.0](https://github.com/DeusData/codebase-memory-mcp/releases/tag/v0.13.0) (2026-12-09) |
| Архив | `codebase-memory-mcp-linux-amd64.tar.gz` — 50 931 535 байт |
| SHA-256 архива | `599b1acb8330842e7a696265e33fbf00b9a251a52feb7e95fbb8fc84c9d20b89` |
| Сверка | совпал со строкой linux-amd64 в `checksums.txt` того же релиза |
| Бинарник | `/tmp/cbm/codebase-memory-mcp` — 352 478 816 байт |
| `--version` | `codebase-memory-mcp 0.13.0` |
| Содержимое архива | бинарник, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `install.sh` |

## Метод

- Архив скачан вручную из release v0.13.0 (не через `curl | bash`); SHA-256 сверен с `checksums.txt`, бинарник распакован. После загрузки CBM-запросы выполнялись локально; сеть в
  них не использовалась.
- Индексация: `codebase-memory-mcp cli` в cache-only режиме с `CBM_LOG_LEVEL=error`; проект назван `mygrace`; `.codebase-memory` не создавался. Повторная
  индексация/update/delete/manage_adr/ingest_traces не запускались; hooks, daemon, watcher и Lens не включались.
- Запросы: только read-only `cli --quiet <tool> --project mygrace --format json` (`list_projects`, `index_status`, `get_architecture`, `get_graph_schema`, `search_graph`,
  `query_graph`, `trace_path`, `detect_changes`); без записи в репозиторий. Отдельно проверен stdin-envelope через `cli --quiet --json`.
- `mygrace trust`, `mygrace verify`, `mygrace ci` в рамках пилота не запускались; адаптер проверен отдельно fake-binary тестами (41 tests, 400 expects; после review-фиксов) и ручным smoke на
  реальном v0.13.0 (`status` + `query search_graph`), см. [V-M-CODE-MEMORY](verification/V-M-CODE-MEMORY.xml).

## Измеренные результаты

| Метрика | Значение |
|---|---|
| Время индексации | 2.26 s (замер lead; повторно не индексировалось) |
| Файлов | 449 (замер lead) |
| Узлов / рёбер | 8 110 / 19 111 |
| Кэш | ~22 MB (`~/.cache/codebase-memory-mcp/mygrace.db` = 22 740 992 байт; плюс служебные файлы и логи) |
| Запись в репозиторий | нет; `.codebase-memory` не создан |
| `parse_partial` (best-effort XML) | 14 файлов |
| `unresolved_calls` | 122 |
| Статус индекса | `ready`, `indexed_at=2026-12-26T00:17:32Z` |
| Watcher | `watched=false`, причина `not_session_project` |
| `cross_repo` | `never_run` (cross-repo не проверялся) |

Языки (`get_architecture`): TypeScript 123, YAML 13, JavaScript 8, TOML 2, Bash 2.

Метки узлов: Class 2486, Function 1548, Section 1427, Variable 1109, File 438, Module 433, Interface 339, Folder 130, Type 69, DiagramElement 57, EnvVar 24, Method 15, ADR 14,
Diagram 7, Process 6, Route 6, Branch 1, Project 1.

Типы рёбер с ненулевыми счётчиками (26 в overview): DEFINES 7569, USAGE 4145, CALLS 2997, MENTIONS 1057, IMPORTS 1039, REFERENCES_FILE 888, CONTAINS_FILE 438, FILE_CHANGES_WITH
203, RAISES 143, CONTAINS_FOLDER 112, SIMILAR_TO 105, WRITES 103, SPAWNS 79, DIAGRAM_ARROW 66, CONFIGURES 50, SEMANTICALLY_RELATED 41, THROWS 19, CALL_REFERENCE 15, DEFINES_METHOD
15, HTTP_CALLS 6, INHERITS 5, OVERRIDE 5, TESTS_FILE 5, IMPLEMENTS 4, HAS_BRANCH 1, TESTS 1.

## Фактические read-only запросы

Все команды — из корня репозитория, с `CBM_LOG_LEVEL=error`; вывод сокращён.

1. `cli --quiet list_projects --format json` →
   `{"projects":[{"name":"mygrace","root_path":"/home/putopelatudo/Downloads/MyGrace_DS4pro-main","branch":"main"}],"total":1,"returned":1,"has_more":false}`.
2. `cli --quiet index_status --project mygrace --format json` → `status=ready`, `nodes=8110`, `edges=19111`, `parse_partial.count=14`, `unresolved_calls.count=122`,
   `watch.watched=false`, `cross_repo.status=never_run`.
3. `cli --quiet get_architecture --project mygrace --format json` → `total_nodes=8110`, `total_edges=19111`; языки, метки узлов и типы рёбер — выше.
4. `cli --quiet search_graph --project mygrace --name-pattern '^resolveIntegration$' --limit 3 --format json` → одна строка:
   `mygrace.src.grace-integrations.resolveIntegration Function src/grace-integrations.ts 581-716`, `in=8`, `out=23`.
5. `cli --quiet query_graph --project mygrace --query 'MATCH (f:Function) RETURN f.name LIMIT 3' --format json` → columns `["f.name"]`, rows `readIndexOrThrow`,
   `readIndexRawOrThrow`, `loadGraphEntriesOrThrow`.
6. `cli --quiet trace_path --project mygrace --function-name resolveIntegration --direction outbound --depth 1 --limit 5 --format json` → `callees_total=16`; на странице 5 callees:
   `parseVersionText`, `versionSatisfies`, `findExecutableOnPath`, `probeVersion`, `isDisabledValue`; `truncated=true`, есть `next_cursor`.
7. `cli --quiet detect_changes --project mygrace --format json` (на момент прогона) → `base=main`, `merge_base=d70fdea6d14942dd396ec36e78f00289d0189bb8`, `changed_total=17`,
   `seed_symbols=61`, `impacted_total=0`; в `changed_files` — docs/modules, docs/plans, docs/verification и analysis-диаграммы. Значения зависят от рабочего дерева.

## Проверка DSH-поддержки

`codebase-memory-mcp --help` перечисляет **46** automatic/conditional client surfaces (Claude Code, Codex CLI, Gemini CLI, Cursor, VS Code, Windsurf, Cline, Warp, Goose, Continue,
Visual Studio, TRAE, Roo Code, Amazon Q, Pochi, Pi, Sourcegraph Cody, Oh My Pi, agentty и др.); **DSH/DeepSeek в списке отсутствует**. Ручные/UI-цели (Qodo, JetBrains, Replit,
Plandex, SWE-agent, BLACKBOX, Jules, CodeRabbit и др.) также не включают DSH. Официальной DSH-интеграции нет; installer/`--clients` не даст строку для DSH, hooks MyGRACE не
добавляет и конфиги DSH не правит.

## Security и supply-chain наблюдения

- SHA-256 архива совпал с `checksums.txt`; архив содержит MIT `LICENSE` и `THIRD_PARTY_NOTICES.md`. `checksums.txt` получен из того же релиза, поэтому совпадение подтверждает
  консистентность с релизным листом, а не происхождение само по себе. SLSA/cosign/VirusTotal-материалы upstream MyGRACE независимо не проверял.
- Бинарник крупный (352 MB распакованный, ~50 MB архив). Upstream заявляет 17 MCP tools; 4 из них пишущие (`index_repository`, `delete_project`, `manage_adr`, `ingest_traces`).
  Ручная MCP-конфигурация открывает все 17; `--tool-profile=analysis|scout` ограничивает поверхность, но MyGRACE на него не полагается.
- Upstream installer по умолчанию настраивает обнаруженных клиентов и (по наблюдению lead) hooks; в help есть `--skip-config` и `--hooks|--no-hooks`. MyGRACE installer CBM не
  запускает и рекомендует ручную распаковку (см. bridge).
- Кэш индекса (~22 MB на этом репо) может содержать чувствительный код/доки; доступ к `~/.cache/codebase-memory-mcp/` и `.codebase-memory/` (при persistence) нужно ограничивать. В
  пилоте persistence не использовался, `.codebase-memory` в репозитории не появился.
- Read-only запросы выполнялись локально; сеть в них не использовалась. Это не доказывает отсутствие сетевых функций у CBM вообще: upstream заявляет их отсутствие в обычной работе,
  но MyGRACE это не аудирует.
- Автор пилота не проверял CBM на наличие независимого security review; см. [security self-audit](security-self-audit.md).

## Оценка относительно MyGRACE

**Что полезно**

- Граф кода, docs и (по upstream) IaC; 165 языков; 13 read-only инструментов для architecture/search/trace/impact-like запросов; быстрый локальный индекс (2.26 s на 449 файлах) и
  отсутствие сети в запросах.
- Может дополнять разведку по большим/infra-репозиториям и cross-service/cross-repo вопросам там, где docs graph/Octocode/Archify недостаточно; но в этой фазе — только через
  отдельную команду, не автоматически.

**Что пересекается/конфликтует**

- CBM сам индексирует docs (Section/ADR/Diagram), но это **не** docs graph MyGRACE: 14 XML parse partials в пилоте показывают, что XML-структуры разбираются best-effort;
  ADR/диаграммы CBM не авторитетны.
- `detect_changes` / `trace_path` CBM — про граф кода, а не про proof chain MyGRACE (`trace`) и не про module/V-M blast radius (`impact`); смешивать результаты без отдельного
  дизайна нельзя.
- Write-tools, hooks, daemon, auto-index/persistence и MCP-строка со всеми 17 tools противоречат границе MyGRACE (детерминизм, офлайн, read-only, trust); крупный бинарник и 510
  открытых issues — операционный риск.
- Upstream-заявления (10x token reduction, 2.1x fewer calls; Smart CI — экспериментальный, только C/C++) не проверялись и не используются как аргумент.

## Решение (Phase-10)

Read-only адаптер + bridge-документация; **без** бандла бинарника и runtime-зависимости, **без** auto-install/update/hooks/daemon/auto-index/persistence, **без** write-tools,
**без** auto-enrichment `impact` / `trace`. CLI 21, MCP 23, core skills 17. CBM остаётся optional и ставится оператором вручную; его вывод — untrusted reference, а не verification
evidence.

**Критерии для будущей provider-интеграции и независимой оценки:**

- появление стабильной официальной DSH-поддержки или подтверждённого read-only tool-profile, достаточного для сценариев MyGRACE;
- независимая оценка качества графа, стабильности версий и security review, а также сравнение с Octocode и docs graph — а не только upstream-бенчмарки;
- явный opt-in, allowlist, отсутствие auto-index/daemon/hooks, защита кэша, тесты на fake-бинарниках и офлайн-режим;
- отдельный дизайн provider-режима для `impact`/`trace` с явной границей «untrusted reference», если он вообще понадобится.

## Что НЕ измерялось / не проверялось

- Реальное сравнение с Octocode (скорость/качество/покрытие) — не проводилось.
- Другие платформы (Windows/macOS/arm64), другие репозитории, IaC-репозитории (K8s/Helm/Terraform/Ansible/CI/Docker), cross-service/cross-repo сценарии.
- CBM Smart CI (экспериментальный, C/C++) и его качество.
- CBM Lens/UI и загрузка моделей; hooks, daemon, watcher, auto-index, write-tools, `install.sh`/install/update.
- MyGRACE-адаптер не входил в исходный пилот; после реализации проверен fake-binary тестами и ручным smoke `status`/`query search_graph` на реальном v0.13.0. `mygrace trust`/`verify`/`ci` в самом пилоте не запускались.
- Независимое ревью/пентест CBM или этого пилота; upstream-заявления о 10x token reduction / 2.1x fewer calls и SLSA/cosign/VirusTotal-материалы.
- Долговременная свежесть/инкрементальные обновления индекса и поведение на больших монорепозиториях.

## Расширенный пилот

Дополнительный ad-hoc проход (demo-store, IaC fixture, cross-repo, daemon/Lens, write-tools, что осталось непроверенным) — в [расширенном отчёте](codebase-memory-pilot-expanded.md). Пакет для независимого human/other-family review — [review-пакет](reviews/Phase-10-independent-review-packet.md).

## Связи

- [Bridge](harness/codebase-memory-bridge.md) · [M-CODE-MEMORY](modules/M-CODE-MEMORY.xml) · [V-M-CODE-MEMORY](verification/V-M-CODE-MEMORY.xml) ·
  [M-INTEGRATIONS](modules/M-INTEGRATIONS.xml) · [Phase-10](plans/Phase-10.xml) · [security self-audit](security-self-audit.md) · [SECURITY.md](../SECURITY.md)
