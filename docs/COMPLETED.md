# Completed — done-индекс (Tier-1)

> **Token economy:** одна строка на завершённую **нитку/PR** — название + итог + PR/ветка. Granular-история (коммиты, диагностика) — в `git log` и телах PR, сюда не дублируется. Это ledger «не гонять повторно»: грепнул по понятию — увидел, что и когда сделано. `/start` его **не** читает; читается по требованию («это уже сделано?»).
>
> Открытое — в [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md). Грабли — в [`GOTCHAS.md`](GOTCHAS.md).
>
> Потолок индекса — **300 КБ** (D-265, 30.11.2026).

| ✅ | Дата | Нитка | PR / ветка | Итог |
|---|---|---|---|---|
| | 2026-12-18 | **Ф1 — адаптеры порта отчётов (SQLite/PG) + каталог товаров** | ветка `feat/f1-report-adapters-catalog` | `core/data` (`@matrica4/data`): общий SQL-контур EAV/белых списков, `createSqliteReportDataPort` (`node:sqlite`), `createPostgresReportDataPort` (инжектируемый `query`, `$1`), сериализация ячеек, заморозка, валидация опций; 7 тестов включая интеграцию «один билдер поверх обоих адаптеров». Модуль `modules/reports`: `products_catalog` v3, `shared.ts`, 4 теста. Доки/письмо; проверки зелёные. |
| | 2026-12-18 | **Ф1 — вертикальный срез модуля отчётов: порт данных + `proposed_*` контракт** | PR #3 (`29dfa05`) | Решение владельца — вариант A: один переносимый код отчётов поверх порта данных, адаптеры SQLite/PG — далее. `@matrica4/contract` 0.2.0: `proposed_ReportDataPort`, `proposed_ReportBuilder`, `proposed_ReportResult`, `proposed_ReportRegistry`, `ctx.proposed_reports`. Ядро атомарно грузит `contributes.reports` (`ReportHub`) и изолирует падения. Модуль `modules/reports`: отчёт `employees_roster`, тесты (`node:test` + 6 тестов ядра). Дизайн — `docs/design/f1-reports-module.md`; остаток — `pending/f1-reports-remaining.md`. |
| | 2026-12-18 | **Возврат с паузы, шаг 1: mailbox, session-скилы, docs-память, recon-аудит** | ветка `chore/return-step1-mailbox-skills-docs` | Заведены `mailbox/to-brain/` (+ письма brain'у), `mailbox/from-project/ARCHIVE/`, `/start`, `/close_session`, SessionStart-хук, `docs/` с потолками D-265 и кусками по ADR-0013, профиль `PC79`. `AGENTS.md`: mailbox-протокол (read-only чужие репо, без синхронизации), D-038 через свойство, D-046, скилы/потолки. Recon-аудит отслеживаемых файлов — чисто (непустой контроль). |
| | 2026-08-18 | **Ф0 — контракт, ядро, границы, verifier, модуль-образец** | PR #1 (`b16eaee`) | `@matrica4/contract` 0.1.0 (единственный файл API + типы манифеста), `@matrica4/kernel` (загрузчик, safe mode, шина событий), eslint-границы (`no-restricted-imports`) + `scripts/verify-modules.mjs`, модуль `modules/sample`. Состязательное ревью закрыто (PR #1): 31 тест, build/typecheck/lint/verify зелёные. |
