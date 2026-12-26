# codebase-memory-mcp: расширенный ad-hoc пилот (v0.13.0)

**Дата:** 2026-12-26. **Статус:** author-run follow-up к [основному пилоту](codebase-memory-pilot.md); независимый динамический review **не проводился**; Qwen4 static cross-family review адаптера записан отдельно (partial; см. [Qwen review](reviews/Phase-10-qwen4-independent-review.md)).
**Артефакт:** тот же pinned `v0.13.0` (linux-amd64 archive 50 931 535 B, SHA-256 `599b1acb…d20b89`); исходный отчёт и границы — в [pilot](codebase-memory-pilot.md), адаптер — в [bridge](harness/codebase-memory-bridge.md).

Цель — частично закрыть ограничения основного пилота: один репозиторий/одна платформа/один день; IaC, cross-repo, Lens/daemon, write-tools, hooks и upstream security/benchmarks.

## Метод и изоляция

- Использован уже проверенный бинарник `/tmp/cbm/codebase-memory-mcp` (v0.13.0); заново не скачивался и не устанавливался.
- Дополнительные прогоны выполнялись с изолированным `HOME=/tmp/cbm-pilot-home` и отдельным кэшем
  `/tmp/cbm-pilot-home/.cache/codebase-memory-mcp`; основной кэш MyGRACE не затрагивался.
- Создан временный IaC-fixture `/tmp/cbm-iac-fixture`: Terraform/HCL, Kubernetes YAML, Helm chart, Dockerfile,
  Ansible playbook и GitHub Actions workflow; в нём нет секретов/реальных адресов.
- Сеть в CBM-запросах не использовалась; install/update/hooks/auto-index/persistence не запускались.
- `daemon start/stop` использовались только в изолированном HOME и остановлены; после проверки CBM-процессов не осталось.
- Репозиторий MyGRACE и его `docs/`, `.mygrace/`, `~/.dsh` не изменялись; `.codebase-memory` в репозиториях не создавался.

## Дополнительные репозитории

| Репозиторий | Файлов | Узлов | Рёбер | Замечания |
|---|---:|---:|---:|---|
| `examples/demo-store` (TS) | 24 | 266 | 334 | индекс успешен, проект виден в `list_projects` |
| `/tmp/cbm-iac-fixture` (IaC) | 11 | 48 | 51 | `parse_partial_count=2`; языки YAML 5 / HCL 1 |
| MyGRACE, повторный индекс на `9f03617` (изолированный HOME) | 458 | 8 315 | 19 708 | НЕ совпадает с baseline `d70fdea` (449 / 8 110 / 19 111): добавились файлы Phase-10; в БД с учётом missed — 8 334 узла / 19 726 рёбер; `files_indexed` включает 3 виртуальных `.codebase-memory/.semantic-input/*` |

### IaC fixture: что реально видно в графе

- Узлы: File 8, Folder 8, Module 8, Variable 7, Class 5, Resource 3, Function 2, Image 2, Branch 1, Chart 1, EnvVar 1, Process 1, Project 1.
- Рёбра: DEFINES 26, CONTAINS_FILE 8, CONTAINS_FOLDER 7, USAGE 4, DEPLOYS 2, CONFIGURES 1, DEPENDS_ON 1, HAS_BRANCH 1, SPAWNS 1.
- `query_graph` находит `Deployment/web` и `Service/web` в `k8s/deployment.yaml`, Helm `Deployment/<.Release.Name>-web`, образы
  `ghcr.io/example/web` и `node`, chart `web`, process `node`; то есть базовая связь IaC-объектов действительно строится.
- `get_architecture` по fixture отработал; `trace_path` в режимах `topology`/`deploy`/`run` содержит ограничения:
  - `topology` по `handler`/`web` вернул связи, но имена ресурсов/helm-шаблонов неоднородны;
  - `deploy`/`run` требуют точного qualified name; вызов по короткому `web` дал частичный/неоднозначный результат, а по
    предполагаемому qualified name `iac-fixture.app.server.mjs.handler` — `function not found`;
  - вывод CBM в этих режимах — полезная подсказка, но не готовый deploy/run-план и не доказательство полноты.

## Cross-repo: пока не работает в этом окружении

- После индексации `mygrace`, `demo-store` и `iac-fixture` вызов
  `index_repository --mode cross-repo-intelligence --target-projects '["demo-store","iac-fixture"]'` завершился ошибкой
  `cross-repo source or target project is missing, invalid, or not indexed`.
- Все три проекта присутствовали в `list_projects`; причина не установлена (возможны требования к состоянию/режиму target-проектов
  или особенность 0.13.0). Повторные попытки с `--name`/без, `--target-projects` равным `demo-store`, `["*"]`, `*`,
  `["demo-store","mygrace"]` дали тот же текст ошибки; `index_status` показывает `cross_repo: {"status":"never_run"}`.
  Cross-repo остаётся **непроверенным**; в MyGRACE-адаптер он не входит.

## CBM Lens / daemon

- `daemon start --port=9751` запустил демон и поднял UI на loopback; `GET http://127.0.0.1:9751/` вернул HTTP 200 и HTML shell
  (708 байт). `daemon stop` завершил процесс; после остановки CBM-процессов не осталось.
- Повторный запуск на порту 9752 с headless Chromium (`/usr/bin/google-chrome`): страница `CBM Lens Beta` (UI v0.0.1) загрузилась;
  в DOM/тексте присутствуют `demo-store`, Overview/Structure/Entry points, но скриншот `/tmp/cbm-lens.png` (115 KB) показывает
  onboarding-модалку, поэтому визуально подтверждена только загрузка UI, а не выбранный экран. `daemon stop` снова прошёл, CBM-процессов не осталось.
- Интерактивный анализ, экспорт, 3D-сцена, ADR/Coverage-вкладки и загрузка локальной модели **не проверялись**; визуальная загрузка UI
  подтверждена, но это не функциональный/независимый тест CBM Lens.
- Демон/UI не включаются MyGRACE-адаптером и не входят в его границы.

## Write-tools CBM (в изолированном кэше)

- `manage_adr --mode update` записал ADR в sidecar; `manage_adr --mode get` вернул его; `delete_project` удалил проект из кэша.
- `ingest_traces --traces '[]'` корректно отклонён как невалидный ввод (непустой массив обязателен); реальная загрузка трасс не проверялась.
- В репозитории `.codebase-memory` не появился; персистентность не включалась.
- Эти же инструменты — `index_repository`, `delete_project`, `manage_adr`, `ingest_traces` — MyGRACE-адаптер отклоняет до запуска
  (см. [V-M-CODE-MEMORY](verification/V-M-CODE-MEMORY.xml)); их доступность в upstream подтверждает важность allowlist.

## Что всё ещё не проверено

- **Octocode comparison:** Octocode не установлен; сравнение скорости/качества/покрытия с ним не проводилось.
- **Другие ОС/архитектуры:** исполнялся только linux-amd64; macOS/Windows/arm64 не запускались.
- **Реальные IaC/прод-репозитории:** проверен только синтетический fixture; cross-service/cross-repo в реальном масштабе — нет.
- **Hooks/installer:** полноценный upstream installer не запускался; hooks не проверялись (сознательно); был только `install -n --dry-run` без изменений.
- **Lens interactive/model download:** UI загрузился (onboarding-модалка на скриншоте); интерактивные сценарии, выбранные экраны, экспорт и загрузка модели не проверялись.
- **Upstream security:** `cosign`/`gh` в окружении отсутствуют; SHA-256 архива сверен с `checksums.txt`, но SLSA/cosign/VirusTotal
  независимо не подтверждены. Бенчмарки upstream (10x/2.1x, Smart CI) не воспроизводились.
- **Независимый review/пентест:** не проводились; этот документ — author-run.

## Вывод

Расширенный проход подтверждает ценность CBM как **опционального источника code/IaC-подсказок** и одновременно показывает
границы: IaC-граф строится, но deploy/run/cross-repo требуют отдельной проверки; Lens/daemon работают как отдельный сервис;
write-tools реально пишут в кэш и потому правильно исключены из MyGRACE-адаптера. Решение Phase-10 остаётся в силе:
read-only CLI-адаптер, ручная установка pinned-бинарника, без бандла/auto-install/hooks/daemon/auto-index.

Свежий same-family review (не независимый) и его findings/исправления — в [fresh self-review](reviews/Phase-10-fresh-self-review.md).

**Следующий шаг для независимости:** [review-пакет для человека/второй семьи](reviews/Phase-10-independent-review-packet.md). После
реального ревью можно записать verifier/verdict в V-M и перефризить Phase-10 (потребуется `mygrace trust`).
