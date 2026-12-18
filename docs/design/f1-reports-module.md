# Ф1 — модуль отчётов: порт данных и `proposed_*`-контракт

**Статус:** решение владельца 2026-12-18 (вариант A), вертикальный срез реализован.
**Основание:** Ф1 kickoff `matrica-v4-kickoff-2026-08.md` (раздел Ф1), концепт v4 (боль №4), `AGENTS.md`.

## Решение

Один переносимый код отчётов живёт в `modules/reports/` и читает данные только через read-only порт `proposed_ReportDataPort`. Порт реализуют адаптеры вне модуля:

- локальная SQLite-реплика (настольный клиент / офлайн);
- серверный PostgreSQL (веб, планшет, ИИ).

Это закрывает боль №4 («отчёты заперты в Electron main»): билдер отчёта не знает ни драйвера, ни SQL-диалекта, ни Electron, ни HTTP-справочников, поэтому один и тот же код исполняется на всех поверхностях. В Ф1 реализован вертикальный срез: контрактный порт + загрузка реестра ядром + один рабочий отчёт + тесты. Реальные адаптеры, перенос всех 36 пресетов и рендер/печать — следующими шагами ([`../pending/f1-reports-remaining.md`](../pending/f1-reports-remaining.md)).

## Аддитивные расширения `@matrica4/contract` (`0.2.0`)

Экспериментальный неймспейс `proposed_*` (может меняться/исчезать; модуль объявляет использование в `manifest.proposedApis`, verifier сверяет с `KNOWN_PROPOSED_APIS`):

- `proposed_ReportDataPort` — два read-only метода: `listEntities(typeCode)` (живые EAV-сущности, `attrs` — код атрибута → значение) и `listRows(table)` (строки строгого справочника/таблицы из белого списка адаптера). Значения ячеек — только сериализуемые примитивы (`proposed_ReportCellValue`).
- `proposed_ReportBuilder` — сигнатура default-экспорта из `ReportContribution.entry`: `(data, filters) => result | Promise<result>`.
- `proposed_ReportResult` — `{ ok: true, reportId, title, subtitle?, columns, rows, totals?, generatedAt }` или `{ ok: false, error }`; типы `proposed_ReportColumn`, `proposed_ReportRow`, `proposed_ReportTotals`, `proposed_ReportFilters`.
- `proposed_ReportDescriptor` — `{ key, module, reportId, title }`, где `key = <module>.<id>` (глобальный ключ вклада).
- `proposed_ReportRegistry` — `list()`, `has(key)`, `execute(key, data, filters?)`.
- `ModuleContext.proposed_reports?: proposed_ReportRegistry` — опциональное поле (аддитивно, стабильная часть не ломается).

Стабильное ядро контракта (`validateManifest`, `compareCoreVersions`, `ModuleContext` без новых обязательных полей) не менялось. Контракт по-прежнему не импортирует ничего.

## Загрузка и исполнение в ядре

`core/kernel/src/reports.ts` (`ReportHub`):

1. Перед `activate()` модуля ядро атомарно загружает все `contributes.reports[].entry` (проверка пути внутри каталога модуля, существования файла, default-функции билдера). Ошибка любого entry = `failed` активации модуля, полузарегистрированных вкладов нет; остальные модули живы.
2. Контекст получает замороженный read-only фасад `proposed_reports`; реестр общий для активных модулей, ключи — `<module>.<id>`.
3. `execute(key, data, filters)` ищет билдер, вызывает его и нормализует результат; бросок билдера или кривой результат возвращаются как `{ ok: false, error }`, ядро не падает.
4. `removeModule` откатывает вклады упавшей активации; `stop()`/повторный `start()` очищают реестр (горячей выгрузки нет — обновление модуля = рестарт).
5. Safe-mode маркер `activating.json` ставится до загрузки отчётов, как и для основного entry модуля.

## Вертикальный срез `modules/reports`

- `manifest.json`: `coreApi: "0.2.0"`, `proposedApis: [...]`, вклад `reports: [{ id: "employees_roster", title: "Список сотрудников", entry: "dist/reports/employeesRoster.js" }]`.
- `src/index.ts`: точка активации/health/deactivate; логирует число своих вкладов через `ctx.proposed_reports.list()`.
- `src/reports/employeesRoster.ts`: переносимый билдер «Список сотрудников» поверх `listEntities('employee')` (фильтр по статусу, сортировка, итоги). Никаких импортов, кроме типов `@matrica4/contract`.
- `src/test/employeesRoster.test.ts`: тесты на встроенном `node:test` с in-memory портом (сортировка, фильтр, итоги, запрет неожиданных чтений таблиц).
- `core/kernel/test/reports.test.ts`: загрузка вклада, исполнение через контекст, изоляция упавшего entry/билдера, path traversal, очистка реестра при `stop`/рестарте.

## Что сознательно не входит в срез

- Реальные адаптеры `proposed_ReportDataPort` под SQLite-реплику и PostgreSQL (нужны схема/соединение/белый список таблиц — Ф2-мост и следующие шаги Ф1).
- Перенос 36 пресетов v3 (`electron-app/src/main/services/reports/` + `backend-api/src/routes/reports.ts`, read-only в `../MatricaRMZ/`).
- Рендер/печать/CSV/1С-XML/HTML, HTTP-эндпойнт и страница оболочки для вызова `execute`.
- ИИ-оркестратор: отчёты остаются детерминированным исполнением; LLM в транзакционном пути нет. ИИ сможет вызывать реестр как read-only инструмент позже.

## Инварианты

- Модуль импортирует только `@matrica4/contract` и `node:*`; ядро не знает модулей поимённо; verifier и eslint-границы не ослаблены.
- Модулю запрещён собственный DDL; порт только читает.
- Контракт только расширяется; `proposed_*` объявлены в манифесте и сверяются verifier'ом.
- Публичный репо — recon-поверхность (D-038): в новых файлах нет хостнеймов/URL/путей/секретов.

## Проверки среза

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро: 37 тестов, модуль reports: 2), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.
