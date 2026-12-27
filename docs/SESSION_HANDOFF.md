# Session Handoff

> Стикер нитки: пишется по ходу шагов (D-066), читается следующей сессией. Всё, что не влезло, — в свой дом: [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md), [`GOTCHAS.md`](GOTCHAS.md), [`COMPLETED.md`](COMPLETED.md), `mailbox/`, `git log`. Потолок — 64 КБ, рабочий стикер ≤16 КБ (D-265).

**Status:** ACTIVE
**Updated:** 2026-12-27 (ассистент — три складских отчёта на строгих читателях склада, разведка нарядов и склада, оформление PR)
**Branch:** `feat/f1-engine-presets` (от `main` @ `8305fd0`; PR открыт по этой ветке)

**Сессия 24.12.2026 закрыта.** Фоновые процессы остановлены (стенд на 4318 погашен), вкладка браузера закрыта. 27.12.2026 дерево закоммичено в ветку и оформлено PR — по слову владельца; слияние по слову владельца. Точка возврата: `docs/ROADMAP.md` §6 и `docs/pending/f1-reports-remaining.md`.

## Текущая нитка

Ф1 — пилотный модуль отчётов (вариант A: один переносимый код поверх read-only `proposed_ReportDataPort`, адаптеры SQLite/PG в `core/data`) и Ф1.5 — UI-ядро (`core/ui-shell`). В `main` слиты PR #3-#7: вертикальный срез + адаптеры + 11 пресетов. В этой ветке (ещё не в `main`): прототип `ui-shell`, страницы/меню модулей, отчёт `contracts_payments`, строгие читатели договоров, контрагентов и платежей, отчёт `engine_flow_by_counterparty`, три складских отчёта на строгих читателях склада.

## Последний шаг (27.12.2026)

- Склад, три отчёта: `workshop_throughput` («Выработка цехов»), `defect_returns_summary` («Сводка возвратов брака из сборки»), `movement_integrity_audit` («Проверка целостности журнала движений»); читатели — `strictWarehouse.ts` (`erp_reg_stock_movements`, `erp_nomenclature`, `warehouse_locations`), подписи — `warehouseHelpers.ts`.
- Все три предупреждают сноской, если порт отдал предельное число строк (200 000): для проверки цепочки и сальдо неполный журнал опасен.
- Стенд: демо-сид получил номенклатуру, локации и журнал движений с намеренно заложенным одним разрывом hash-chain и «доцепочечными» записями; подсказки фильтров обновлены.
- Разведка v3 (read-only): наряды закрыты до Ф2 (все четыре пресета на `operations` + privacy-фильтр); по складу 7 пресетов переносимы целиком, 6 заблокированы до Ф2, остальные — с упрощением. Выводы — в `docs/pending/f1-reports-remaining.md` и `docs/ROADMAP.md`.
- Решение владельца 27.12.2026: следующий шаг — склад, три S-пресета; контракт под `totalsByGroup` не расширять сейчас, вернуться по мере надобности.
- Гейты зелёные (`build`, `typecheck`, `lint`, `verify`; тесты — ядро 46, `core/data` 7, `ui-shell` 10, модуль 29, стенд 8).

## Последний шаг (24.12.2026)

- Прототип UI-ядра: `proposed_Page*` в контракте (0.3.0), `PageHub` в ядре, пакет `core/ui-shell`, страницы `reports.overview` / `reports.deadlines` / `sample.sample-page`, маршруты `/p/<ключ>` и `/api/pages` в стенде.
- Строгие читатели: `modules/reports/src/reports/strictContracts.ts` (`erp_contracts`, `erp_counterparties`, `erp_contract_payment_slots`, `erp_contract_payments`); на них переведены `contracts_finance`, `contracts_deadlines`, `contracts_requisites`, `counterparties_summary`; добавлен отчёт `contracts_payments`.
- Домен двигателей: `engineHelpers.ts` + отчёт `engine_flow_by_counterparty` (13-й отчёт модуля); сид стенда расширен атрибутами двигателей (даты прихода/отгрузки, марка, раздел ДС, причины утиля).
- Разведка v3 (read-only) по строгим таблицам двигателей и пресетам `engine_stages` / `engine_flow_by_counterparty` / `scrap_register`; выводы зафиксированы в `docs/ROADMAP.md`.
- Гейты зелёные (`build`, `typecheck`, `lint`, `verify`; тесты — ядро 46, `core/data` 7, `ui-shell` 10, модуль 21, стенд 8).
- Решения владельца 24.12.2026 и состояние трека B в v3 зафиксированы в `docs/ROADMAP.md`; письмо brain'у — `mailbox/to-brain/2026-12-24-track-b-freeze-initiative.md`.

## Состояние

- Ветка: `feat/f1-engine-presets`; дерево закоммичено, PR открыт, слияние — по слову владельца.
- Отчётов в модуле: 16 (13 на 24.12 + 3 складских на 27.12). Белый список стенда расширен: `erp_reg_stock_movements`, `erp_nomenclature`, `warehouse_locations`.
- Последний слитый PR: #7 (`8305fd0`, `feat/f1-contract-reports`).
- Строгие таблицы v3 не содержат `contract_amount_rub` и `engine_count_total` — отчёты v4 считают суммы и объём только из `sections_json`. `erp_counterparties` покрывает только заказчиков (`customer`); поставщики, двигатели и `parts_compatibility` остались на EAV.
- `payments_json` в `erp_contracts` — легаси-зеркало, не источник правды по платежам.

## Что не забыть

- D-190: канал промтов работает — грант #54 принят 22.12.2026, раздел отвечает `200` (письмо brain'а `2026-12-22-grant-54-prinyat-razdel-200`, в нём живой промт id 197). В этой сессии `PROMPTS_TOKEN_MATRICA4` в окружении не выставлен, поэтому промты не читались и не архивировались. Записи в `docs/pending/d190-karman-prompts-channel.md` про «503 / pending» устарели — поправить при закрытии шага.
- Почта brain'а: два письма ждут ответа-строки (`ack: line`) — `2026-12-22-grant-54-prinyat-razdel-200` и директива `2026-12-24-canon-write-to-foreign-repo-on-request` (привести формулировки `AGENTS.md`/`CLAUDE.md` о чужих репозиториях к норме «локально read-only, запись — только по явной заявке и только удалённо, ветка + PR»). Ответ — файлом в `mailbox/to-brain/`, в своём PR.
- Не делать релизы/деплой/установщики/подключение к прод-БД из Matrica4 (гейт поколений).
- Не трогать `../MatricaRMZ`, `../brain_matrica`, `../karman` (read-only, без sync).
- Push/PR/слияние — только по слову владельца.

## Открытые вопросы для следующей сессии

- Двигатели: **перевод на строгие таблицы отложен до E5 в v3** (разведка 24.12.2026). `erp_engine_cards` — триггерное зеркало EAV, в нём нет `engine_phase`, `engine_reservation`, вложений, `work_order_id`, `section_id`, легаси-фолбэков `shipping_date`/`is_scrap`/`acceptance_at`; у `directory_engine_brands` только `name`; parity на проде не измерен. Читатели двигателей в v4 остаются на EAV осознанно.
- `engine_flow_by_counterparty` перенесён с упрощением: порт не видит `operations`, строки листов дефектовки и критерий утиля по деталям — отгрузка и утиль считаются по флагам и датам карточки (оговорка в сносках отчёта). `scrap_register` не переносится до Ф2. `engine_stages` не переносится: в v3 его снимают.
- Наряды закрыты до Ф2 (разведка 27.12.2026): все четыре пресета на `operations` + privacy-фильтр `restricted_work_orders`; строгой таблицы нарядов в v3 нет.
- Склад: `totalsByGroup` в контракт не добавляли (решение владельца 27.12.2026 — позже, по мере надобности); без него `stock_turnover` теряет разрезные итоги по складам. Предел `listRows` 200 000 строк: при достижении отчёты пишут сноску о возможной неполноте журнала.
- Ф2: ждать этапа 6 трека B или начать read-only на копии базы — **решение владельца не принято**.
- `docs/design/f1-reports-module.md` и `docs/design/dev-host.md` обновлены 27.12.2026; `docs/COMPLETED.md` — строка по PR после слияния; письмо в `mailbox/to-brain/` — после слияния.

## Не делать (low-priority)

- Не портить v3 `loadScrapCriterionIndex` seeding/DDL/write-поведение в Matrica4; scrap criterion index только read-only.
- Не добавлять верхнюю границу `coreApi` в манифесты.
- Не выдумывать RMZ-номера/данные, которых нет в порте (`rmzByEngineId` пустой).
