# Session Handoff

> Стикер нитки: пишется по ходу шагов (D-066), читается следующей сессией. Всё, что не влезло, — в свой дом: [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md), [`GOTCHAS.md`](GOTCHAS.md), [`COMPLETED.md`](COMPLETED.md), `mailbox/`, `git log`. Потолок — 64 КБ, рабочий стикер ≤16 КБ (D-265).

**Status:** ACTIVE
**Updated:** 2026-12-18 (ассистент, PC79 — возврат с паузы: шаг 1 протокола возврата выполнен)
**Branch:** `chore/return-step1-mailbox-skills-docs` (PR в `main`)

## Текущая нитка

Возврат к разработке Matrica4 с паузы (владелец снял её устно 18.12.2026). Шаг 1 протокола возврата (D-122) выполнен: заведены `mailbox/` (входящие читаем read-only из `../brain_matrica/mailboxes/Matrica4/from-brain/`, исходящие — `mailbox/to-brain/`), session-скилы `/start` и `/close_session` + SessionStart-хук, `docs/` (`SESSION_HANDOFF`, `PENDING_FOLLOWUPS`, `GOTCHAS`, `COMPLETED`, `machines/PC79.md`) с потолками D-265, обновлён `AGENTS.md` (D-038, D-046, mailbox, скилы). Recon-аудит публичного репо — чисто (контроль непустой). Проверки Ф0 зелёные: build, typecheck, lint, test (31/31), verify (1 модуль).

## Следующий шаг

Начать **Ф1 — модуль отчётов**: первым действием спроектировать, где исполняются отчёты (движок v3 ~11 тыс. строк в `../MatricaRMZ/electron-app/src/main/services/reports/` + `backend-api/src/routes/reports.ts`, read-only) и какие аддитивные расширения `@matrica4/contract` нужны (`ReportContribution.entry`, `proposed_*` контекста). Пункт — [`pending/f1-reports-module-design.md`](pending/f1-reports-module-design.md). Параллельно проверить D-190: `GET /api/prompts/section?project=Matrica4` — только при `200` читать промты/планы, выполнять и архивировать; до `200` ничего не архивировать.

## Контекст

- Основание: концепт `../brain_matrica/docs/plans/matrica-v4-concept.md` и kickoff `../MatricaRMZ/docs/plans/matrica-v4-kickoff-2026-08.md` (read-only); D-031, D-038, D-046, D-064, D-066, D-122, D-190, D-265, D-102.
- Письма brain'у в `mailbox/to-brain/`: `2026-12-18-mailbox-skills-docs-started.md`, `2026-12-18-d190-prompts-channel-pending-grant.md`, `2026-12-18-d265-ceilings-adopted.md`, `2026-12-18-d038-recon-audit-clean.md`.
- Блокер D-190: `PROMPTS_TOKEN_MATRICA4` в нашей комнате есть, грант id 54 в `karman-hotline` в состоянии `pending`, раздел отвечает 503; нужен приём получателем/владельцем. Пункт — [`pending/d190-karman-prompts-channel.md`](pending/d190-karman-prompts-channel.md).
- Гейт поколений: релизы/деплой парка — только из MatricaRMZ; прод/БД завода отсюда не трогаем.

## Что не сработало

- `GET /api/prompts/section?project=Matrica4` с токеном раздела → **503** «канал промтов раздела не настроен», хотя токен в комнате есть: грант 54 висит `pending` — у комнаты-получателя не объявлена политика приёма / нет ручного `accept`, а кнопки «Принять» нет. 503 неотличим от «токена нет вовсе» — проверять состояние гранта.

## Открытые вопросы для пользователя

- **Приём гранта 54 (D-190):** кто примет на стороне комнаты-получателя `karman-hotline` (политика приёма + перепредложение или ручной `accept`), либо отозвать старое предложение и перепредложить?
- **Ф1, где исполнять отчёты:** в ядре/узле, в клиентской оболочке или отдельным рантаймом? (влияет на расширение контракта).

## Не забыть (low-priority)

- D-038: публичный репо — recon-поверхность, перед PR прогонять recon-аудит по `git ls-files` (с непустым контролем).
- D-046: тексты — файлом, не heredoc/многострочным аргументом.
- D-265: потолки docs — handoff 64 КБ (стикер ≤16), pending 100, gotchas 100, completed 300; guard-тест пока не заведён.
