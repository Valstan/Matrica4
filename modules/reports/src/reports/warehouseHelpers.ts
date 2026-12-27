/**
 * Подписи домена склада (перенос `presets/warehouse.ts` и
 * `shared/src/domain/warehouseLocations.ts` v3).
 *
 * Здесь только тексты и правила подписей — чтение таблиц лежит в
 * `strictWarehouse.ts`.
 */

/** Прочерк вместо отсутствующей подписи (как `HUMAN_LABEL_DASH` v3). */
export const HUMAN_LABEL_DASH = '—';

/** Двигатель без номера (как `UNKNOWN_ENGINE_NUMBER_LABEL` v3). */
export const UNKNOWN_ENGINE_NUMBER_LABEL = '(без номера)';

/**
 * Предел строк `listRows` по умолчанию в адаптерах `core/data`.
 * Адаптер настраивается (`rowLimit`), поэтому это подсказка, а не гарантия:
 * по ней отчёт честно предупреждает, что журнал мог прийти не полностью.
 */
export const REPORT_ROW_LIMIT_DEFAULT = 200_000;

/** Типы складских движений v3 (`StockMovementType`) → подпись оператору. */
export const MOVEMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  receipt: 'Приход',
  issue: 'Расход',
  transfer_in: 'Перемещение (приход)',
  transfer_out: 'Перемещение (расход)',
  writeoff: 'Списание',
  inventory_surplus: 'Инвентаризация: излишек',
  inventory_shortage: 'Инвентаризация: недостача',
  dismantle_in: 'Разборка → ремфонд',
  dismantle_scrap_in: 'Разборка → утиль',
  repair_out: 'Ремонт: списано из ремфонда',
  repair_in: 'Ремонт: приход на склад цеха',
  assembly_consumption_out: 'Сборка: списание со склада',
  assembly_consumption_in: 'Сборка: приход на «в сборке»',
  assembly_return_out: 'Возврат: уход из «в сборке»',
  assembly_return_in_rework: 'Возврат → ремфонд (доработка)',
  assembly_return_in_scrap: 'Возврат → утиль',
};

/** Префикс сторно-движения (`STOCK_MOVEMENT_REVERSAL_PREFIX` v3). */
export const MOVEMENT_REVERSAL_PREFIX = 'reversal_';

/**
 * Тип движения человеку. Неизвестный код отдаётся прочерком, а не собой:
 * типы заводит сервер, клиент выпускается отдельно, и после серверного
 * релиза с новым типом в колонке печатался сырой код. Множество типов
 * закрытое, так что прочерк означает ровно «этот тип ещё не известен».
 */
export function movementTypeLabel(value: string | null | undefined): string {
  const key = String(value ?? '').trim();
  if (!key) return HUMAN_LABEL_DASH;
  const known = MOVEMENT_TYPE_LABELS[key];
  if (known) return known;
  if (key.startsWith(MOVEMENT_REVERSAL_PREFIX)) {
    const base = MOVEMENT_TYPE_LABELS[key.slice(MOVEMENT_REVERSAL_PREFIX.length)];
    return base ? `Сторно: ${base}` : HUMAN_LABEL_DASH;
  }
  return HUMAN_LABEL_DASH;
}

const WAREHOUSE_LOCATION_LABELS: Readonly<Record<string, string>> = {
  repair_fund: 'Ремонтный фонд',
  assembly_in_progress: 'В сборке',
  scrap: 'Утиль',
  default: 'Основной склад',
};

const WORKSHOP_WAREHOUSE_RE = /^workshop_([0-9a-zA-Z_-]+)$/;

/**
 * Подпись складской локации по её коду. Незнакомую локацию отдаём как есть:
 * подпись используется ключом группировки, и общая подпись отсутствия
 * схлопнула бы разные склады в одну строку.
 */
export function warehouseLocationLabel(
  warehouseId: string | null | undefined,
  workshopName?: string | null,
): string {
  const id = String(warehouseId ?? '').trim();
  if (!id) return HUMAN_LABEL_DASH;
  const known = WAREHOUSE_LOCATION_LABELS[id];
  if (known) return known;
  const workshopCode = WORKSHOP_WAREHOUSE_RE.exec(id)?.[1];
  if (workshopCode) {
    const trimmed = (workshopName ?? '').trim();
    return trimmed ? `Цех ${trimmed}` : `Цех ${workshopCode}`;
  }
  return id;
}

/**
 * Сноска о возможной неполноте журнала: порт отдаёт не больше предела
 * строк, и если он достигнут, счётчики и проверки верны только для
 * полученного фрагмента. `null` — строк заведомо меньше предела.
 */
export function rowLimitNote(rowCount: number, subject: string): string | null {
  if (rowCount < REPORT_ROW_LIMIT_DEFAULT) return null;
  return (
    `Порт отдал предельное число строк (${REPORT_ROW_LIMIT_DEFAULT}): ${subject} ` +
    'могли прийти не полностью. Счётчики и выводы верны только для полученного фрагмента.'
  );
}
