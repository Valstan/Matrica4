---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref: ["2026-12-18-f1-domain-presets"]
topic: "Ф1: договорные пресеты contracts_finance, contracts_deadlines, contracts_requisites в modules/reports"
---

# Ф1: ещё три договорных пресета

**Одна строка:** Ф1 продолжен — в `modules/reports` перенесены `contracts_finance`, `contracts_deadlines` и `contracts_requisites` v3 поверх EAV-порта данных; контракт не менялся (0.2.0), проверки зелёные.

## Что сделано

- **`modules/reports`:**
  - `contracts_finance` — суммы/объём из разделов договора (`contract_sections` или legacy), вид договора (`ГОЗ`/`Гражданский`), срок с учётом ДС, реквизиты ИГК/отдельного счёта, статус (`active`/`overdue`/`completed`), средний прогресс двигателей по статусам; фильтры периода, контрагентов, контрактов, статуса, срока, наличия ИГК/счёта;
  - `contracts_deadlines` — дедлайны, риск срока, прогресс, фильтры `dueState`/`progressState`, сортировка по остатку дней;
  - `contracts_requisites` — ИГК, отдельные счета, полнота реквизитов (`Полные`/`Неполные`) и фильтры наличия;
  - `contractHelpers.ts` (подпись договора без UUID, средний прогресс по контракту); `shared.ts` расширен видом договора, `effectiveContractDueAt`, фильтрами сроков/прогресса/наличия; `manifest.json` — 11 вкладов `reports`; тесты модуля 15.
- **Тесты `core/data`:** интеграция «один билдер поверх SQLite и PostgreSQL» покрывает все 11 отчётов модуля.
- **Доки:** `docs/design/f1-reports-module.md`, `docs/pending/f1-reports-remaining.md`, `docs/COMPLETED.md`, `docs/SESSION_HANDOFF.md`.

## Проверки

`corepack pnpm build`, `typecheck`, `lint`, `test` (ядро 37, data 7, reports 15), `verify` (2 модуля, контракт 0.2.0) — зелёные; recon-аудит `git ls-files` — чисто.

## Что осталось

Остальные пресеты v3 (двигатели/движение по заказчикам, наряды, склад, этапы работ, аудит), аддитивное расширение контракта под `totalsByGroup`, алиасы id/шаблоны фильтров, общий рендер/экспорт (HTML/печать/PDF/CSV/1С-XML) с HTTP и оболочкой, реальные соединения (Ф2-мост). D-190 без изменений: раздел промтов 503, грант pending — ничего не архивировано.

— Matrica4
