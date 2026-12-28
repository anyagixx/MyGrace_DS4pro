# MyGRACE — матрица функций: что делает, как вызывать, кому

**Версия:** v4.34.0 · **Актуальный справочник:** [README — Complete tool and feature catalog](../README.md#complete-tool-and-feature-catalog)

Это практическая карта всех поверхностей MyGRACE: CLI (23 команды), MCP (23 инструмента),
17 навыков (skills), git/DSH/CI guardrails, опциональные интеграции и служебные
скрипты. Для каждой функции указано: что она делает, как её вызвать, как с ней
работать и кому она предназначена.

## Легенда: кому это нужно

| Код | Аудитория | Что это значит на практике |
|---|---|---|
| **A** | ИИ-агент | Основной исполнитель: читает индексы, готовит контекст, пишет код/документы, запускает проверки. Обычно вызывает CLI или MCP-инструмент; навык подсказывает процесс. |
| **H** | Человек | Решение/доверие/установка/приёмка. Агент может предложить или подготовить, но не должен делать это молча за человека: `trust`, `setup install/hooks/guard/ci`, `phase freeze`, отзыв доверия, review/decision ledgers. |
| **B** | Оба | Доступно и человеку, и агенту; разница в канале и правах (например, человек ставит интеграцию, агент читает её результат). |
| **CI** | Автоматика | Git hooks, GitHub Actions, release-скрипты. Человек настраивает один раз; дальше запускает CI/хук. |

**Каналы вызова:**

- **CLI:** `mygrace <команда> ...`, обычно с `--path .` и `--format json` для машинного вывода.
- **MCP:** `mcp__mygrace__<tool>` в DSH (или `mygrace_<tool>` в MCP-клиенте); аргументы валидируются схемой, `path` — абсолютный корень проекта. MCP-сервер — транспортный адаптер над CLI.
- **Skills:** 17 навыков в `skills/mygrace/`; агент загружает подходящий через инструмент `skill` (DSH), человек может попросить агента применить навык.
- **Hooks / CI:** `.git/hooks/*`, `.github/workflows/mygrace.yml`, плагин guard; настраиваются человеком, исполняются автоматически.
- **Служебные скрипты:** `bun run ...` для разработки/релиза, см. отдельную таблицу ниже.

**Общие правила работы:**

- Выход CLI — текст или JSON-конверт `{ ok, exitCode, findings[], data?, error?, meta }`; коды выхода: `0` успех, `1` findings/провал, `2` usage/config/trust-отказ, `3` внутренняя ошибка.
- `.mygrace/` — локальное состояние: **никогда не коммитить**. `trust.json`, `audit.log`, `last-failures.md`, `evidence/` живут там.
- `mygrace trust` — **человеческий** checkpoint. Агент не записывает trust; MCP `mygrace_trust` только читает (`trust --check`).
- `--allow-commands` и `--allow-unsafe-commands` — явные человеческие overrides. MCP-инструменты `mygrace_verify` и `mygrace_ci` не экспонируют unsafe-override (он CLI-only).
- `ci` без `--tests` **не запускает** проектные команды: он проверяет консистентность артефактов и пишет `modules covered (verification declared; checks not executed)`. `verify` и `ci --tests` исполняют проверки только после trust (или явного opt-in).

---

## 1. Навигация, контекст и доказательства

| Функция | Что делает | Как вызвать | Как работать | Кому |
|---|---|---|---|---|
| **`status`** | Снимок здоровья проекта: модули/фазы/верификации, покрытие, lint-сводка. | `mygrace status --path . --format json`<br>MCP: `mygrace_status` | Читает три индекса и запускает lint-сводку; JSON `data` — счётчики и findings. Exit 1 при ошибках индексов/lint. | **B** |
| **`next`** | Одна детерминированная рекомендация, что делать дальше. | `mygrace next --path . --format json`<br>MCP: `mygrace_next` | Прочитай `data.action.code`, выполни `command`/`summary`. Лестница: `INIT_PROJECT` → `FIX_INDEX` → `FIX_LINT_ERRORS` → `ADD_VERIFICATION_COVERAGE` → `TRUST_COMMANDS` → `VERIFY_MODULE` → `REFRESH_WARNINGS` → `PLAN_PROJECT` → `NEXT_PHASE` → `NOTHING_TO_DO`. `PLAN_PROJECT` — когда модулей/фаз ещё нет; это не «проект готов». | **A** |
| **`inspect module index`** | Читает `docs/graph-index.xml` (или шарды) как есть. | `mygrace inspect module index --path .`<br>CLI-only | Используй первым перед чтением `docs/modules/M-*.xml`; не сканируй все модули. | **A** |
| **`inspect module find`** | Поиск/фильтр модулей по id, имени, пути, типу, статусу, зависимостям. | `mygrace inspect module find auth --status done --type INTEGRATION --path . --format json`<br>MCP: `mygrace_find_modules` | Возвращает совпадения из индекса; `QUERY` — подстрока. Удобно вместо grep по `docs/modules/`. | **A** |
| **`inspect module show`** | Показывает `docs/modules/M-XXX.xml`; при `--with-verification` добавляет `V-M-XXX.xml`. | `mygrace inspect module show M-AUTH --with-verification --path .`<br>MCP: `mygrace_show_module` (`withVerification`) | Читай контракт, `MODULE_MAP`, блоки и verification перед изменением кода. | **A** |
| **`inspect module list`** | Список модулей с фильтрами `--status`, `--type`. | `mygrace inspect module list --status pending --type CORE_LOGIC --path .`<br>MCP: `mygrace_find_modules` | Для обзора/планирования; шард-прозрачно. | **A** |
| **`inspect module shard`** | Генерирует шарды индекса (`shard-<slug>.xml`) и переписывает корневой индекс; по умолчанию dry-run. | `mygrace inspect module shard --group-by type --path .`<br>`mygrace inspect module shard --group-by type --apply --path .` | Смотри план → применяй `--apply` (бэкап в `.mygrace/backups/`); `--dry-run` вместе с `--apply` — ошибка. Нужно, когда граф приближается к cap. | **B** |
| **`inspect phase index`** | Читает `docs/plan-index.xml`. | `mygrace inspect phase index --path .`<br>CLI-only | Сначала индекс фаз, затем конкретная `Phase-N.xml`. | **A** |
| **`inspect phase show`** | Показывает `docs/plans/Phase-N.xml`. | `mygrace inspect phase show Phase-5 --path .`<br>MCP: `mygrace_show_phase` | Читай только текущую/нужную фазу. | **A** |
| **`inspect verification index`** | Читает `docs/verification-index.xml`, фильтр по приоритету. | `mygrace inspect verification index --priority high --path .`<br>MCP: `mygrace_list_verifications` | Быстрый обзор V-M; детали — через `module show --with-verification` или `inspect file show`. | **A** |
| **`inspect file show`** | Показывает контракты, `MODULE_MAP`, блоки и summary конкретного файла. | `mygrace inspect file show src/grace-radar.ts --root . --contracts --blocks`<br>MCP: `mygrace_show_file` | `--root` — база для относительного пути; удобно для чтения `MODULE_CONTRACT` без полного файла. | **A** |
| **`trace`** | Прослеживает цепочку: требования → модуль → проверка → тесты → команды → фазы → зависимые; выдаёт коды gap'ов. | `mygrace trace M-RADAR --path . --format json`<br>`mygrace trace M-RADAR --code --strict-contracts --path .`<br>MCP: `mygrace_trace` | `--code` проверяет `MODULE_MAP` по Octocode (опционально); `--strict-contracts` превращает предупреждения в ошибки. Смотри `findings` на `MISSING_VERIFICATION_REF`, `NO_REQUIREMENT_LINK` и т.п. | **A** |
| **`impact`** | Карта blast radius: изменённые файлы → модули, транзитивные зависимые, verification/tests, фазы, команды. | `mygrace impact --files src/a.ts --path . --format json`<br>`mygrace impact --staged --code-graph --path .`<br>MCP: `mygrace_impact` | Источник изменений: `--files`, `--staged`, `--since <ref>`, иначе `git diff HEAD`. `--code-graph` добавляет реальные import-рёбра Octocode. Запускай до/после правок. | **A** |
| **`projects`** | Обнаружение MyGRACE-проектов в monorepo и сводка по каждому. | `mygrace projects --path . --depth 4 --format json`<br>MCP: `mygrace_projects` | `--strict` делает warning'и ошибками; `--depth` ограничивает обход; `truncated` показывает обрезку. | **B** |
| **`context packet`** | Готовый self-contained worker prompt по модулю. | `mygrace context packet M-AUTH --path . --format json`<br>MCP: `mygrace_context` с `mode: packet` | Отдаёт контекст/контракт/план для делегирования; читай перед правкой модуля. | **A** |
| **`context focus`** | Минимальный рабочий набор (файлы/модуль/verification) для точечной работы. | `mygrace context focus M-AUTH --path . --format json`<br>MCP: `mygrace_context` с `mode: focus` | Когда контекст ограничен; не заменяет чтение контракта при изменении публичного интерфейса. | **A** |
| **`context cost`** | Оценка контекстного бюджета/стоимости чтения индексов и сущностей. | `mygrace context cost --path . --format json`<br>MCP: `mygrace_context` с `mode: cost` | Используй перед загрузкой больших модулей/фаз; цифры — модель токенов/строк. | **A** |
| **`context guidance`** | Поиск/получение внешних guidance-пакетов (local или CLI), lock/sign/registry. | `mygrace context guidance "auth patterns" --path .`<br>`mygrace context guidance --id <id> --pack <pack> --path .`<br>MCP: `mygrace_context` с `mode: guidance` | Результат — **untrusted reference text**, не исполняй и не сохраняй автоматически. `--lock` фиксирует lockfile; `--check-lock` проверяет; `--keygen`/`--sign` — подпись; `--registry`/`--check-registry` — npm provenance (сеть). CLI-пакеты требуют trust/`--allow-commands`. | **B** |
| **`setup doctor`** | Диагностика окружения/проекта: DSH, skills, MCP row, dev tools, интеграции. | `mygrace setup doctor --path . --format json`<br>MCP: `mygrace_doctor` | Запускай при проблемах установки/MCP; exit 1 при ошибках. | **B** |

---

## 2. Онбординг, планирование и авторство

| Функция | Что делает | Как вызвать | Как работать | Кому |
|---|---|---|---|---|
| **`setup init`** | Создаёт `docs/` (индексы, требования, технологии, шаблоны), `AGENTS.md`, `mygrace.config.json`, `.gitignore` (`.mygrace/`). | `mygrace setup init --path . --name MyProject`<br>`mygrace setup init --path . --from-code --verify-kit --name MyProject` | Без `--force` существующие файлы не перезаписывает. `--from-code` — черновик по исходникам; `--verify-kit` (только с `--from-code`) добавляет PLAYBOOK, feature/scenario guides, runner и `_kit.mjs`. После — отредактируй требования/контракты и запусти `next`/`lint`. | **B** (обычно человек; агент может в новом проекте) |
| **`setup init --from-code`** | Черновик модулей (по каталогам), V-M, `Phase-1`, `docs/adoption-report.md`; Python/JS/TS эвристики; planned-тесты для модулей без тестов. | `mygrace setup init --from-code --path . --name MyProject --max-modules 40` | Изменяет только docs, не код/тесты. Проверь имена (route-скобки очищаются), `DEPENDS`, `--test`-плейсхолдеры `planned="true"`, `testRunner` (npm/pnpm/yarn/bun). Группировка всё ещё по каталогам — вложенные границы ревьюй вручную. | **B** |
| **`setup init --verify-kit`** | Пишет `docs/verification/PLAYBOOK.md`, features/scenarios guides, `scripts/mygrace-verify/verify.mjs` и `_kit.mjs`; без `--from-code` — exit 2. | `mygrace setup init --from-code --verify-kit --path . --name MyProject` | Runner — проектная команда: проверь его, подключи как `<check-N>` и запусти `mygrace trust` (человек). `node scripts/mygrace-verify/verify.mjs run` пишет evidence в `.mygrace/evidence/`. | **B** |
| **`module new`** | Создаёт контракт модуля `M-XXX.xml`, `V-M-XXX.xml` и строки в обоих индексах; опционально добавляет шаг в фазу. | `mygrace module new M-AUTH --name "Auth" --path src/auth.ts --test test/auth.test.ts --phase Phase-1 --depends M-CONFIG --type CORE_LOGIC --priority high --root .` | `--test` теперь можно не указывать: создаётся pending V-M с `planned="true"` плейсхолдером. Путь к исходнику должен существовать. Проверь XML и запусти `lint --strict`. | **A** |
| **`module open` / `module close`** | Атомарно меняет `STATUS` модуля, его V-M и обе строки индексов на `wip`/`done`. | `mygrace module open M-AUTH --path .`<br>`mygrace module close M-AUTH --path .` | `close` — после реальной реализации и проверок; контракт/сценарии/команды не меняются. | **A** |
| **`verification scaffold`** | Создаёт `docs/verification/V-M-XXX.xml` и строку в verification-index для существующего модуля. | `mygrace verification scaffold M-AUTH --test test/auth.test.ts --command "bun test test/auth.test.ts" --priority high --root .` | `--test` необязателен → planned-плейсхолдер. Проверь сценарии/маркеры и команду; затем trust (человек) перед запуском. | **A** |
| **`phase new`** | Создаёт `docs/plans/Phase-N.xml` и строку в plan-index. | `mygrace phase new Phase-6 --name "Next" --description "..." --root .` | Добавляй шаги (`<step-N module="M-XXX" .../>`) и держи `steps`-атрибут в синхроне; проверяй `lint --strict`. | **A** |
| **`phase open` / `phase close`** | Меняет статус фазы на `wip`/`done` в файле и индексе. | `mygrace phase open Phase-6 --path .`<br>`mygrace phase close Phase-6 --path .` | Закрывай фазу после выполнения шагов и проверок; `next` подскажет `NEXT_PHASE` или `PLAN_PROJECT` при пустом плане. | **A** |
| **`phase freeze`** | Фиксирует SHA-256 требований, V-M и optional decisions/reviews в `docs/freeze.json`. | `mygrace phase freeze Phase-5 --path .`<br>`mygrace phase freeze Phase-5 --force --path .` | **Приёмка — человек.** Без изменений идемпотентно; при изменении артефактов отказывает без `--force`. Проверка дрейфа: `lint/ci --frozen`. `--force` — только после ревью. | **H** |
| **Навык `mygrace-init`** | Интерактивный bootstrap нового проекта (вопросы → docs/AGENTS/config). | Агент загружает skill `mygrace-init` | Когда `next` даёт `INIT_PROJECT` или проект с нуля. | **A** (запрос человеком) |
| **Навык `mygrace-plan`** | Проектирует модули, фазы, verification; пишет сущности и индексы. | Skill `mygrace-plan` | Используй при `PLAN_PROJECT`/`NEXT_PHASE`; сначала требования/технологии, затем сущности и индексы. | **A** |
| **Навык `mygrace-verification`** | Проектирует сценарии, маркеры, test-files и evidence. | Skill `mygrace-verification` | Для `ADD_VERIFICATION_COVERAGE`; planned-тесты отмечаются `planned="true"` до реализации. | **A** |
| **Навык `mygrace-execute`** | Пошаговое исполнение текущей фазы/модуля по индексам. | Skill `mygrace-execute` | Основной цикл: `next` → контекст модуля → правка → `lint`/`verify` → индексы. | **A** |
| **Навык `mygrace-multiagent-execute`** | Параллельные волны через DSH-субагентов, роли и disjoint write scopes. | Skill `mygrace-multiagent-execute` | Для нескольких независимых модулей; контроллер владеет индексами и merge-диффом. | **A** |
| **Навык `mygrace-refactor`** | Безопасная реструктуризация с атомарным обновлением индексов/контрактов. | Skill `mygrace-refactor` | Для rename/move/split/merge/extract; после — `impact`/`trace`/`lint`. | **A** |
| **Навык `mygrace-reviewer`** | Аудит целостности (scoped/wave/full), проверка того, что не ловит lint, восстановление индексов. | Skill `mygrace-reviewer` | Перед merge/закрытием волны/фазы; не заменяет человеческий review. | **A** |
| **Навык `mygrace-grilling`** | Жёсткое интервью по frontier-вопросам до планирования. | Skill `mygrace-grilling` (также запросы `grill-me`/`grill-with-docs`) | Когда требования/границы неясны до `mygrace-plan`. | **A** (по запросу человека) |
| **Навык `mygrace-domain-modeling`** | Глоссарий + разреженные ADR; терминология и границы. | Skill `mygrace-domain-modeling` | Перед/во время планирования; ADR складываются в `docs/adr/`. | **A** |

---

## 3. Качество, доверие и проверки

| Функция | Что делает | Как вызвать | Как работать | Кому |
|---|---|---|---|---|
| **`lint`** | Проверяет XML, индексы↔сущности, пути, зависимости, caps/budgets, разметку, verification refs, evidence, blind-spots, test-files, freeze, провайдеров. | `mygrace lint --path . --strict`<br>`mygrace lint --changed --base HEAD --path . --format json`<br>MCP: `mygrace_lint` | Флаги: `--strict`, `--changed`, `--base`, `--files`, `--allow-missing-docs`, `--without-providers`, `--require-counterexamples`, `--require-independent`, `--implementer-family`, `--frozen`, `--allow-commands`, `--allow-unsafe-commands`. `--strict` валит warning'и. Информационные findings о planned-тестах не мешают `All checks passed`. | **A / CI** |
| **`ci`** | Единый gate: strict lint + status + coverage (+ опционально trust-gated tests). | `mygrace ci --path .`<br>`mygrace ci --tests --module M-AUTH --path . --format json`<br>MCP: `mygrace_ci` | Без `--tests` **не исполняет** тесты; текст: `modules covered (verification declared; checks not executed)`, `Tests: not run`. `--tests` требует trust/`--allow-commands`; `--allow-unsafe-commands` — только CLI и только после ревью. `--frozen`, `--require-counterexamples`, `--require-independent` — opt-in. | **A / CI** |
| **`verify`** | Запускает объявленные `<module-checks>` для модуля/всех/изменённых, даёт компактный digest и `.mygrace/last-failures.md` при провале. | `mygrace verify --module M-AUTH --path .`<br>`mygrace verify --all --require-markers --path .`<br>MCP: `mygrace_verify` | Сначала человек запускает `mygrace trust` после ревью команд/скриптов. `--module`, `--all`, `--changed` (+`--files`/`--base`), `--require-markers`, `--concurrency`, `--allow-commands`; MCP не даёт unsafe. Провал → exit 1; отказ trust/политики → exit 2. | **A** (после **H** trust) |
| **`trust`** | Показывает команды, записывает хэши в `.mygrace/trust.json`, проверяет/сравнивает/отзывает запись. | `mygrace trust --path .`<br>`mygrace trust --check --path .`<br>`mygrace trust --diff --path .`<br>`mygrace trust --revoke --path .`<br>MCP: `mygrace_trust` (только `--check`) | **Только человек.** Сначала прочитай выводимые команды и скрипты/тесты, которые они запускают; `--allow-commands` — для shell/metacharacter команд, осознанно. `--check`/`--diff` — exit 1 при отсутствии/устаревании/изменении. MCP-инструмент ничего не пишет. | **H** |
| **`.mygrace/trust.json`** | Локальная запись доверия к исполняемому объявлению (команды + `<test-files>`/planned; не скрипты/тесты). | Создаётся `mygrace trust`; проверяется `trust --check`, `verify`, `ci --tests` | Не коммитить; при изменении `<module-checks>`/`<test-files>`/`testRunner` — переревью и повторный `mygrace trust`. `allowCommands: true` в конфиге обходит запись — не используй в недоверенных клонах. | **H** пишет; **A** читает через гейты |
| **`.mygrace/audit.log`** | Локальный append-only JSONL: исполнения, отказы политики, guard-события. | Создаётся автоматически; читается `mygrace setup guard stats` / вручную | Не коммитить; best-effort, не tamper-proof. Используй для диагностики, не как compliance-запись. | **H / B** |
| **`setup init --from-code --verify-kit` + runner** | Генерирует и запускает сценарные проверки с evidence в `.mygrace/evidence/`. | `node scripts/mygrace-verify/verify.mjs run --map <name> --evidence-dir .mygrace/evidence/<run>` | Runner — проектная команда: его нужно проверить и подключить как `<check-N>`, затем `mygrace trust`. Сценарии — `.mjs`; `_kit.mjs` даёт `runCommand`, `startService`, `waitForHttp`, `writeEvidence` и др. | **B** (H доверяет; A запускает) |
| **`--require-counterexamples`** | Требует `<counterexample>` для каждого V-M со `<scenario-*>`; без него — warning `COUNTEREXAMPLE_MISSING`. | В `lint`/`ci`: `--require-counterexamples` | Counterexample: `scenario`, `baseline="fail|pass|absent"`, `evidence`; scenario должен существовать (`COUNTEREXAMPLE_UNKNOWN_SCENARIO`). | **A / CI** |
| **`--require-independent` / `--implementer-family`** | Проверяет, что `<evidence>` содержит независимого верификатора (`verifierModel`+`verifierFamily`, `verdict=pass`, `head`), и не совпадает с семьёй исполнителя. | `mygrace lint --require-independent --implementer-family anthropic --path .`<br>`mygrace ci --require-independent --path .` | Провенанс — **метаданные**, не криптодоказательство; `verdict`/`head` валидируются в lint. Если независимой проверки не было — честно пиши `NOT PERFORMED`. | **A / CI** |
| **`--frozen`** | Проверяет drift `docs/freeze.json`: требования, V-M, decisions/reviews. | `mygrace lint --frozen --path .`<br>`mygrace ci --frozen --path .` | Freeze создаётся человеком (`phase freeze`); коды: `FREEZE_MISSING`, `FREEZE_DRIFT`, `FREEZE_DECISIONS_DRIFT`, `FREEZE_REVIEWS_DRIFT`, `FREEZE_INVALID`. Это дисциплина дрейфа, не immutable ledger. | **CI / A** |
| **`planned="true"` в `<test-files>`** | Помечает тест как проектируемый, но ещё не реализованный. | В `V-M-XXX.xml`: `<file planned="true">test/x.test.ts</file>` | Пока V-M `pending`/`wip`: lint/ci дают info (`TEST_FILE_PLANNED`/`TEST_FILES_PLANNED`), не ошибку; `next` держит `ADD_VERIFICATION_COVERAGE`; `verify` откажет `TEST_FILE_PLANNED`. Для `done` V-M пустые test-files — ошибка в lint и ci. | **A / H** |
| **Blind-spots и counterexamples** | Явные пробелы проверок и доказательства, что сценарий умеет падать. | В `V-M-XXX.xml`: `<blind-spots><blind-spot scenario="scenario-1" substitute="...">...</blind-spot></blind-spots>`; `<counterexamples><counterexample scenario="scenario-1" baseline="fail" evidence="..."/></counterexamples>` | Сценарий должен существовать; описание blind-spot <10 символов → warning; нет substitute → warning (`BLIND_SPOT_NO_SUBSTITUTE`). См. `trace` readiness. | **A / H** |
| **Feature maps / evidence** | Проверяемые критерии фич, привязанные к scenario-скриптам, и структурированные evidence-блоки. | Файлы `docs/verification/features/<feature>/feature-map/*.md`; `<evidence source="..." generatedAt="...">...</evidence>` | Валидируются lint; evidence старше 90 дней — warning; `verdict`/`head`/provenance — проверяются. Не заменяй реальные тесты текстом. | **A / H** |

---

## 4. Guardrails, установка в DSH и CI

| Функция | Что делает | Как вызвать | Как работать | Кому |
|---|---|---|---|---|
| **`setup install`** | Устанавливает 17 skills в `$DSH_HOME/skills`, PATH-free MCP-row и launcher в DSH-профиль; опционально LIVE status panel. | `mygrace setup install --profile web`<br>`mygrace setup install --profile web --dry-run`<br>`mygrace setup install --uninstall`<br>`mygrace setup install --panel --node` | **Человек** запускает после ревью; `--dry-run` показывает план; `--uninstall` откатывает; `--node` — Node 22.6+ bundle; `--dsh-home`/`--profile` — выбор окружения. `--bundle` удалён. | **H** |
| **`setup hooks`** | Управляет git hooks: pre-commit (`mygrace ci`) и pre-push (`ci` + trust-gated `verify --all`). | `mygrace setup hooks install --path .`<br>`mygrace setup hooks status --path .`<br>`mygrace setup hooks remove --path .` | **H** ставит/удаляет; `status` — **B**. Existing unmanaged hooks не перезаписываются без `--force` (бэкап `.mygrace-backup`). Trust не записывают; pre-push требует trust для verify. | **H** (install/remove), **B** (status) |
| **`setup guard`** | Устанавливает/удаляет DSH guard plugin; `status`/`stats` показывают состояние и статистику audit. | `mygrace setup guard install --profile web`<br>`mygrace setup guard status --profile web`<br>`mygrace setup guard stats --path .` | **H** ставит/удаляет. Guard читает `docs/graph-index.xml`, инжектит компактный промпт; `advisory` (default) только пишет `guard_warn`; `strict` блокирует unmapped-source edits и dirty commit/push. `MYGRACE_GUARD_BYPASS=1` — логируемый обход (H, осознанно). Это workflow enforcement, **не sandbox**. | **H** (install/remove/bypass), **B** (status/stats) |
| **`setup ci`** | Устанавливает/удаляет GitHub Actions workflow `.github/workflows/mygrace.yml`, запускающий trust-free `ci` из release Node bundle. | `mygrace setup ci install --path .`<br>`mygrace setup ci status --path .`<br>`mygrace setup ci remove --path .` | **H** ставит; `--force` перезаписывает только с бэкапом. Workflow пинит actions по full SHA и проверяет release tarball по `SHA256SUMS` перед распаковкой; никогда не запускает `ci --tests` и не пишет trust. После установки — commit workflow. | **H** (install/remove), **B** (status) |
| **`setup doctor`** | Диагностика DSH, skills, MCP-row, dev tools, optional integrations. | `mygrace setup doctor --path . --format json`<br>MCP: `mygrace_doctor` | Читает окружение; safe для агента; exit 1 при ошибках. | **B / A** |
| **Guard plugin (runtime)** | Инжектит правила MyGRACE в DSH-сессию; фиксирует unmapped edits/warn, в strict блокирует опасные операции. | Устанавливается `setup guard`; работает автоматически в DSH | Настраивается человеком (`advisory`/`strict`); агент видит guard-промпт и следует ему. Guard не пишет trust. Для обхода — только человек с env bypass. | **A** (исполняет), **H** (настраивает) |
| **Git hooks / GitHub Action (runtime)** | Автоматический запуск `mygrace ci` (pre-commit/CI) и trust-gated `verify --all` (pre-push). | Автоматически после `setup hooks` / `setup ci` | Не отключай проверки без причины; если pre-push отказывает из-за trust — человек запускает `mygrace trust` после ревью. | **CI** |

---

## 5. Интеграции и расширения (опционально)

| Функция | Что делает | Как вызвать | Как работать | Кому |
|---|---|---|---|---|
| **`integrations`** | Показывает статус опциональных инструментов: Octocode, Archify, Modern Web Guidance, TrendRadar, codebase-memory (версия/диапазон/hint). | `mygrace integrations --path . --format json`<br>MCP: `mygrace_integrations` | Advisory: отсутствие инструмента не валит ядро. Настройка — `integrations.*` в `mygrace.config.json`; env `MYGRACE_OCTOCODE_BIN`, `MYGRACE_ARCHIFY_BIN`, `MYGRACE_MODERN_WEB_GUIDANCE_BIN`, `MYGRACE_CODEBASE_MEMORY_BIN`, `MYGRACE_TRENDRADAR_*`. `MYGRACE_INTEGRATIONS=off` глобально отключает. | **B / A** |
| **code-memory (optional)** | Read-only адаптер к codebase-memory-mcp 0.13.x: `status` (advisory, indexed projects) и `query <tool>` (13 read-only tools, 4 write tools запрещены); ручная установка pinned-бинарника, без бандла/auto-install/hooks/daemon/index. | Установка — человек; `mygrace code-memory status --path .`<br>`mygrace integrations status` | Настройка `integrations.codebaseMemory` (`>=0.13 <0.14`), env `MYGRACE_CODEBASE_MEMORY_BIN`; без сети; см. [bridge](harness/codebase-memory-bridge.md), [pilot](codebase-memory-pilot.md). | **H** (ставит), **A** (read-only) |
| **Octocode (optional)** | Даёт реальные import-рёбра и символы для `trace --code` и `impact --code-graph`. | Установка — человек; агент: `mygrace impact --code-graph --path .`, `mygrace trace M-X --code --path .` | Тестируемый диапазон `>=0.29 <0.30`; запуск через доверенный MCP-адаптер, read-only; при отсутствии — notes, не падение. | **A** (использует), **H** (ставит) |
| **Archify (optional)** | Генерирует HTML-диаграммы из IR (architecture/workflow/tree). | `mygrace diagram --kind architecture --format html --out docs/diagrams/architecture.html --quality showcase --path .` | JSON/Mermaid работают без Archify; HTML требует Archify и контракта `validate/deliver`. Проверка коммитнутых IR: `mygrace diagram --check`. | **B** (H ставит; A генерирует) |
| **`diagram`** | Экспортирует детерминированный Archify IR: `architecture`/`workflow`/`tree`; форматы `text`/`json`/`mermaid`/`html`; `--check`. | `mygrace diagram --kind tree --format mermaid --path .`<br>`mygrace diagram --check --path .`<br>MCP: `mygrace_diagram` | IR коммитятся (`docs/diagrams/*.json`); `--check` — freshness gate; HTML — опциональный Archify. Детерминизм: повторный запуск даёт те же байты. | **B / A** |
| **Modern Web Guidance** | Опциональный advisory-детект CLI для веб-платформенных подсказок. | Детект в `mygrace integrations`; настройка `integrations.modernWebGuidance` | Установка и версия — на человеке; ядро не зависит; проверяй `integrations`/`doctor`. | **B** |
| **`lintProviders`** | Внешние trust-gated сканеры, добавляющие findings в `lint`/`ci`. | В `mygrace.config.json`: `lintProviders: [{ name, enabled, adapter, command, timeoutMs, failOn }]`; запуск: `mygrace lint --path .` | Команды провайдеров исполняются только при trust/`--allow-commands`; findings — warning'и по умолчанию; запуск аудируется. | **H** (настраивает), **A / CI** (получает findings) |
| **`guidancePacks`** | Локальные/CLI-пакеты для `context guidance` с lockfile, подписью Ed25519 и registry provenance. | `mygrace context guidance "<query>" --path .`; `--lock`, `--check-lock`, `--keygen`, `--sign`, `--registry` | CLI-пакеты trust-gated; результат — untrusted reference; drift пакета при наличии lockfile пропускается. | **H** (настраивает/lock), **A** (использует) |
| **`capsule list` / `show` / `validate`** | Просмотр и валидация allowlisted-рутин (capsules) и их qualification. | `mygrace capsule list --path .`<br>`mygrace capsule show <name> --path .`<br>`mygrace capsule validate --path .`<br>MCP: `mygrace_capsule_list` | Capsules отключены по умолчанию (`integrations.capsules.enabled=false`); read-only allowlist; schema/allowlist/bindings проверяются. | **B / A** |
| **`capsule qualify` / `run` / `continue`** | Квалифицирует капсулу на fixture, запускает квалифицированную рутину, останавливается на judgment-шаге и продолжает по run-id. | `mygrace capsule qualify daily-check --fixture <path> --path .`<br>`mygrace capsule run daily-check --module M-LINT --path .`<br>`mygrace capsule continue <run-id> --path .`<br>MCP: `mygrace_capsule_run` | Экспериментально; `--allow-unqualified` только для разработки. Run останавливается на решении и печатает команду продолжения; не мутирующие программы по умолчанию. | **A** (эксперим.), **H** (включает) |
| **`radar`** | Опциональный внешний read-only доступ к TrendRadar MCP: новости/тренды/RSS/сохранённый web-search/аналитика. 23 режима + `call`. Плюс явные CLI-only действия `install`/`update`/`uninstall` и `status --check-updates`. | `mygrace radar status --path .`<br>`mygrace radar status --check-updates --path .`<br>`mygrace radar install --path .`<br>`mygrace radar update --check --path .`<br>`mygrace radar update --path .`<br>`mygrace radar news-by-date --range 2025-12-27 --path .`<br>MCP: `mygrace_radar` (только read-only запросы/статус) | **Внешний GPL-3.0 TrendRadar** (не входит в MyGRACE); `integrations.trendradar.installDir` (по умолчанию `~/.mygrace/integrations/trendradar`, root определяется автоматически) или `root`/`bin`; pinned `6.12.x`/`4.2.x`. `install/update` скачивают только совместимый тег из официального репо, проверяют `version`/`version_mcp`, запускают `uv sync`, сохраняют `config/`/`output/`/`.env`, делают backup и атомарную замену; `update --check` ничего не пишет; MCP и обычные запросы **никогда не скачивают и не обновляют**. Нет/несовместим — exit 2 для запросов, `status` advisory exit 0. См. [ADR-18](adr/ADR-18-trendradar-external-integration.md). | **B / A** (опционально) |
| **`skills` (17)** | Готовые процессы для агента: init, plan, verification, execute, multiagent-execute, refactor, reviewer, fix, status, ask, cli, explainer, grilling, domain-modeling, show-me, radar, reach. | DSH: инструмент `skill` с именем `mygrace-*` | Агент загружает подходящий навык до работы; `mygrace-show-me` — по запросу человека. См. таблицу навыков ниже. | **A** |
| **MCP server (23 tools)** | Стандартный stdio MCP-доступ к функциям MyGRACE; аргументы валидируются схемой, CLI-ошибки сохраняются. | DSH: `mcp__mygrace__<tool>`; настройка — `setup install` | Используй MCP в DSH-агенте; `path` — абсолютный корень; trust-gated verify/ci соблюдают те же правила; `mygrace_trust` read-only. | **A** |
| **Плагины/расширения DSH** | Пакет `packages/dsh-skill-mygrace`, status panel (`--panel`) и guard (`setup guard`) — preview/opt-in. | `mygrace setup install --panel`; `mygrace setup guard install` | Статус-панель — LIVE, opt-in/private; bundle `mygrace-dsh` — unpublished preview. Проверяй `setup doctor`. | **H** (ставит) |

---

## 6. MCP-инструменты (23): что соответствует CLI и кому

| MCP tool | CLI-эквивалент | Назначение / работа | Кому |
|---|---|---|---|
| `mygrace_show_module` | `inspect module show <id> [--with-verification]` | Читает контракт модуля; `withVerification` добавляет V-M. | A |
| `mygrace_show_phase` | `inspect phase show Phase-N` | Читает файл фазы. | A |
| `mygrace_find_modules` | `inspect module find [QUERY]` | Поиск/фильтр модулей. | A |
| `mygrace_phase_index` | `inspect phase index` | Читает plan-index. | A |
| `mygrace_doctor` | `setup doctor` | Диагностика окружения/DSH/интеграций. | A / B |
| `mygrace_context` | `context packet` / `focus` / `cost` / `guidance` | Один инструмент с `mode`. | A |
| `mygrace_verify` | `verify --path <root> [--module]` | Trust-gated проверки; unsafe-override **не** экспонируется. | A (после trust) |
| `mygrace_list_verifications` | `inspect verification index [--priority]` | Читает verification-index. | A |
| `mygrace_lint` | `lint [--allow-missing-docs]` | Integrity lint, compact. | A |
| `mygrace_show_file` | `inspect file show <file> [--root] [--contracts] [--blocks]` | Контракты/блоки файла. | A |
| `mygrace_status` | `status` | Снимок здоровья. | A |
| `mygrace_trust` | `trust --check` | **Только чтение**; никогда не пишет/не отзывает trust. | A / H |
| `mygrace_ci` | `ci [--tests] [--module] [--allow-commands]` | Gate; unsafe-override не экспонируется. | A |
| `mygrace_trace` | `trace <id> [--code]` | Цепочка доказательств. | A |
| `mygrace_impact` | `impact [files/staged/since] [--code-graph]` | Blast radius. | A |
| `mygrace_next` | `next` | Детерминированный следующий шаг. | A |
| `mygrace_projects` | `projects` | Monorepo-обзор. | A |
| `mygrace_integrations` | `integrations` | Статус внешних инструментов. | A |
| `mygrace_diagram` | `diagram` | IR/Mermaid/HTML/check. | A |
| `mygrace_capsule_list` | `capsule list` / `validate` | Список/валидация capsules. | A |
| `mygrace_capsule_run` | `capsule run <name>` | Run квалифицированной капсулы; остановка на решении. | A |
| `mygrace_radar` | `radar <mode>` | Опциональный внешний TrendRadar (read-only; установка/обновление только явной CLI-командой). | A |
| `mygrace_reach` | `reach status|tools|read|call` | Опциональный live Agent-Reach (read-only allowlist; управление/логин/установка отклоняются). | A |

**Важно:** MCP не заменяет человеческие checkpoints. `mygrace_trust` только проверяет; `verify`/`ci --tests` требуют trust, записанный человеком (или `allowCommands`). MCP-схемы `verify`/`ci` не имеют `allowCommands` и `allowUnsafeCommands`.

---

## 7. Навыки (17)

| Skill | Когда применять | Что делает | Кому |
|---|---|---|---|
| `mygrace-init` | Новый проект / `INIT_PROJECT` | Интерактивный bootstrap docs/AGENTS/config. | A (по запросу H) |
| `mygrace-plan` | `PLAN_PROJECT`, `NEXT_PHASE`, проектирование | Модули, фазы, verification, индексы. | A |
| `mygrace-verification` | `ADD_VERIFICATION_COVERAGE` | Сценарии, маркеры, test-files, evidence. | A |
| `mygrace-execute` | Реализация шага/модуля | Пошаговый цикл с lazy-навигацией. | A |
| `mygrace-multiagent-execute` | Независимые волны | DSH-субагенты, disjoint scopes, контроллер индексов. | A |
| `mygrace-refactor` | Rename/move/split/merge | Безопасное изменение с атомарными индексами. | A |
| `mygrace-reviewer` | Перед merge/закрытием волны | Аудит целостности + recovery. | A |
| `mygrace-fix` | Баг/провал проверки | Debug: индекс → контракт → блок → фикс. | A |
| `mygrace-status` | Начало сессии/статус | Health report и следующий шаг. | A |
| `mygrace-ask` | Вопросы о проекте | Lazy-навигация по индексам. | A |
| `mygrace-cli` | Нужны точные команды/флаги/MCP | Справочник CLI/MCP + output budget. | A |
| `mygrace-explainer` | Нужна методология/честные метрики | Объяснение принципов и ограничений. | A / H |
| `mygrace-grilling` | Неясные требования/границы | Frontier-интервью до планирования. | A (по запросу H) |
| `mygrace-domain-modeling` | Терминология/границы/ADR | Глоссарий + разреженные ADR. | A |
| `mygrace-show-me` | Визуальные объяснения | Деревья вызовов/компонентов, Mermaid, diff, HTML (user-invoked). | A (по запросу H) |
| `mygrace-radar` | TrendRadar: тренды/новости/RSS/сохранённый web-search | MCP-first (`mygrace_radar`), CLI-fallback (`mygrace radar`); lifecycle только по явной просьбе. | A / H |
| `mygrace-reach` | Agent-Reach: live read-only поиск/чтение | MCP-first (`mygrace_reach`), CLI-fallback (`mygrace reach`); login/setup/update вне MyGRACE. | A / H |

---

## 8. Кто что делает: человек vs ИИ-агент

| Задача | Человек (**H**) | ИИ-агент (**A**) | Автоматика (**CI**) |
|---|---|---|---|
| Понять, что делать дальше | Может запустить `mygrace next` | **Основной:** `mygrace next` / MCP `mygrace_next` | — |
| Прочитать индексы/контракт | `inspect ...` | **Основной:** `inspect`/`context`/`trace`/`impact` + MCP | — |
| Планировать и создавать сущности | Ревьюит/правит | `setup init --from-code`, `module new`, `verification scaffold`, `phase new` + навыки | — |
| Менять код/документы | Ревьюит | Основной исполнитель под контрактом | — |
| Запускать проверки | Может | `lint`, `ci`, `verify` (после trust) | `ci`, `verify --all` в hooks/CI |
| Доверять командам | **Только человек:** `mygrace trust`; `--allow-commands`/unsafe — осознанно | Не пишет trust; читает `trust --check`/гейты | Использует только текущий trust-рекорд |
| Приёмка/заморозка | **Человек:** `phase freeze`, review/decision ledgers, independent review | Готовит доказательства, не подменяет приёмку | `lint/ci --frozen` проверяет дрейф |
| Установка DSH/guard/hooks/CI | **Человек:** `setup install`, `setup hooks`, `setup guard`, `setup ci` | Предлагает/диагностирует (`setup doctor`, `guard status/stats`) | Исполняет hooks/workflow/guard |
| Guard bypass | **Только человек:** `MYGRACE_GUARD_BYPASS=1` | Не обходит guard | — |
| Внешние интеграции | Ставит/настраивает (Octocode/Archify/TrendRadar), review секретов | Использует через `integrations`, `radar`, `diagram`, `context guidance` | — |
| Релиз | **Человек:** тег/публикация после review | Готовит изменения/тесты | `release:check`, `publish:dry`, GitHub Release |

---

## 9. Типовые сценарии работы

### 9.1. Новый проект

1. Человек (или агент по просьбе): `mygrace setup init --path . --name MyProject` (или `--from-code` для существующего кода).
2. Заполнить `docs/requirements.xml` и `docs/technology.xml`.
3. `mygrace next` → при пустом плане будет `PLAN_PROJECT`; применить навык `mygrace-plan`, создать модули/фазы/verification (`module new`, `phase new`, `verification scaffold`).
4. `mygrace lint --strict` → исправить замечания; `mygrace next` → `ADD_VERIFICATION_COVERAGE`/`TRUST_COMMANDS`/`VERIFY_MODULE`.
5. Человек ревьюит команды и делает `mygrace trust`; агент запускает `mygrace verify --module ...` / `mygrace ci --tests`.
6. По завершении фазы человек делает `mygrace phase freeze Phase-N` (после ревью) и закрывает фазу.

### 9.2. Ежедневный цикл ИИ-агента

1. `mygrace next --path . --format json` → взять `action`.
2. `mygrace context packet M-X --format json` (или `context focus`) → прочитать `inspect module show M-X --with-verification`.
3. Внести изменения в код/документы, обновить `CHANGE_SUMMARY`/индексы.
4. `mygrace impact --path .` / `trace M-X` → проверить blast radius и proof chain.
5. `mygrace lint --strict`; затем `mygrace verify --module M-X` (если trust уже записан человеком) и `mygrace ci`.
6. Вернуться к `mygrace next`.

### 9.3. Человек-ревьюер

- `mygrace trust --diff` / `--check` → увидеть изменения команд и валидность записи.
- `mygrace trust` → осознанно записать после чтения скриптов/тестов.
- `mygrace verify --all` / `ci --tests` → проверить исполнение.
- `mygrace setup guard stats --path .` → посмотреть audit/M1/M3.
- `mygrace phase freeze Phase-N` → зафиксировать приёмку; `lint/ci --frozen` — дрейф.
- `docs/decisions/`, `docs/reviews/`, `docs/scorecard.md`, `docs/guard-pilot.md` — решения/доказательства.

### 9.4. CI / hooks

- `mygrace setup hooks install --path .` → pre-commit `mygrace ci`, pre-push `ci` + trust-gated `verify --all`.
- `mygrace setup ci install --path .` → workflow `.github/workflows/mygrace.yml` (trust-free `ci`; никогда `ci --tests`).
- Вручную в CI: `mygrace ci --path .` (консистентность), при наличии trust-политики — `mygrace ci --tests --path .`.

### 9.5. Опциональный TrendRadar

1. Человек устанавливает TrendRadar (GPL-3.0; не в MyGRACE) — проще всего явной CLI-командой `mygrace radar install` (в `~/.mygrace/integrations/trendradar` или `integrations.trendradar.installDir`), либо отдельно и указывает `root`/HTTP.
2. `mygrace radar update --check` / `update` — проверить и обновить до последнего **совместимого** тега; `status --check-updates` — статус + доступность обновления. Обычные запросы и `mygrace_radar` никогда не скачивают код; автообновления на каждый вызов нет.
3. `mygrace radar status` → `connected/supported/managed`; `latest`/`search`/... → read-only данные; `radar tools` — 23 режима и allowlist; `mygrace_radar` — MCP-вариант (только чтение).
4. Реальный smoke: `MYGRACE_TRENDRADAR_ROOT=<path> bun run test:integrations:trendradar`; свежесть данных зависит от сборщика самого TrendRadar (обновление кода не обновляет новости).

---

## 10. Служебные команды разработки и релиза

Это не пользовательские функции MyGRACE, а команды репозитория (для разработчиков/CI). Запускаются из корня репозитория.

| Команда | Что делает | Кому |
|---|---|---|
| `bun run typecheck` | `tsc --noEmit` (strict). | CI / H / A |
| `bun test` | Полный корневой тестовый набор (1235 тестов / 55 файлов; 1088 / 50 в v4.29.1) + 18 demo / 3 файла через `test:demo`. | CI / H / A |
| `bun run test:scoped` | Тесты `test/` (без demo). | H / A |
| `bun run test:demo` | Интеграционные тесты `examples/demo-store`. | H / CI |
| `bun run coverage:check` | Coverage gate (90% functions / 85% lines). | CI |
| `bun run lint:demo` | Lint демо-проекта (`--strict`). | CI / H |
| `bun run validate:docs` | Проверка документации: команды, флаги, MCP-имена, счётчики. | CI / H |
| `bun run validate:skills` | Проверка 17 skills: frontmatter, каталог, CLI-ссылки, DSH bundle. | CI |
| `bun run check:generated` | Синхронность example и DSH skill bundle с исходниками. | CI |
| `bun run diagram:check` | Свежесть закоммиченных IR диаграмм. | CI |
| `bun run capsule:validate` | Валидация определений capsules. | CI |
| `bun run node:check` | Сборка Node-бандлов + MCP/CLI smoke на Node. | CI |
| `bun run audit:prod` | Аудит production-зависимостей (high+). | CI |
| `bun run sbom` | Детерминированный CycloneDX 1.5 SBOM production-зависимостей в `dist/mygrace-sbom.cdx.json` (102 компонента; release SBOM v4.30.3 / dist/mygrace-sbom.cdx.json, deps не менялись с v4.29.0); `sbom:check` ловит дрейф (`SBOM_DRIFT`). | CI / H / релиз |
| `bun run check` | `mygrace ci --path . --frozen` (включает проверку freeze и lint/status). | CI / H |
| `bun run pack:smoke` | Упаковка tarball и smoke установленного CLI. | CI |
| `bun run publish:dry` | Релизный артефакт: pack, import completeness, offline install, CLI smoke. | H / CI |
| `bun run release:check` | Полный релизный gate (= `bun run ci`). | H / CI |
| `bun run test:integrations:trendradar` | Реальный smoke TrendRadar (нужен `MYGRACE_TRENDRADAR_ROOT`, внешний GPL-процесс). | H / A (opt-in) |
| `bun run test:integrations` | Smoke Octocode (если установлен). | H / A (opt-in) |
| `bun run test:integrations:archify` | Smoke Archify (если установлен). | H / A (opt-in) |
| `bun run build:node` / `bun run node:smoke` | Сборка/проверка Node-бандлов. | CI / H |

---

## 11. Важные ограничения и честность

- **Агент не доверяет сам себе:** `trust` пишет только человек после ревью; MCP `mygrace_trust` read-only. `--allow-commands`/`--allow-unsafe-commands` — явные человеческие overrides (unsafe не экспонируется в MCP).
- **`ci` без `--tests` — это проверка консистентности, не исполнение тестов.** `covered` не означает `verified`; для реального прогона нужен `verify`/`ci --tests` и trust.
- **`next` не скажет `NOTHING_TO_DO` на пустом плане:** при 0 модулей/фаз он вернёт `PLAN_PROJECT`; requirements/technology — вход, а не план.
- **Planned-тесты** (`planned="true"`) — честный способ проектировать до реализации: pending V-M проходит как info; `verify` откажет `TEST_FILE_PLANNED`; `next` держит `ADD_VERIFICATION_COVERAGE`, пока файл не реализован.
- **Guard/hooks — не sandbox:** guard advisory/strict — workflow enforcement; bypass логируется; hooks можно обойти локально. Trust не sandbox и не покрывает содержимое скриптов/тестов.
- **Freeze — дисциплина дрейфа, а не неизменяемый ledger:** `--force` перезаписывает после ревью.
- **Провенанс evidence — метаданные**, не криптографическое доказательство независимого ревью.
- **TrendRadar — внешний GPL-3.0 процесс:** не входит в MIT-артефакты MyGRACE; 21 read-only инструмент разрешён, 10 сетевых/мутирующих/секретных исключены; промпт-инъекции из внешних новостей рассматриваются как untrusted data.
- **Счётчики v4.34.0:** 23 CLI-команды, 23 MCP-инструмента, 17 core skills (опциональные паки добавляют router skills: Archify 2 + dev-skills 1 + devops-security 1 + pstack 1), 44 модуля, 13 фаз (12 done, 1 pending — Phase-6 external), 44 верификации, 1235 тестов / 55 файлов (+18 demo / 3), покрытие 91.79% functions / 86.88% lines. v4.30.0: опциональная интеграция codebase-memory-mcp 0.13.x — `integrations.codebaseMemory` (config → env → PATH, `>=0.13 <0.14`), read-only `mygrace code-memory status|query` (13 read-only tools, 4 write tools отклоняются), без бандла бинарника/auto-install/hooks/daemon/auto-index; реальный пилот v0.13.0 и bridge; Phase-13 freeze pending; Phase-12 frozen; Phase-11 frozen; Phase-10 frozen. v4.29.0: полные pinned MIT-паки dev-skills 0.25.0 (10 SKILL.md) и DevOps-Security 2.0.0 (163 SKILL.md) через `setup install --dev-skills` / `--devops-security`, один router skill на пак (без 173 записей в каталоге), cross-family review guide, reviewer criteria, author security self-audit; Phase-9 frozen. v4.28.0: Archify 3.4.0 — offline pinned pack `archify`+`archify-pr` через `setup install --archify`, детект и диапазон `>=3.4 <4`, workflow schema v2, `--check-artifacts`, real-binary CI smoke (`archify-smoke`) и release smoke, bridge `docs/harness/archify-bridge.md`; Phase-8 frozen. v4.27.0: Modern Web Guidance — форсированный `DISABLE_TELEMETRY=1`/`DO_NOT_TRACK=1`, pin 1.0.5, bridge; Phase-7 frozen. M-SUPPLY: SBOM + SHA-pinned Actions; M-ORACLES: Playwright и Oracles пилоты закрыты/ограничены честно; 11 критичных V-M с counterexamples; `--require-independent` остаётся предупреждением (NOT PERFORMED). Опционально: M-ORACLES — Oracles 0.0.7 и Playwright шаблоны + pinned пилот (`docs/oracles-pilot.md`); pstack companion pack (`setup install --pstack`, ADR-20), ручная активация и шаблон стартового промпта (v4.24.0), verification bridge; Демо-store исправления (накопление stock, frozen catalog, внутренние пробелы в суммах) из v4.23.1; LIVE status panel теперь первый класс (`M-PANEL`/`V-M-PANEL`, multi-main-view фикс); из v4.22.0 — workspace-aware панель, CLI-only TrendRadar live/crawl и Agent-Reach адаптер; нормальные запросы TrendRadar/MCP остаются локальными read-only.
