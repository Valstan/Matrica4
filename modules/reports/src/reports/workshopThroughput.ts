import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { asNumber, asStringArray, pickHumanText } from './shared.js';
import {
  loadNomenclature,
  loadStockMovements,
  loadWarehouseLocations,
} from './strictWarehouse.js';
import { rowLimitNote, warehouseLocationLabel } from './warehouseHelpers.js';

/**
 * Отчёт «Выработка цехов» (перенос пресета `workshop_throughput` v3,
 * `presets/warehouse.ts`).
 *
 * Считает детали, пришедшие на склад цеха после ремонта (`repair_in`), в
 * разрезе «цех × номенклатура». Цех отличается от прочего склада только типом
 * локации в справочнике, поэтому без справочника отчёт не показывает ноль
 * строк, а называет причину: «ремонтов не было» и «цеха нечем отличить» —
 * разные вещи.
 */

const REPORT_ID = 'workshop_throughput';
const REPORT_TITLE = 'Выработка цехов';

const REPAIR_IN_MOVEMENT_TYPE = 'repair_in';
const WORKSHOP_LOCATION_TYPE = 'workshop';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'warehouseLabel', label: 'Цех' },
  { key: 'nomenclatureName', label: 'Деталь' },
  { key: 'nomenclatureCode', label: 'Код' },
  { key: 'qtyRepaired', label: 'Отремонтировано, шт', kind: 'number', align: 'right' },
  { key: 'records', label: 'Записей', kind: 'number', align: 'right' },
];

interface Bucket {
  qty: number;
  records: number;
}

const buildWorkshopThroughput: proposed_ReportBuilder = async (data, filters) => {
  const startMs = asNumber(filters?.startMs) ?? 0;
  const endMs = asNumber(filters?.endMs) ?? 0;
  const warehouseFilter = asStringArray(filters?.warehouseIds);

  const locations = await loadWarehouseLocations(data);
  if (locations.size === 0) {
    return {
      ok: true,
      reportId: REPORT_ID,
      title: REPORT_TITLE,
      subtitle: 'Справочник складов недоступен — цеха не определяются',
      columns: COLUMNS,
      rows: [],
      totals: { totalRepaired: 0, lines: 0 },
      footerNotes: [
        'Отчёт строится по типу локации из справочника складов (`warehouse_locations`), а он пуст ' +
          'или не разрешён адаптером. Это не «ремонтов не было»: цеха просто нечем отличить от прочих ' +
          'складов. Повторите при доступном справочнике.',
      ],
      generatedAt: Date.now(),
    };
  }

  const [movements, nomenclature] = await Promise.all([
    loadStockMovements(data),
    loadNomenclature(data),
  ]);

  const agg = new Map<string, Bucket>();
  for (const movement of movements) {
    if (movement.movementType !== REPAIR_IN_MOVEMENT_TYPE) continue;
    const location = locations.get(movement.warehouseLocationId);
    if (!location || location.type !== WORKSHOP_LOCATION_TYPE) continue;
    if (warehouseFilter.length > 0 && !warehouseFilter.includes(movement.warehouseLocationId)) continue;
    if (startMs > 0 && movement.performedAt < startMs) continue;
    if (endMs > 0 && movement.performedAt > endMs) continue;

    const key = `${movement.warehouseLocationId}::${movement.nomenclatureId}`;
    const bucket = agg.get(key) ?? { qty: 0, records: 0 };
    bucket.qty += movement.qty;
    bucket.records += 1;
    agg.set(key, bucket);
  }

  const rows: proposed_ReportRow[] = [];
  let totalQty = 0;
  for (const [key, bucket] of agg.entries()) {
    const separator = key.indexOf('::');
    const locationId = key.slice(0, separator);
    const nomenclatureId = key.slice(separator + 2);
    const item = nomenclature.get(nomenclatureId);
    const location = locations.get(locationId);
    totalQty += bucket.qty;
    rows.push({
      warehouseLabel:
        pickHumanText(location?.name) || warehouseLocationLabel(locationId, null),
      nomenclatureName: item?.name ?? '',
      nomenclatureCode: item?.code ?? '',
      qtyRepaired: bucket.qty,
      records: bucket.records,
    });
  }
  rows.sort((a, b) => (asNumber(b.qtyRepaired) ?? 0) - (asNumber(a.qtyRepaired) ?? 0));

  const totals: proposed_ReportTotals = { totalRepaired: totalQty, lines: rows.length };

  const footerNotes: string[] = [];
  const limitNote = rowLimitNote(movements.length, 'журнал движений');
  if (limitNote) footerNotes.push(limitNote);

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: rows.length === 0 ? 'Нет данных по фильтру' : `Цех × деталь: ${rows.length}`,
    columns: COLUMNS,
    rows,
    totals,
    ...(footerNotes.length > 0 ? { footerNotes } : {}),
    generatedAt: Date.now(),
  };
};

export default buildWorkshopThroughput;
