# Session Handoff

> Стикер нитки: пишется по ходу шагов (D-066), читается следующей сессией. Всё, что не влезло, — в свой дом: [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md), [`GOTCHAS.md`](GOTCHAS.md), [`COMPLETED.md`](COMPLETED.md), `mailbox/`, `git log`. Потолок — 64 КБ, рабочий стикер ≤16 КБ (D-265).

**Status:** ACTIVE
**Updated:** 2026-12-28 (ассистент — PR #10 слит в `main`: журнал движений деталей и аудит двойного учёта, паритет адаптеров на всех 18 отчётах; шаг закрывается этим docs-only PR)
**Branch:** `docs/f1-warehouse-step-closed` (от `main` @ `c838a86`; push/PR/слияние — по слову владельца)

**Сессия 24.12.2026 закрыта.** Фоновые процессы остановлены (локальный стенд погашен), вкладка браузера закрыта. 27.12.2026 PR #8 слит в `main` через squash (`bf03c6c`), 28.12.2026 docs-only PR #9 закрыл шаг (`670efa7`), ветка `docs/f1-step-closed` удалена. 28.12.2026 PR #10 («feat: part movement journal and stock path audit») слит в `main` через squash (`c838a86`), шаг закрывается этим docs-only PR. Точка возврата: `docs/ROADMAP.md` §6 и `docs/pending/f1-reports-remaining.md`.

## Текущая нитка

Ф1 — пилотный модуль отчётов (вариант A: один переносимый код поверх read-only `proposed_ReportDataPort`, адаптеры SQLite/PG в `core/data`) и Ф1.5 — UI-ядро (`core/ui-shell`). В `main` слиты PR #3-#10: вертикальный срез + адаптеры + 11 пресетов + PR #8 (прототип `ui-shell`, страницы/меню модулей, строгие читатели договоров, контрагентов, платежей и склада, `contracts_payments`, `engine_flow_by_counterparty`, три складских отчёта) + docs-only PR #9 + PR #10 (`part_movement_journal`, `warehouse_stock_path_audit`, паритет адаптеров на всех 18 отчётах). В этой ветке — только закрытие шага (docs). Дальше — Ф2 по решению владельца.

## Последний шаг (28.12.2026)

- Журнал движений деталей: `part_movement_journal` — плоский журнал `erp_reg_stock_movements` с фильтрами периода, складов, типов движений, двигателя (по номеру карточки или по id) и поиском по детали; сортировка по времени по убыванию, итоги `totalQty`/`movements`; исполнитель — ФИО по логину, служебные клиенты, неизвестный логин как есть.
- Номер и тип документа в журнале не заполняются: `erp_document_headers` порт не отдаёт, и на клиенте v3 таблица пуста — стоит прочерк и сноска с причиной.
- Аудит двойного учёта: `warehouse_stock_path_audit` — читает `erp_reg_stock_balance` и `spec_json` номенклатуры (зеркало карточки детали в обеих формах спеки), показывает `двойной_учёт` / `только_номенклатура` / `только_part_card`; остаток `qty − reserved_qty` с гашением отрицательных в ноль; коды вида и ключи итогов — как в v3. Недоступная таблица остатков даёт `{ ok: false }`, а не пустой отчёт.
- Читатели: `strictWarehouse.ts` получил `erp_reg_stock_balance` и `spec_json` у номенклатуры; `warehouseHelpers.ts` — разбор зеркала, подписи направления и исполнителя.
- Интеграционный тест адаптеров (`core/data`) покрывает все 18 отчётов модуля на SQLite и PG; добавлена проверка, что аудит на этих данных действительно видит двойной учёт.
- Стенд: демо-сид получил таблицу остатков со всеми тремя видами расхождений, строку без склада и строку с резервом больше остатка; зеркала номенклатуры в обеих формах спеки; логины сотрудников и исполнители разного рода. Подсказки фильтров обновлены.
- Гейты зелёные (`build`, `typecheck`, `lint`, `verify`; тесты — ядро 46, `core/data` 7, `ui-shell` 10, модуль 35, стенд 8).
- Разведка v3 (read-only, 28.12.2026): оба пресета считаются локально, без серверного пути; алиасов у них нет; по докам v3 складские регистры доезжают до клиента только холодным снимком (не проверено) — записано в `docs/pending/f1-reports-remaining.md`.
- PR #10 («feat: part movement journal and stock path audit») слит в `main` через squash по слову владельца → `c838a86`; `ci` и `gitleaks` зелёные и на PR, и на `main`; локальная `main` подтянута fast-forward.
- Закрытие шага — этот docs-only PR: строка в `docs/COMPLETED.md`, handoff, письмо brain'у `mailbox/to-brain/2026-12-28-f1-warehouse-journal-and-audit-merged.md`.

## Последний шаг (27.12.2026)

- Склад, три отчёта: `workshop_throughput` («Выработка цехов»), `defect_returns_summary` («Сводка возвратов брака из сборки»), `movement_integrity_audit` («Проверка целостности журнала движений»); читатели — `strictWarehouse.ts` (`erp_reg_stock_movements`, `erp_nomenclature`, `warehouse_locations`), подписи — `warehouseHelpers.ts`.
- Все три предупреждают сноской, если порт отдал предельное число строк (200 000): для проверки цепочки и сальдо неполный журнал опасен.
- Стенд: демо-сид получил номенклатуру, локации и журнал движений с намеренно заложенным одним разрывом hash-chain и «доцепочечными» записями; подсказки фильтров обновлены.
- Разведка v3 (read-only): наряды закрыты до Ф2 (все четыре пресета на `operations` + privacy-фильтр); по складу 7 пресетов переносимы целиком, 6 заблокированы до Ф2, остальные — с упрощением. Выводы — в `docs/pending/f1-reports-remaining.md` и `docs/ROADMAP.md`.
- Решение владельца 27.12.2026: следующий шаг — склад, три S-пресета; контракт под `totalsByGroup` не расширять сейчас, вернуться по мере надобности.
- Гейты зелёные (`build`, `typecheck`, `lint`, `verify`; тесты — ядро 46, `core/data` 7, `ui-shell` 10, модуль 29, стенд 8).
- PR #8 («feat: F1 UI shell, strict readers and warehouse reports») слит в `main` через squash по слову владельца → `bf03c6c`; `ci` и `gitleaks` зелёные и на PR, и на `main`.
- Закрытие шага — docs-only PR #9 (`670efa7`, слит 28.12.2026): строка в `docs/COMPLETED.md`, перевод D-190 из блокеров в техдолг, handoff, письмо brain'у `mailbox/to-brain/2026-12-27-f1-warehouse-reports-merged.md`; ветка `docs/f1-step-closed` удалена локально и на GitHub.

## Последний шаг (24.12.2026)

- Прототип UI-ядра: `proposed_Page*` в контракте (0.3.0), `PageHub` в ядре, пакет `core/ui-shell`, страницы `reports.overview` / `reports.deadlines` / `sample.sample-page`, маршруты `/p/<ключ>` и `/api/pages` в стенде.
- Строгие читатели `strictContracts.ts` (`erp_contracts`, `erp_counterparties`, `erp_contract_payment_slots`, `erp_contract_payments`) → `contracts_finance`, `contracts_deadlines`, `contracts_requisites`, `counterparties_summary`; добавлен отчёт `contracts_payments`.
- Двигатели: `engineHelpers.ts` + `engine_flow_by_counterparty` (13-й отчёт модуля); сид стенда расширен атрибутами двигателей.
- Разведка v3 по строгим таблицам двигателей и пресетам `engine_stages` / `scrap_register`; решения владельца 24.12.2026 и состояние трека B — в `docs/ROADMAP.md`; письмо brain'у `mailbox/to-brain/2026-12-24-track-b-freeze-initiative.md`.
- Гейты зелёные (ядро 46, `core/data` 7, `ui-shell` 10, модуль 21, стенд 8).

## Состояние

- Ветка: `docs/f1-warehouse-step-closed` (от `main` @ `c838a86`); push/PR/слияние — по слову владельца.
- Отчётов в модуле: 18, все в `main`. Белый список стенда: `erp_reg_stock_movements`, `erp_reg_stock_balance`, `erp_nomenclature`, `warehouse_locations`.
- Последний слитый PR: #10 (`c838a86`, `feat: part movement journal and stock path audit`).
- Ветки `feat/f1-warehouse-audit` (локально `84c93ac`) и `feat/f1-engine-presets` (локально `ceed429`) после squash не удалены — решение владельца не принято.
- Строгие таблицы v3 не содержат `contract_amount_rub` и `engine_count_total` — отчёты v4 считают суммы и объём только из `sections_json`. `erp_counterparties` покрывает только заказчиков (`customer`); поставщики, двигатели и `parts_compatibility` остались на EAV.
- `payments_json` в `erp_contracts` — легаси-зеркало, не источник правды по платежам.

## Что не забыть

- D-190: канал промтов работает — грант #54 принят 22.12.2026, раздел отвечает `200` (письмо brain'а `2026-12-22-grant-54-prinyat-razdel-200`, в нём живой промт id 197). `PROMPTS_TOKEN_MATRICA4` в окружении не выставлен, поэтому промты не читались и не архивировались. Записи про «503 / pending» уже поправлены (27.12.2026); пункт переведён в техдолг.
- Почта brain'а: на письмо `2026-12-22-grant-54-prinyat-razdel-200` ответили строкой в `mailbox/to-brain/2026-12-27-f1-warehouse-reports-merged.md`; по шагу PR #10 едет письмо `mailbox/to-brain/2026-12-28-f1-warehouse-journal-and-audit-merged.md`. Директива `2026-12-24-canon-write-to-foreign-repo-on-request` (привести формулировки `AGENTS.md`/`CLAUDE.md` о чужих репозиториях к норме «локально read-only, запись — только по явной заявке и только удалённо, ветка + PR») **не применена** — ждёт решения владельца; ответ-строку прислать вместе с PR, когда решение будет принято.
- Не делать релизы/деплой/установщики/подключение к прод-БД из Matrica4 (гейт поколений).
- Строка в `docs/COMPLETED.md` по этому шагу и письмо brain'у едут этим docs-only PR — после его слияния шаг закрыт.
- Не трогать `../MatricaRMZ`, `../brain_matrica`, `../karman` (read-only, без sync).
- Push/PR/слияние — только по слову владельца.

## Открытые вопросы для следующей сессии

- Двигатели: **перевод на строгие таблицы отложен до E5 в v3** (разведка 24.12.2026). `erp_engine_cards` — триггерное зеркало EAV, в нём нет `engine_phase`, `engine_reservation`, вложений, `work_order_id`, `section_id`, легаси-фолбэков `shipping_date`/`is_scrap`/`acceptance_at`; у `directory_engine_brands` только `name`; parity на проде не измерен. Читатели двигателей в v4 остаются на EAV осознанно.
- `engine_flow_by_counterparty` перенесён с упрощением: порт не видит `operations`, строки листов дефектовки и критерий утиля по деталям — отгрузка и утиль считаются по флагам и датам карточки (оговорка в сносках отчёта). `scrap_register` не переносится до Ф2. `engine_stages` не переносится: в v3 его снимают.
- Наряды закрыты до Ф2 (разведка 27.12.2026): все четыре пресета на `operations` + privacy-фильтр `restricted_work_orders`; строгой таблицы нарядов в v3 нет.
- Склад: `totalsByGroup` в контракт не добавляли (решение владельца 27.12.2026 — позже, по мере надобности); без него `stock_turnover` теряет разрезные итоги по складам. Предел `listRows` 200 000 строк: при достижении отчёты пишут сноску о возможной неполноте журнала. Дальше по складу — семейство `ppe_*` (`ppe_stock_list`, `ppe_writeoffs`, `ppe_operations`).
- Журнал движений: колонки «№ документа» и «Тип документа» не заполняются — `erp_document_headers` порт не отдаёт; возвращаться к ним вместе с Ф2, когда появится источник заголовков.
- Холодный снимок складских регистров (по докам v3, не проверено): `erp_reg_stock_balance` и `erp_reg_stock_movements` доезжают до клиента только снимком — сверить при Ф2 на реальной копии базы.
- Ф2: ждать этапа 6 трека B или начать read-only на копии базы — **решение владельца не принято**.
- `docs/design/f1-reports-module.md`, `docs/design/dev-host.md`, `docs/ROADMAP.md` и `docs/pending/f1-reports-remaining.md` обновлены 28.12.2026 под этот шаг (в PR #10); письмо brain'у по шагу едет этим PR.

## Не делать (low-priority)

- Не портить v3 `loadScrapCriterionIndex` seeding/DDL/write-поведение в Matrica4; scrap criterion index только read-only.
- Не добавлять верхнюю границу `coreApi` в манифесты.
- Не выдумывать RMZ-номера/данные, которых нет в порте (`rmzByEngineId` пустой).
