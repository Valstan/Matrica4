# Ф1 — продолжение модуля отчётов: пресеты, рендер, оболочки

**Статус:** 🟢 план/следующий шаг (вертикальный срез, адаптеры и 5 пресетов сделаны 2026-12-18; дизайн — [`../design/f1-reports-module.md`](../design/f1-reports-module.md)).

**Что уже есть:** `@matrica4/contract` 0.2.0 (`proposed_ReportDataPort`, `proposed_ReportBuilder`, `proposed_ReportResult`, `proposed_ReportRegistry`, `ctx.proposed_reports`), ядро грузит `contributes.reports` в `ReportHub`; адаптеры `@matrica4/data` (SQLite-реплика на `node:sqlite` и PostgreSQL через инжектируемый `query`, общий EAV/SQL-контур, белые списки, `listRows`); модуль `modules/reports` с отчётами `employees_roster`, `products_catalog`, `organization_structure`, `tools_inventory`, `services_pricelist`; тесты (ядро 37, data 7 включая интеграцию «один билдер поверх обоих адаптеров» на всех 5 отчётах, модуль 9).

**Что осталось:**

1. **Перенос остальных пресетов** из движка v3 (`electron-app/src/main/services/reports/`, `backend-api/src/routes/reports.ts`, `shared/src/domain/reports.ts`) по доменам: контрагенты (`counterparties_summary`, `parts_compatibility`), дети (`children_roster`), затем двигатели/контракты/наряды/склад/аудит. Сложные отчёты v3, ходящие в HTTP-справочники, переводятся на `listRows`/EAV или откладываются до Ф2. Разрезные `totalsByGroup` (v3) требуют аддитивного расширения `proposed_ReportResult` в контракте. Учесть ограничения адаптера EAV: `listEntities(typeCode)` + `listRows(table)` с белыми списками.
2. **Совместимость id**: алиасы пресетов (`REPORT_PRESET_ALIASES`) и шаблоны фильтров переносятся вместе с отчётами; описать формат `filters` для каждого отчёта.
3. **Рендер и экспорт** (HTML/печать/PDF/CSV/1С-XML) общим кодом вне Electron main, с HTTP-эндпойнтом и страницей оболочки; превью и печать используют один результат `proposed_ReportResult`.
4. **Подключение реальных соединений** в оболочках (Ф2-мост): `DatabaseSync` на локальной реплике и `pg.Pool` на сервере; хостнеймы/креды не в этом репо. EAV-проекция `listEntities` и `listRows` при необходимости расширяются под схему v3 (read-only в `../MatricaRMZ/`).
