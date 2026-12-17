# Manual pstack startup prompt (MyGRACE + pstack)

pstack is **off by default**. This prompt is the manual opt-in for one session;
paste it at the start of a new project/session (or tell the agent to read this
file). It replaces automatic `AGENTS.md` bootstrap injection. Copy the block
below and replace `<project path>` and `<goal>`.

```text
Работай в проекте: <project path>.
Цель: <goal>.

В этом проекте используй ОБА инструмента: MyGRACE и pstack.
Считай это моим явным разрешением использовать MyGRACE + pstack в этой сессии.
Ты — lead. Ты обязан сам сформировать команду через DSH Agent Teams и
подрядить воркеров на выполнение, а не выполнять всё в одиночку.

Сначала загрузи skill pstack, прочитай
~/.dsh/pstack-pack/DSH_ADAPTER.md и PSTACK_VERIFICATION_BRIDGE.md, затем
poteto-mode. Дальше действуй по MyGRACE: читай docs/*-index.xml и только
нужные сущности; используй соответствующие mygrace-* skills.

Фаза 1 — понимание и план (код пока не пиши):
1. Сформируй/обнови требования, technology, модули, граф, фазы и V-M
   верификацию в формате MyGRACE. Если данных не хватает — задай вопросы;
   продуктовые решения и приоритеты не выдумывай.
2. Предложи архитектуру и форму данных; используй architect до реализации.
3. Опиши состав команды Agent Teams: роли (реализация, тесты/верификация,
   интеграция/документация, независимый ревьюер), задачи, непересекающиеся
   write scopes, зависимости и критерии приёмки.
4. Верни понимание цели, план, риски, открытые вопросы, а также какие pstack
   playbook/принципы ты реально прочитал. Остановись до моего утверждения.

После моего утверждения — фаза 2, выполнение как lead:
- Используй pstack feature или multi-phase-plan; для независимых срезов —
  swarm, для спорного дизайна/конкурирующих вариантов — arena, для поиска
  слабых мест — interrogate. Если реально доступна только одна модель,
  используй inherit-parent и честно пометь ограничение; Cursor-модели не
  передавай.
- Создавай общие задачи и воркеров через Agent Teams; давай каждому
  самодостаточный бриф и отдельный write scope. Воркеры не редактируют
  docs/graph-index.xml, docs/verification/V-M-*.xml, trust и чужие файлы.
  Индексы, контракты, V-M и интеграцию держит lead.
- Следуй MyGRACE: семантическая разметка сохраняется, verification выводится
  в MyGRACE kit (PLAYBOOK, feature maps, scenarios, V-M), а не в .cursor.
  Команды — через trust-гейт; перед verify я запускаю mygrace trust.
- Никаких .cursor, Cursor Automations, Bugbot, cloud-агентов, /loop,
  cursor-team-kit и Cursor model slugs.
- Без моего явного разрешения: никаких commit/push/release, сети/установок,
  автоматических formal/statechart запусков и изменений вне согласованного
  scope.

В конце верни: кто что сделал, изменённые файлы, какие задачи Agent Teams
созданы/выполнены, результаты проверок с evidence, какие pstack
playbook/принципы реально использованы, открытые вопросы и непроверенные
места.
```

## Notes

- **Activation:** the bridge treats an explicit user request, a session-start
  prompt like this one, or `pstack: enabled` in the project's `AGENTS.md` as
  activation. Installation alone is not activation; previous sessions do not
  carry over.
- **MyGRACE scope:** this prompt assumes the project has MyGRACE indexes and
  verification artifacts. If it does not, first run `mygrace setup init`
  (empty project) or `mygrace setup init --from-code --verify-kit` (existing
  code), review the draft it writes, then use this prompt.
- **Trust:** you own `mygrace trust`; the agent must not record trust itself.
- **No automatic injection:** this repository deliberately does not add the
  prompt to new `AGENTS.md` files or inject it via guard; the owner pastes it
  manually at session start.
- **pstack install:** in this DSH installation the bridge and pack are already
  installed. Elsewhere run `mygrace setup install --pstack` once.
- **Reporting:** the lead reports which pstack skills/principles it actually
  read; unavailable Cursor-only steps are skipped and listed, never claimed.
