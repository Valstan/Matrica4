# Ф1 — модуль отчётов: порт данных, адаптеры и `proposed_*`-контракт

**Статус:** решение владельца 2026-12-18 (вариант A); вертикальный срез, адаптеры SQLite/PG и 11 пресетов реализованы.
**Основание:** Ф1 kickoff `matrica-v4-kickoff-2026-08.md` (раздел Ф1), концепт v4 (боль №4), `AGENTS.md`.

## Решение

Один переносимый код отчётов живёт в `modules/reports/` и читает данные только через read-only порт `proposed_ReportDataPort`. Порт реализуют адаптеры вне модуля (`core/data/`):

- локальная SQLite-реплика (настольный клиент / офлайн) — `createSqliteReportDataPort` на встроенном `node:sqlite`;
- серверный PostgreSQL (веб, планшет, ИИ) — `createPostgresReportDataPort` поверх инжектируемого исполнителя `(sql, params) => rows`; драйвер (`pg`) в пакет не тянется.

Это закрывает боль №4 («отчёты заперты в Electron main»): билдер отчёта не знает ни драйвера, ни SQL-диалекта, ни Electron, ни HTTP-справочников, поэтому один и тот же код исполняется на всех поверхностях. Один SQL-контур (EAV-проекция `listEntities`, белый список справочников `listRows`, JSON-значения атрибутов как в v3) общий для обоих адаптеров; различие только в placeholder (`?` / `$1`) и исполнителе. Перенос остальных пресетов, рендер/печать и подключение реальных соединений — следующими шагами ([`../pending/f1-reports-remaining.md`](../pending/f1-reports-remaining.md)).

## Аддитивные расширения `@matrica4/contract` (`0.2.0`)

Экспериментальный неймспейс `proposed_*` (может меняться/исчезать; модуль объявляет использование в `manifest.proposedApis`, verifier сверяет с `KNOWN_PROPOSED_APIS`):

- `proposed_ReportDataPort` — два read-only метода: `listEntities(typeCode)` (живые EAV-сущности, `attrs` — код атрибута → значение) и `listRows(table)` (строки строгого справочника/таблицы из белого списка адаптера). Значения ячеек — только сериализуемые примитивы (`proposed_ReportCellValue`).
- `proposed_ReportBuilder` — сигнатура default-экспорта из `ReportContribution.entry`: `(data, filters) => result | Promise<result>`.
- `proposed_ReportResult` — `{ ok: true, reportId, title, subtitle?, columns, rows, totals?, generatedAt }` или `{ ok: false, error }`; типы `proposed_ReportColumn`, `proposed_ReportRow`, `proposed_ReportTotals`, `proposed_ReportFilters`.
- `proposed_ReportDescriptor` — `{ key, module, reportId, title }`, где `key = <module>.<id>` (глобальный ключ вклада).
- `proposed_ReportRegistry` — `list()`, `has(key)`, `execute(key, data, filters?)`.
- `ModuleContext.proposed_reports?: proposed_ReportRegistry` — опциональное поле (аддитивно, стабильная часть не ломается).

Стабильное ядро контракта (`validateManifest`, `compareCoreVersions`, `ModuleContext` без новых обязательных полей) не менялось. Контракт по-прежнему не импортирует ничего.

## Адаптеры `core/data` (`@matrica4/data`)

- `src/common.ts` — общая часть: валидация опций (`allowedTables` по `^[a-z][a-z0-9_]*$`, `allowedEntityTypes`, `rowLimit` ≤ 200 000 по умолчанию), SQL-шаблоны, `parseAttributeValue` (как `safeJsonParse` v3: ошибка парса → сырая строка), `toCellValue` (сериализуемые примитивы: bigint → number/строка, Date → ISO, blob → base64, объект → JSON), `mapEntityRows` / `mapTableRows` с заморозкой результата и сортировкой сущностей по id.
- `src/sqlitePort.ts` — `node:sqlite` (`DatabaseSync`), read-only запросы по таблицам v3: `entities`, `entity_types`, `attribute_defs`, `attribute_values`; удалённые (`deleted_at IS NOT NULL`) отсекаются джойнами/условиями.
- `src/postgresPort.ts` — тот же SQL с `$1` через переданный `query`; принимает `{ rows }` (совместимо с `pg.Pool`) или простой массив строк.
- Белый список — граница доверия адаптера: таблица вне `allowedTables` отвергается (SQL не строится по произвольному имени), тип вне `allowedEntityTypes` — тоже. Порт только читает, DDL нет.
- `test/port.test.ts` (SQLite на `node:sqlite` + PG-мок: одна проекция, белые списки, валидация опций, сериализация) и `test/reportsIntegration.test.ts` (все 11 отчётов модуля поверх обоих адаптеров дают одинаковый результат).

## Загрузка и исполнение в ядре

`core/kernel/src/reports.ts` (`ReportHub`):

1. Перед `activate()` модуля ядро атомарно загружает все `contributes.reports[].entry` (проверка пути внутри каталога модуля, существования файла, default-функции билдера). Ошибка любого entry = `failed` активации модуля, полузарегистрированных вкладов нет; остальные модули живы.
2. Контекст получает замороженный read-only фасад `proposed_reports`; реестр общий для активных модулей, ключи — `<module>.<id>`.
3. `execute(key, data, filters)` ищет билдер, вызывает его и нормализует результат; бросок билдера или кривой результат возвращаются как `{ ok: false, error }`, ядро не падает.
4. `removeModule` откатывает вклады упавшей активации; `stop()`/повторный `start()` очищают реестр (горячей выгрузки нет — обновление модуля = рестарт).
5. Safe-mode маркер `activating.json` ставится до загрузки отчётов, как и для основного entry модуля.

## Модуль `modules/reports`

- `manifest.json`: `coreApi: "0.2.0"`, полный список использованных `proposedApis`, вклады `reports`: `employees_roster` («Список сотрудников»), `products_catalog` («Товары: каталог»), `organization_structure` («Структура предприятия»), `tools_inventory` («Инструменты: учет по подразделениям»), `services_pricelist` («Услуги: прайс-лист»), `children_roster` («Дети сотрудников»), `parts_compatibility` («Детали: совместимость по маркам»), `counterparties_summary` («Контрагенты: сводка по контрактам»), `contracts_finance` («Финансовая сводка по контрактам»), `contracts_deadlines` («Контракты: сроки и риски»), `contracts_requisites` («Контракты: реквизиты для бухгалтерии»).
- `src/index.ts`: точка активации/health/deactivate; логирует число своих вкладов через `ctx.proposed_reports.list()`.
- `src/reports/shared.ts`: общие безопасные приведения и помощники (текст/числа, период, статусы занятости, `entityLabel`/`pickHumanText` без утечки идентификаторов).
- `src/reports/employeesRoster.ts`: переносимый билдер «Список сотрудников» поверх `listEntities('employee')` (сортировка, фильтр по статусу, итоги).
- `src/reports/productsCatalog.ts`: перенос `products_catalog` v3 поверх `listEntities('product')` (сортировка по названию, неотрицательная цена, итоги `products`/`totalAmountRub`/`avgAmountRub`).
- `src/reports/organizationStructure.ts`: перенос `organization_structure` v3 — цеха из справочника `directory_workshops` (если разрешён портом; недоступность не роняет отчёт) и подразделения из `department`, численность/работающие/уволенные по сотрудникам, фильтры `structureKind`/`includeInactive`/`includeEmpty`.
- `src/reports/toolsInventory.ts`: перенос `tools_inventory` v3 — период по дате получения, фильтры подразделений и статуса учёта, итоги по инструментам.
- `src/reports/servicesPricelist.ts`: перенос `services_pricelist` v3 — прайс услуг с привязками к деталям (висячие ссылки — человеческой подписью, не id), фильтр `onlyLinkedParts`, неотрицательная цена.
- `src/reports/childrenRoster.ts`: перенос `children_roster` v3 — дети из `erp_employee_children` (`listRows`), родитель из EAV `employee`, возраст от даты рождения, подарки в этом году из `erp_gift_records`, фильтры периода и состояния (`active`/`silver`).
- `src/reports/partsCompatibility.ts`: перенос `parts_compatibility` v3 — обе ветки (связи `part_engine_brand` и `engine_brand_ids`/`engine_brand_qty_map` в карточке детали), фильтры по маркам и поставщикам, висячие марки подписью, итоги `parts`/`brands`/`totalQty`.
- `src/reports/counterpartiesSummary.ts`: перенос `counterparties_summary` v3 — контракты в периоде по дате подписания, суммы/количество двигателей из разделов договора (`contract_sections`) или legacy-атрибутов, средний прогресс двигателей по статусам; контрагенты из EAV `counterparty`/`customer` (`counterpartyOptions.ts`).
- `src/reports/contractsFinance.ts`: перенос `contracts_finance` v3 — суммы и объём из разделов договора, сроки, статус (активный/просроченный/завершённый), реквизиты ИГК/отдельного счёта, прогресс двигателей; фильтры периода, контрагентов, контрактов, статуса, срока и наличия реквизитов.
- `src/reports/contractsDeadlines.ts`: перенос `contracts_deadlines` v3 — дедлайны, риск срока, прогресс, фильтры `dueState` и `progressState`, сортировка по остатку дней.
- `src/reports/contractsRequisites.ts`: перенос `contracts_requisites` v3 — ИГК, отдельные счета, полнота реквизитов (`Полные`/`Неполные`) и фильтры наличия.
- `src/reports/contractHelpers.ts`: подпись договора без UUID и средний прогресс двигателей по контракту; `shared.ts` расширен видом договора (`CONTRACT_KIND_LABELS`), `effectiveContractDueAt`, фильтрами сроков/прогресса/наличия.
- Импорты модуля — только `@matrica4/contract` (типы) и `node:*` в тестах; тесты `src/test/*.test.ts` на `node:test` с in-memory портом (15 тестов).
- `core/kernel/test/reports.test.ts`: загрузка вклада, исполнение через контекст, изоляция упавшего entry/билдера, path traversal, очистка реестра при `stop`/рестарте (6 тестов).

## Что сознательно не входит

- Перенос остальных пресетов v3 (`electron-app/src/main/services/reports/` + `backend-api/src/routes/reports.ts`, read-only в `../MatricaRMZ/`): двигатели, контракты, наряды, склад, аудит и др.; разрезные `totalsByGroup` контрактом пока не предусмотрены (аддитивное расширение — при переносе).
- Рендер/печать/CSV/1С-XML/HTML, HTTP-эндпойнт и страница оболочки для вызова `execute`.
- Подключение реальных SQLite-файла и `pg.Pool` в оболочках (Ф2-мост) — адаптеры принимают готовые `DatabaseSync`/`query` и не знают хостнеймов и кредов.
- ИИ-оркестратор: отчёты остаются детерминированным исполнением; LLM в транзакционном пути нет.

## Инварианты

- Модуль импортирует только `@matrica4/contract` и `node:*`; ядро не знает модулей поимённо; verifier и eslint-границы не ослаблены.
- Модулю запрещён собственный DDL; порт только читает; адаптеры тоже только `SELECT`.
- Контракт только расширяется; `proposed_*` объявлены в манифесте и сверяются verifier'ом.
- Публичный репо — recon-поверхность (D-038): в новых файлах нет хостнеймов/URL/путей/секретов.

## Проверки

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро 37, `core/data` 7, модуль reports 15), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.
