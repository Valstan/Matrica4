import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { asBool, asNumber } from './shared.js';
import { loadStockMovements } from './strictWarehouse.js';
import { HUMAN_LABEL_DASH, movementTypeLabel, rowLimitNote } from './warehouseHelpers.js';

/**
 * Отчёт «Проверка целостности журнала движений» (перенос пресета
 * `movement_integrity_audit` v3, `presets/warehouse.ts`).
 *
 * Журнал движений защищён hash-chain: у каждой записи есть собственный
 * отпечаток и отпечаток предыдущей, и они обязаны совпадать. Записи, сделанные
 * до включения проверки, отпечатка не имеют и показываются отдельно.
 *
 * Счётчики (`okHashed`, `brokenLinks`, `preChain`) считаются по всему журналу,
 * как в v3: период отсекает только строки, которые попадают в таблицу.
 */

const REPORT_ID = 'movement_integrity_audit';
const REPORT_TITLE = 'Проверка целостности журнала движений';

const HASH_PREVIEW_LENGTH = 12;

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'status', label: 'Статус' },
  { key: 'performedAt', label: 'Дата/время', kind: 'datetime' },
  { key: 'movementId', label: 'Код движения' },
  { key: 'movementType', label: 'Тип движения' },
  { key: 'warehouseId', label: 'Склад (код)' },
  { key: 'prevHash', label: 'Отпечаток предыдущей записи' },
  { key: 'selfHash', label: 'Отпечаток записи' },
  { key: 'expectedPrev', label: 'Ожидался отпечаток' },
  { key: 'detail', label: 'Детали' },
];

function hashPreview(hash: string | null): string {
  return hash ? hash.slice(0, HASH_PREVIEW_LENGTH) : HUMAN_LABEL_DASH;
}

const buildMovementIntegrityAudit: proposed_ReportBuilder = async (data, filters) => {
  const startMs = asNumber(filters?.startMs) ?? 0;
  const endMs = asNumber(filters?.endMs) ?? 0;
  const includePreChain = asBool(filters?.includePreChain);

  const movements = await loadStockMovements(data);
  // Порядок цепочки — время движения, затем время создания, затем id:
  // он обязан быть детерминированным, иначе проверка «предыдущей записи»
  // зависит от порядка строк в выборке.
  const sorted = [...movements].sort(
    (a, b) =>
      a.performedAt - b.performedAt ||
      a.createdAt - b.createdAt ||
      a.id.localeCompare(b.id),
  );

  const inPeriod = (performedAt: number): boolean => {
    if (startMs > 0 && performedAt < startMs) return false;
    if (endMs > 0 && performedAt > endMs) return false;
    return true;
  };

  const rows: proposed_ReportRow[] = [];
  let chainPrevHash: string | null = null;
  let okCount = 0;
  let brokenCount = 0;
  let preChainCount = 0;

  for (const movement of sorted) {
    const movementType = movementTypeLabel(movement.movementType);

    if (!movement.selfHash) {
      preChainCount += 1;
      if (includePreChain && inPeriod(movement.performedAt)) {
        rows.push({
          status: 'До включения проверки',
          performedAt: movement.performedAt,
          movementId: movement.id,
          movementType,
          warehouseId: movement.warehouseLocationId,
          prevHash: '',
          selfHash: '',
          expectedPrev: '',
          detail: 'Запись создана до активации hash-chain',
        });
      }
      continue;
    }

    const expectedPrev = chainPrevHash;
    if (expectedPrev !== movement.prevHash) {
      brokenCount += 1;
      if (inPeriod(movement.performedAt)) {
        rows.push({
          status: 'Разрыв цепочки',
          performedAt: movement.performedAt,
          movementId: movement.id,
          movementType,
          warehouseId: movement.warehouseLocationId,
          prevHash: hashPreview(movement.prevHash),
          selfHash: hashPreview(movement.selfHash),
          expectedPrev: hashPreview(expectedPrev),
          // Полные отпечатки, а не срез: усечённые уже стоят в соседних колонках,
          // и без полного значения строку не с чем сверить при разборе расхождения.
          detail:
            `Ожидался отпечаток ${expectedPrev || HUMAN_LABEL_DASH}, ` +
            `фактически ${movement.prevHash || HUMAN_LABEL_DASH}`,
        });
      }
    } else {
      okCount += 1;
    }
    chainPrevHash = movement.selfHash;
  }

  const totals: proposed_ReportTotals = {
    okHashed: okCount,
    brokenLinks: brokenCount,
    preChain: preChainCount,
  };

  const footerNotes: string[] = [];
  const limitNote = rowLimitNote(movements.length, 'журнал движений');
  if (limitNote) footerNotes.push(limitNote);

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle:
      brokenCount > 0
        ? `Цепочка нарушена: ${brokenCount} разрыв(ов) из ${okCount + brokenCount} проверенных записей`
        : `Цепочка цела: проверено ${okCount} записей, ещё ${preChainCount} сделаны до включения проверки`,
    columns: COLUMNS,
    rows,
    totals,
    ...(footerNotes.length > 0 ? { footerNotes } : {}),
    generatedAt: Date.now(),
  };
};

export default buildMovementIntegrityAudit;
