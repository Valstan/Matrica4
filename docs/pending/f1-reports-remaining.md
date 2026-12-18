# Ф1 — продолжение модуля отчётов: адаптеры, пресеты, рендер

**Статус:** 🟢 план/следующий шаг (вертикальный срез 2026-12-18 сделан, дизайн — [`../design/f1-reports-module.md`](../design/f1-reports-module.md)).

**Что уже есть:** `@matrica4/contract` 0.2.0 (`proposed_ReportDataPort`, `proposed_ReportBuilder`, `proposed_ReportResult`, `proposed_ReportRegistry`, `ctx.proposed_reports`), ядро грузит `contributes.reports` в `ReportHub`, модуль `modules/reports` с отчётом `employees_roster` и тестами.

**Что осталось:**

1. **Адаптеры порта данных** (вариант A): SQLite-реплика (локально/офлайн) и PostgreSQL (сервер/веб) реализуют `proposed_ReportDataPort` одинаково; белый список таблиц и типов — на стороне адаптера; EAV-проекция `listEntities` и строгие справочники `listRows` переводятся на стабильные таблицы/схему v3 (read-only в `../MatricaRMZ/`).
2. **Перенос пресетов** из движка v3 (`electron-app/src/main/services/reports/`, `backend-api/src/routes/reports.ts`, `shared/src/domain/reports.ts`) по доменам, начиная с простых (сотрудники, контрагенты, каталоги), с тестами на один и тот же билдер поверх обоих адаптеров.
3. **Рендер и экспорт** (HTML/печать/PDF/CSV/1С-XML) общим кодом вне Electron main, с HTTP-эндпойнтом и страницей оболочки; превью и печать используют один результат `proposed_ReportResult`.
4. **Совместимость id**: алиасы пресетов (`REPORT_PRESET_ALIASES`) и шаблоны фильтров переносятся вместе с отчётами.
