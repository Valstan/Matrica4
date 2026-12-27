import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { asNumber, normalizeText, pickHumanText } from './shared.js';
import { loadNomenclature, loadStockMovements } from './strictWarehouse.js';
import {
  HUMAN_LABEL_DASH,
  UNKNOWN_ENGINE_NUMBER_LABEL,
  rowLimitNote,
} from './warehouseHelpers.js';

/**
 * Отчёт «Сводка возвратов брака из сборки» (перенос пресета
 * `defect_returns_summary` v3, `presets/warehouse.ts`).
 *
 * Детали, вернувшиеся из сборки: сколько ушло на доработку
 * (`assembly_return_in_rework`), сколько в утиль (`assembly_return_in_scrap`) —
 * по двигателям и номенклатуре. Ключ агрегации остаётся сырым id двигателя:
 * схлопывать разные двигатели в одну строку только потому, что у обоих нет
 * номера, нельзя.
 */

const REPORT_ID = 'defect_returns_summary';
const REPORT_TITLE = 'Сводка возвратов брака из сборки';

const REWORK_MOVEMENT_TYPE = 'assembly_return_in_rework';
const SCRAP_MOVEMENT_TYPE = 'assembly_return_in_scrap';

const MAX_REASONS = 3;

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'modeLabel', label: 'Режим' },
  { key: 'engineLabel', label: '№ двигателя' },
  { key: 'nomenclatureName', label: 'Деталь' },
  { key: 'nomenclatureCode', label: 'Код' },
  { key: 'qty', label: 'Кол-во', kind: 'number', align: 'right' },
  { key: 'returns', label: 'Возвратов, шт', kind: 'number', align: 'right' },
  { key: 'reasons', label: 'Причины' },
];

interface Bucket {
  qty: number;
  returns: number;
  reasons: Set<string>;
  mode: string;
}

const buildDefectReturnsSummary: proposed_ReportBuilder = async (data, filters) => {
  const startMs = asNumber(filters?.startMs) ?? 0;
  const endMs = asNumber(filters?.endMs) ?? 0;
  const modeFilter = normalizeText(filters?.mode, 'all') || 'all';

  const [movements, nomenclature, engines] = await Promise.all([
    loadStockMovements(data),
    loadNomenclature(data),
    // Номер двигателя живёт в карточке EAV; строгой таблицы с номерами у v4 нет.
    data.listEntities('engine').catch(() => []),
  ]);

  const engineNumberById = new Map<string, string>();
  for (const engine of engines) {
    engineNumberById.set(
      engine.id,
      pickHumanText(engine.attrs?.engine_number) || UNKNOWN_ENGINE_NUMBER_LABEL,
    );
  }

  const agg = new Map<string, Bucket>();
  for (const movement of movements) {
    let mode: string;
    if (movement.movementType === REWORK_MOVEMENT_TYPE) mode = 'rework';
    else if (movement.movementType === SCRAP_MOVEMENT_TYPE) mode = 'scrap';
    else continue;
    if (modeFilter !== 'all' && modeFilter !== mode) continue;
    if (startMs > 0 && movement.performedAt < startMs) continue;
    if (endMs > 0 && movement.performedAt > endMs) continue;

    const engineId = movement.engineId || HUMAN_LABEL_DASH;
    const key = `${mode}::${engineId}::${movement.nomenclatureId}`;
    const bucket = agg.get(key) ?? { qty: 0, returns: 0, reasons: new Set<string>(), mode };
    bucket.qty += movement.qty;
    bucket.returns += 1;
    if (movement.reason) bucket.reasons.add(movement.reason);
    agg.set(key, bucket);
  }

  const rows: proposed_ReportRow[] = [];
  let totalQty = 0;
  for (const [key, bucket] of agg.entries()) {
    const [, engineId = '', nomenclatureId = ''] = key.split('::');
    const item = nomenclature.get(nomenclatureId);
    totalQty += bucket.qty;
    rows.push({
      modeLabel: bucket.mode === 'rework' ? 'На доработку' : 'В утиль',
      engineLabel:
        engineId && engineId !== HUMAN_LABEL_DASH
          ? engineNumberById.get(engineId) ?? UNKNOWN_ENGINE_NUMBER_LABEL
          : HUMAN_LABEL_DASH,
      nomenclatureName: item?.name ?? '',
      nomenclatureCode: item?.code ?? '',
      qty: bucket.qty,
      returns: bucket.returns,
      reasons: [...bucket.reasons].slice(0, MAX_REASONS).join('; '),
    });
  }
  rows.sort((a, b) => (asNumber(b.qty) ?? 0) - (asNumber(a.qty) ?? 0));

  const totals: proposed_ReportTotals = { totalReturnedQty: totalQty, returns: rows.length };

  const footerNotes: string[] = [
    'Номер двигателя берётся из карточки двигателя (EAV). РМЗ-номер порт данных не отдаёт, ' +
      'поэтому двигатель без номера карточки подписан «(без номера)».',
  ];
  const limitNote = rowLimitNote(movements.length, 'журнал движений');
  if (limitNote) footerNotes.push(limitNote);

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: rows.length === 0 ? 'Нет возвратов по фильтру' : `Возвратов: ${rows.length}`,
    columns: COLUMNS,
    rows,
    totals,
    footerNotes,
    generatedAt: Date.now(),
  };
};

export default buildDefectReturnsSummary;
