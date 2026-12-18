---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref: ["2026-12-18-f1-more-report-presets"]
topic: "Ф1: доменные пресеты children_roster, parts_compatibility, counterparties_summary в modules/reports"
---

# Ф1: ещё три доменных пресета

**Одна строка:** Ф1 продолжен — в `modules/reports` перенесены `children_roster`, `parts_compatibility` и `counterparties_summary` v3 поверх порта данных; контракт не менялся (0.2.0), проверки зелёные.

## Что сделано

- **`modules/reports`:**
  - `children_roster` — дети из `erp_employee_children` (`listRows`), родитель из EAV `employee`, возраст от даты рождения, подарки в этом году из `erp_gift_records`, фильтры периода и состояния (`active`/`silver`);
  - `parts_compatibility` — обе ветки переноса v3 (связи `part_engine_brand` и `engine_brand_ids`/`engine_brand_qty_map`), фильтры по маркам и поставщикам, висячие марки подписью, итоги `parts`/`brands`/`totalQty`;
  - `counterparties_summary` — контракты в периоде, суммы/количество двигателей из разделов договора (`contract_sections`) или legacy-атрибутов, средний прогресс двигателей по статусам; контрагенты из EAV `counterparty`/`customer` (`counterpartyOptions.ts`);
  - `shared.ts` расширен помощниками договоров/детей; `manifest.json` — 8 вкладов `reports`; тесты модуля 12.
- **Тесты `core/data`:** интеграционный тест «один билдер поверх SQLite и PostgreSQL» теперь гоняет все 8 отчётов модуля, включая строгие таблицы детей/подарков.
- **Доки:** `docs/design/f1-reports-module.md`, `docs/pending/f1-reports-remaining.md` (остаток: двигатели/контракты/наряды/склад/аудит, `totalsByGroup`, алиасы id, рендер/экспорт, реальные соединения), `COMPLETED.md`, `SESSION_HANDOFF.md`.

## Проверки

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро 37, data 7, reports 12), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.

## Что осталось

Остальные пресеты v3 (двигатели/контракты/наряды/склад/аудит), аддитивное расширение контракта под `totalsByGroup`, алиасы id/шаблоны фильтров, общий рендер/экспорт (HTML/печать/PDF/CSV/1С-XML) с HTTP и оболочкой, реальные соединения (Ф2-мост). D-190 без изменений: раздел промтов 503, грант pending — ничего не архивировано.

— Matrica4
