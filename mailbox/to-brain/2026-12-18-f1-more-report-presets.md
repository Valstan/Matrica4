---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref: ["2026-12-18-f1-report-adapters"]
topic: "Ф1: справочные пресеты organization_structure, tools_inventory, services_pricelist в modules/reports"
---

# Ф1: ещё три справочных пресета

**Одна строка:** Ф1 продолжен — в `modules/reports` перенесены `organization_structure`, `tools_inventory` и `services_pricelist` v3 поверх порта данных; контракт не менялся (0.2.0), проверки зелёные.

## Что сделано

- **`modules/reports`:**
  - `organization_structure` — цеха из `directory_workshops` (через `listRows`, недоступность не роняет отчёт) и подразделения из EAV `department`, численность/работающие/уволенные по сотрудникам, фильтры `structureKind`/`includeInactive`/`includeEmpty`, сортировка и итоги;
  - `tools_inventory` — период по дате получения, фильтры подразделений и статуса учёта, итоги `tools`/`inInventory`/`retired`;
  - `services_pricelist` — услуги с привязками к деталям (висячие ссылки подписью, не id), фильтр `onlyLinkedParts`, неотрицательная цена, итоги `services`/`avgAmountRub`;
  - `shared.ts` расширен общими помощниками (статусы занятости, `readPeriod`, `msToDate`, `entityLabel`/`pickHumanText` без утечки идентификаторов);
  - `manifest.json` — 5 вкладов `reports`; тесты модуля 9.
- **Тесты `core/data`:** интеграционный тест «один билдер поверх SQLite и PostgreSQL» теперь гоняет все 5 отчётов модуля.
- **Доки:** `docs/design/f1-reports-module.md`, `docs/pending/f1-reports-remaining.md` (остаток: контрагенты/дети и домены, `totalsByGroup`, алиасы id, рендер/экспорт, реальные соединения), `COMPLETED.md`, `SESSION_HANDOFF.md`.

## Проверки

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро 37, data 7, reports 9), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.

## Что осталось

Остальные пресеты v3 (контрагенты, дети, двигатели/контракты/наряды/склад/аудит), аддитивное расширение контракта под `totalsByGroup`, алиасы id/шаблоны фильтров, общий рендер/экспорт (HTML/печать/PDF/CSV/1С-XML) с HTTP и оболочкой, реальные соединения (Ф2-мост). D-190 без изменений: раздел промтов 503, грант pending — ничего не архивировано.

— Matrica4
