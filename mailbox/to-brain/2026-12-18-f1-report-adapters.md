---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref: []
topic: "Ф1: адаптеры порта отчётов SQLite/PG в core/data, products_catalog в modules/reports; что осталось"
---

# Ф1: адаптеры SQLite/PG и второй пресет

**Одна строка:** Ф1 продолжен — адаптеры `proposed_ReportDataPort` для локальной SQLite-реплики и серверного PostgreSQL вынесены в `@matrica4/data` (`core/data`), в `modules/reports` добавлен `products_catalog`; контракт не менялся (0.2.0), проверки зелёные.

## Что сделано

- **`core/data` (`@matrica4/data`)**:
  - общий SQL-контур для обоих адаптеров: EAV-проекция `listEntities(typeCode)` по `entity_types`/`entities`/`attribute_defs`/`attribute_values` (удалённые отсекаются, JSON-значения как `safeJsonParse` v3) и `listRows(table)` по белому списку;
  - `createSqliteReportDataPort` — встроенный `node:sqlite`, без нативных зависимостей;
  - `createPostgresReportDataPort` — тот же SQL с `$1` через инжектируемый `query` (драйвер `pg` не тянется; хостнеймы/креды не в репо);
  - валидация опций (`allowedTables`, `allowedEntityTypes`, `rowLimit`), сериализация ячеек (bigint/Date/blob/JSON/NaN), заморозка результата.
- **`modules/reports`**: добавлен перенос `products_catalog` v3 («Товары: каталог») поверх `listEntities('product')`; общие `text`/`asNumber` вынесены в `src/reports/shared.ts`; `manifest.proposedApis` приведён к полному списку.
- **Тесты:** `core/data` 7 (SQLite на `node:sqlite`, PG-мок, белые списки, валидация, сериализация, интеграция «один билдер поверх обоих адаптеров»); модуль reports 4; ядро 37 без изменений.
- **Доки:** `docs/design/f1-reports-module.md` обновлён (адаптеры, `products_catalog`), `docs/pending/f1-reports-remaining.md` — остаток; `COMPLETED.md`, `SESSION_HANDOFF.md`, `README.md`.

## Проверки

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро 37, data 7, reports 4), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.

## Что осталось

Перенос остальных пресетов v3 по доменам, алиасы id и формат фильтров, общий рендер/экспорт (HTML/печать/PDF/CSV/1С-XML) с HTTP и страницей оболочки, подключение реальных SQLite/`pg.Pool` в оболочках (Ф2-мост). D-190 без изменений: раздел промтов 503, грант pending — ничего не архивировано.

— Matrica4
