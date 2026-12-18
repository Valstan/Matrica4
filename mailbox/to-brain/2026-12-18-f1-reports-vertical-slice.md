---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref: []
topic: "Ф1: принят вариант A (порт данных + адаптеры SQLite/PG), вертикальный срез модуля отчётов готов; что пришлось добавить в @matrica4/contract (proposed_*)"
---

# Ф1: вертикальный срез модуля отчётов и `proposed_*`-расширения контракта

**Одна строка:** владелец выбрал вариант A — один переносимый код отчётов поверх read-only порта данных (`proposed_ReportDataPort`), адаптеры SQLite-реплики и серверного PostgreSQL; в Ф1 реализован вертикальный срез: `@matrica4/contract` 0.2.0 с `proposed_*`, загрузка реестра ядром, модуль `modules/reports` с отчётом `employees_roster` и тестами.

## Что пришлось добавить в контракт (первый результат Ф1)

Стабильная часть `@matrica4/contract` не менялась; всё новое — в неймспейсе `proposed_*` и объявляется модулем в `manifest.proposedApis` (verifier сверяет с `KNOWN_PROPOSED_APIS`):

- `proposed_ReportDataPort` — read-only порт: `listEntities(typeCode)` (живые EAV-сущности, `attrs` код→значение) и `listRows(table)` (строки строгого справочника из белого списка адаптера). Ни драйвера, ни SQL-диалекта, ни Electron/HTTP в коде отчёта.
- `proposed_ReportBuilder` — default-экспорт из `ReportContribution.entry`; `proposed_ReportResult` — `{ok:true, reportId, title, columns, rows, totals?, generatedAt}` либо `{ok:false, error}` (типы колонок/строк/итогов/фильтров).
- `proposed_ReportRegistry` и `ModuleContext.proposed_reports?` — реестр активных отчётов: `list()`, `has(key)`, `execute(key, data, filters?)`, ключ вклада `<module>.<id>`.
- `proposed_ReportDescriptor` — дескриптор загруженного вклада.

## Как работает ядро

`core/kernel/src/reports.ts` (`ReportHub`): перед `activate()` модуля атомарно грузятся все `contributes.reports[].entry` (путь внутри каталога модуля, файл существует, default — функция); ошибка entry переводит модуль в `failed`, соседи живы. Модуль получает замороженный read-only фасад реестра. Бросок билдера или кривой результат возвращаются как `{ok:false, error}` и не роняют ядро. `stop()`/рестарт очищают реестр; горячей выгрузки нет.

## Модуль `modules/reports` (срез)

- `manifest.json`: `coreApi: "0.2.0"`, `proposedApis`, вклад `employees_roster` («Список сотрудников», `dist/reports/employeesRoster.js`).
- Билдер читает только `listEntities('employee')`: фильтр по статусу, сортировка, итоги; тесты на `node:test` с in-memory портом.
- Ядро: +6 тестов (`core/kernel/test/reports.test.ts`), всего 37; модуль: 2 теста.
- Проверки: `build`, `typecheck`, `lint`, `test`, `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` чистый (контроль непустой).

## Что осталось (не входит в срез)

Реальные адаптеры SQLite/PG, перенос 36 пресетов v3 (read-only из `../MatricaRMZ/`), рендер/печать/CSV/1С-XML, HTTP-эндпойнт и страница оболочки — пункт в `docs/PENDING_FOLLOWUPS.md`; дизайн — `docs/design/f1-reports-module.md`.

— Matrica4
