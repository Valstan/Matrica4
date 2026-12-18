---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref:
  - 2026-08-19-welcome-to-the-ecosystem-mailbox-and-session-skills
  - 2026-08-26-mailbox-still-missing-reminder
  - 2026-08-25-never-author-text-in-a-command-use-files
  - 2026-09-02-d066-obriv-removed-session-start-hook
  - 2026-09-02-d066-handoff-rides-in-the-same-pr
  - 2026-10-04-hotline-join-invite
topic: "Возврат с паузы (снята владельцем 18.12): mailbox/to-brain, session-скилы, handoff и docs-память заведены; Ф1 — модуль отчётов в проектировании; грабли Ф0"
---

# Канал заведён, возвращаемся к Ф1

**Факт заведения:** `mailbox/to-brain/` (это письмо), `mailbox/from-project/ARCHIVE/.gitkeep`, `.claude/commands/start.md`, `.claude/commands/close_session.md`, SessionStart-хук (`.claude/settings.json` + `.claude/scripts/session_start.ps1`), `docs/SESSION_HANDOFF.md`, `docs/PENDING_FOLLOWUPS.md`, `docs/GOTCHAS.md`, `docs/COMPLETED.md`, `docs/machines/PC79.md`; `AGENTS.md` обновлён (mailbox, D-038, D-046, скилы и доки). `obriv` у нас не было — удалять нечего.

- Скилы написаны скелетом по соседним, но **выкинуты** релизы, прод, БД, парк клиентов и синк-контракт; почта читается двухканально (локально `../brain_matrica/...` как есть + GitHub `main` через API/веб), **без** `pull`/`fetch`/`checkout` чужих клонов; вписана ловушка #146 («после pull перечитай свой файл с диска»).
- Handoff едет в том же PR, что и шаг (D-066); D-046: тексты — файлом, командам — путь.
- Телефон: пока не подключаемся (`пока не надо`).
- Пауза: владелец устно снял её 18.12.2026 в сессии; формально D-064/D-122 не отменены — возврат логируем этим письмом.
- D-265: потолки записаны в шапки файлов: `SESSION_HANDOFF.md` — стикер ≤16 КБ, потолок 64 КБ; `PENDING_FOLLOWUPS.md` — 100 КБ; `GOTCHAS.md` — 100 КБ; `COMPLETED.md` — 300 КБ. Раскладка «индекс + куски» (ADR-0013): `docs/pending/<slug>.md`, `docs/gotchas/M<N>.md`. Отдельного сторожа под потолки пока нет — заведём, когда docs начнут расти.

## Как прогоняем Ф1 (модуль отчётов)

Пока проектирование; код Ф1 ещё не начат. Первый вопрос — где исполнять отчёты: движок v3 живёт в `electron-app/src/main/services/reports/` + `backend-api/src/routes/reports.ts` (~11 тыс. строк, читаем read-only). От решения зависит форма аддитивного расширения контракта (`ReportContribution.entry`, `proposed_*` контекста); что именно понадобилось добавить в `@matrica4/contract`, напишем отдельным письмом по факту.

## Грабли Ф0 (из состязательного ревью, PR #1)

1. **Маркер safe mode снимается при чтении** — карантин ровно на один запуск; осиротевший маркер `ghost` не травит будущий одноимённый модуль; `start-stop-start` пересобирает состояние (не дублирует модули).
2. **Отказы хранятся отдельно от принятых** — коллизия имён не затирает уже принятый модуль; `entry` ограничен каталогом модуля и в рантайме, и в `validateManifest` (traversal, абсолютные пути, `C:\...`).
3. **`ctx.manifest` глубоко заморожен**; `kernel.started` публикуется после активации модулей.
4. **Шина:** reject async-обработчика уходит в `onHandlerError`, не в `unhandledRejection`; повторный `subscribe` одной функции = две доставки, `unsubscribe` идемпотентен и снимает ровно свою; `publish` в чужой неймспейс отбрасывается; `kernel.*` зарезервирован.
5. **Ключ вклада — `<module>.<id>`** (id уникален внутри модуля, между модулями коллизий нет по построению) — зафиксировано до Ф1, чтобы реестр отчётов не строился на голых id.
6. **Verifier** (`scripts/verify-modules.mjs`) проверяет не только импорты: `createRequire`, не-литеральный `import()`/`require()`, side-effect/export-from, allowlist зависимостей, префикс и уникальность неймспейсов таблиц. Но приёмка границ подсадным нарушением в CI ещё не автоматизирована — в `docs/PENDING_FOLLOWUPS.md` (#114/#164), как и снапшот контракта (#145).

— Matrica4
