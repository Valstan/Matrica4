import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
} from '@matrica4/contract';
import { isLiveRow, rowNumber, rowText } from './strictContracts.js';

/**
 * Строгие читатели склада: журнал движений, номенклатура и справочник
 * складских локаций v3.
 *
 * Источник — строгие таблицы, а не EAV: `erp_reg_stock_movements`,
 * `erp_nomenclature` и `warehouse_locations` (клиентская реплика справочника
 * локаций появилась в v3 07.09.2026, до этого он приходил только по сети).
 * EAV остаётся вторым источником и нужен там, где строгой таблицы нет —
 * например, номер двигателя в карточке `engine`.
 *
 * Колонки читаются по именам таблиц v3 (`snake_case`). Служебные колонки
 * синка читателю не нужны; soft-delete отсекается там, где он есть.
 */

export const STRICT_STOCK_MOVEMENTS_TABLE = 'erp_reg_stock_movements';
export const STRICT_NOMENCLATURE_TABLE = 'erp_nomenclature';
export const STRICT_WAREHOUSE_LOCATIONS_TABLE = 'warehouse_locations';

type StrictRow = Readonly<Record<string, proposed_ReportCellValue>>;

/** Строка журнала складских движений. */
export interface StockMovement {
  id: string;
  nomenclatureId: string;
  warehouseLocationId: string;
  documentHeaderId: string;
  movementType: string;
  qty: number;
  direction: string;
  engineId: string;
  counterpartyId: string;
  reason: string;
  performedAt: number;
  performedBy: string;
  /** Отпечаток предыдущей записи hash-chain; `null` — запись до его включения. */
  prevHash: string | null;
  /** Собственный отпечаток записи; `null` — запись до включения hash-chain. */
  selfHash: string | null;
  createdAt: number;
}

export interface NomenclatureItem {
  id: string;
  code: string;
  name: string;
}

export interface WarehouseLocation {
  id: string;
  code: string;
  name: string;
  /** Тип локации: `workshop` — цех, всё прочее — склад. */
  type: string;
}

function optionalText(row: StrictRow, key: string): string | null {
  const value = rowText(row, key);
  return value === '' ? null : value;
}

/**
 * Журнал движений целиком. Таблицы без soft-delete: в схеме v3 у
 * `erp_reg_stock_movements` колонки `deleted_at` нет, поэтому отсекать нечего.
 * Порядок строк не гарантирован — отчёты сортируют сами.
 */
export async function loadStockMovements(
  data: proposed_ReportDataPort,
): Promise<readonly StockMovement[]> {
  const rows = await data.listRows(STRICT_STOCK_MOVEMENTS_TABLE);
  return Object.freeze(
    rows
      .map((row) => ({
        id: rowText(row, 'id'),
        nomenclatureId: rowText(row, 'nomenclature_id'),
        warehouseLocationId: rowText(row, 'warehouse_location_id'),
        documentHeaderId: rowText(row, 'document_header_id'),
        movementType: rowText(row, 'movement_type'),
        qty: rowNumber(row, 'qty') ?? 0,
        direction: rowText(row, 'direction'),
        engineId: rowText(row, 'engine_id'),
        counterpartyId: rowText(row, 'counterparty_id'),
        reason: rowText(row, 'reason'),
        performedAt: rowNumber(row, 'performed_at') ?? 0,
        performedBy: rowText(row, 'performed_by'),
        prevHash: optionalText(row, 'prev_hash'),
        selfHash: optionalText(row, 'self_hash'),
        createdAt: rowNumber(row, 'created_at') ?? 0,
      }))
      .filter((movement) => movement.id !== ''),
  );
}

/** Номенклатура по id: только живые строки. */
export async function loadNomenclature(
  data: proposed_ReportDataPort,
): Promise<ReadonlyMap<string, NomenclatureItem>> {
  const rows = await data.listRows(STRICT_NOMENCLATURE_TABLE);
  const byId = new Map<string, NomenclatureItem>();
  for (const row of rows) {
    if (!isLiveRow(row)) continue;
    const id = rowText(row, 'id');
    if (!id) continue;
    byId.set(id, {
      id,
      code: rowText(row, 'code'),
      name: rowText(row, 'name'),
    });
  }
  return byId;
}

/**
 * Справочник складских локаций по id.
 *
 * Пустая карта — это не «складов нет», а «справочник недоступен»: таблицы
 * может не быть в белом списке адаптера или она ещё не наполнена. Отчёт
 * обязан назвать эту причину, а не молча показать ноль строк, поэтому
 * ошибка чтения гасится здесь, а решение принимает вызывающий.
 */
export async function loadWarehouseLocations(
  data: proposed_ReportDataPort,
): Promise<ReadonlyMap<string, WarehouseLocation>> {
  const byId = new Map<string, WarehouseLocation>();
  let rows: readonly StrictRow[];
  try {
    rows = await data.listRows(STRICT_WAREHOUSE_LOCATIONS_TABLE);
  } catch {
    return byId;
  }
  for (const row of rows) {
    if (!isLiveRow(row)) continue;
    const id = rowText(row, 'id');
    if (!id) continue;
    byId.set(id, {
      id,
      code: rowText(row, 'code'),
      name: rowText(row, 'name') || id,
      type: rowText(row, 'type'),
    });
  }
  return byId;
}
