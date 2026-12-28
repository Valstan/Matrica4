import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { asStringArray, UNKNOWN_ENTITY_LABEL } from './shared.js';
import {
  loadNomenclature,
  loadStockBalances,
  type NomenclatureItem,
  type StockBalance,
} from './strictWarehouse.js';
import { partMirrorId, rowLimitNote } from './warehouseHelpers.js';

/**
 * Отчёт «Склад: проверка двойного учёта (номенклатура и карточка детали)»
 * (перенос пресета `warehouse_stock_path_audit` v3, `presets/warehouse.ts`).
 *
 * Одна и та же деталь может числиться на складе дважды: по номенклатуре-зеркалу
 * (`nomenclature_id` + `spec_json` с `source='part'`) и по карточке детали
 * (`part_card_id`). Отчёт ничего не меняет — только показывает, где остаток
 * раздвоен, а где числится лишь с одной стороны.
 *
 * Колонки «Склад (код)» и «Деталь (код)» несут сырые идентификаторы, как в v3:
 * аудит обязан строиться без справочников, иначе расхождение спрячется за
 * подписью. Значения `issueKind` — те же коды, что в v3 (`двойной_учёт`,
 * `только_номенклатура`, `только_part_card`): по ним отчёт сверяют с v3, а
 * человеческое объяснение стоит в колонке «Примечание».
 */

const REPORT_ID = 'warehouse_stock_path_audit';
const REPORT_TITLE = 'Склад: проверка двойного учёта (номенклатура и карточка детали)';

/** Склад не указан — строка относится к основному складу (как в v3). */
const DEFAULT_WAREHOUSE_KEY = 'default';

const ISSUE_DUAL = 'двойной_учёт';
const ISSUE_NOMENCLATURE_ONLY = 'только_номенклатура';
const ISSUE_PART_CARD_ONLY = 'только_part_card';

const NOTE_DUAL =
  'Остаток числится дважды: и по номенклатуре-зеркалу детали, и по карточке детали';
const NOTE_NOMENCLATURE_ONLY =
  'Остаток числится только по номенклатуре-зеркалу, карточки детали на этом складе нет';
const NOTE_PART_CARD_ONLY =
  'Остаток числится только по карточке детали, номенклатуры-зеркала под него нет';

const METHOD_NOTE =
  'Остаток считается как `qty − reserved_qty`; отрицательный результат приводится к нулю. ' +
  'Сторона номенклатуры засчитывается только для позиций-зеркал карточки детали ' +
  '(`spec_json` с `source="part"` и `partId`).';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'issueKind', label: 'Тип' },
  { key: 'warehouseId', label: 'Склад (код)' },
  { key: 'partId', label: 'Деталь (код)' },
  { key: 'partLabel', label: 'Деталь' },
  { key: 'nomenclatureQty', label: 'Остаток по номенклатуре', kind: 'number', align: 'right' },
  { key: 'partCardQty', label: 'Остаток по карточке детали', kind: 'number', align: 'right' },
  { key: 'note', label: 'Примечание' },
];

interface Sides {
  nomenclature: number;
  partCard: number;
}

/** Доступный остаток строки: резерв вычитается, отрицательное значение гасится. */
function availableQty(qty: number, reservedQty: number): number {
  return Math.max(0, Math.floor(qty - (reservedQty || 0)));
}

const buildWarehouseStockPathAudit: proposed_ReportBuilder = async (data, filters) => {
  const warehouseFilter = asStringArray(filters?.warehouseIds);

  let balances: readonly StockBalance[];
  let nomenclature: ReadonlyMap<string, NomenclatureItem>;
  try {
    [balances, nomenclature] = await Promise.all([
      loadStockBalances(data),
      loadNomenclature(data),
    ]);
  } catch (err: unknown) {
    // Без остатков или номенклатуры аудит не имеет смысла: пустой отчёт здесь
    // выглядел бы как «двойного учёта нет», а это ложь.
    return {
      ok: false,
      error:
        'Не удалось прочитать остатки (`erp_reg_stock_balance`) или номенклатуру склада: ' +
        String(err),
    };
  }

  // Карточка детали живёт в номенклатуре (id-тождество), поэтому подпись берём
  // оттуда; EAV остаётся вторым источником для деталей, заведённых до перехода.
  const nomenclatureLabelById = new Map<string, string>();
  for (const item of nomenclature.values()) {
    const label = item.name.trim() || item.code.trim();
    if (label) nomenclatureLabelById.set(item.id, label);
  }

  const partAttrsById = new Map<string, Readonly<Record<string, unknown>>>();
  const parts = await data.listEntities('part').catch(() => []);
  for (const part of parts) partAttrsById.set(part.id, part.attrs ?? {});

  const sides = new Map<string, Sides>();
  for (const balance of balances) {
    const warehouseKey = balance.warehouseLocationId || DEFAULT_WAREHOUSE_KEY;
    if (warehouseFilter.length > 0 && !warehouseFilter.includes(warehouseKey)) continue;

    const available = availableQty(balance.qty, balance.reservedQty);
    if (balance.nomenclatureId) {
      const mirrorPartId = partMirrorId(nomenclature.get(balance.nomenclatureId)?.specJson);
      if (mirrorPartId) {
        const key = `${warehouseKey}__${mirrorPartId}`;
        const current = sides.get(key) ?? { nomenclature: 0, partCard: 0 };
        current.nomenclature += available;
        sides.set(key, current);
      }
    }
    if (balance.partCardId) {
      const key = `${warehouseKey}__${balance.partCardId}`;
      const current = sides.get(key) ?? { nomenclature: 0, partCard: 0 };
      current.partCard += available;
      sides.set(key, current);
    }
  }

  const rows: proposed_ReportRow[] = [];
  // Ключи итогов — как в v3 (`dualPathRows` / `nomOnlyRows` / `partOnlyRows`):
  // по ним отчёт сверяют с v3 на одних и тех же данных.
  let dualPathRows = 0;
  let nomOnlyRows = 0;
  let partOnlyRows = 0;

  for (const [key, value] of sides.entries()) {
    const separator = key.indexOf('__');
    const warehouseKey = separator >= 0 ? key.slice(0, separator) : '';
    const partId = separator >= 0 ? key.slice(separator + 2) : key;

    const partAttrs = partAttrsById.get(partId) ?? {};
    // Последний фолбэк — не сам id: отчёт открывают, чтобы опознать деталь, а
    // идентификатор её не опознаёт.
    const partLabel =
      nomenclatureLabelById.get(partId) ??
      (String(partAttrs.name ?? '').trim() ||
        String(partAttrs.article ?? '').trim() ||
        UNKNOWN_ENTITY_LABEL);

    if (value.nomenclature > 0 && value.partCard > 0) {
      dualPathRows += 1;
      rows.push({
        issueKind: ISSUE_DUAL,
        warehouseId: warehouseKey,
        partId,
        partLabel,
        nomenclatureQty: value.nomenclature,
        partCardQty: value.partCard,
        note: NOTE_DUAL,
      });
    } else if (value.nomenclature > 0) {
      nomOnlyRows += 1;
      rows.push({
        issueKind: ISSUE_NOMENCLATURE_ONLY,
        warehouseId: warehouseKey,
        partId,
        partLabel,
        nomenclatureQty: value.nomenclature,
        partCardQty: 0,
        note: NOTE_NOMENCLATURE_ONLY,
      });
    } else if (value.partCard > 0) {
      partOnlyRows += 1;
      rows.push({
        issueKind: ISSUE_PART_CARD_ONLY,
        warehouseId: warehouseKey,
        partId,
        partLabel,
        nomenclatureQty: 0,
        partCardQty: value.partCard,
        note: NOTE_PART_CARD_ONLY,
      });
    }
  }

  rows.sort(
    (a, b) =>
      String(a.issueKind ?? '').localeCompare(String(b.issueKind ?? ''), 'ru') ||
      String(a.partLabel ?? '').localeCompare(String(b.partLabel ?? ''), 'ru'),
  );

  const totals: proposed_ReportTotals = {
    dualPathRows,
    nomOnlyRows,
    partOnlyRows,
  };

  const footerNotes: string[] = [METHOD_NOTE];
  const limitNote = rowLimitNote(balances.length, 'остатки');
  if (limitNote) footerNotes.push(limitNote);

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle:
      warehouseFilter.length > 0
        ? `Отфильтровано складов: ${warehouseFilter.length}`
        : 'Все склады',
    columns: COLUMNS,
    rows,
    totals,
    footerNotes,
    generatedAt: Date.now(),
  };
};

export default buildWarehouseStockPathAudit;
