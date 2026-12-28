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
import {
  HUMAN_LABEL_DASH,
  UNKNOWN_ENGINE_NUMBER_LABEL,
  buildFullNameByLogin,
  directionLabel,
  movementTypeLabel,
  performerLabel,
  rowLimitNote,
  warehouseLocationLabel,
} from './warehouseHelpers.js';

/**
 * Отчёт «Журнал движений деталей» (перенос пресета `part_movement_journal` v3,
 * `presets/warehouse.ts`).
 *
 * Плоский журнал всех движений по деталям: разборка → ремфонд → склад цеха →
 * сборка/возврат. Фильтры — период, склады, типы движений, двигатель (по номеру
 * карточки или по id) и поиск по названию/коду детали.
 *
 * Две колонки v3 здесь не наполняются принципиально: номер и тип документа
 * приходят из `erp_document_headers`, а эту таблицу порт v4 не отдаёт (и на
 * клиенте v3 она не наполняется — колонки там тоже пусты). Вместо молчаливой
 * пустоты стоит прочерк и сноска с причиной.
 */

const REPORT_ID = 'part_movement_journal';
const REPORT_TITLE = 'Журнал движений деталей';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'performedAt', label: 'Дата/время', kind: 'datetime' },
  { key: 'movementTypeLabel', label: 'Тип движения' },
  { key: 'direction', label: 'Направление' },
  { key: 'warehouseLabel', label: 'Локация' },
  { key: 'nomenclatureName', label: 'Деталь' },
  { key: 'nomenclatureCode', label: 'Код' },
  { key: 'qty', label: 'Кол-во', kind: 'number', align: 'right' },
  { key: 'engineLabel', label: '№ двигателя' },
  { key: 'documentDocNo', label: '№ документа' },
  { key: 'documentDocType', label: 'Тип документа' },
  { key: 'performedBy', label: 'Исполнитель' },
  { key: 'reason', label: 'Причина' },
];

const DOCUMENT_NOTE =
  'Номер и тип документа не заполняются: заголовки документов (`erp_document_headers`) порт данных ' +
  'не отдаёт. На клиенте v3 эта таблица тоже не наполняется, поэтому колонки там пусты — здесь вместо ' +
  'пустоты стоит прочерк.';

const ENGINE_NOTE =
  'Номер двигателя берётся из карточки двигателя (EAV). РМЗ-номер порт данных не отдаёт, ' +
  'поэтому двигатель без номера карточки подписан «(без номера)».';

const buildPartMovementJournal: proposed_ReportBuilder = async (data, filters) => {
  const startMs = asNumber(filters?.startMs) ?? 0;
  const endMs = asNumber(filters?.endMs) ?? 0;
  const warehouseFilter = asStringArray(filters?.warehouseIds);
  const movementTypeFilter = asStringArray(filters?.movementTypes);
  const engineFilter = String(filters?.engineId ?? '').trim();
  const nomenclatureSearch = String(filters?.nomenclatureSearch ?? '')
    .trim()
    .toLowerCase();

  const [movements, nomenclature, locations, engines, employees] = await Promise.all([
    loadStockMovements(data),
    loadNomenclature(data),
    loadWarehouseLocations(data),
    // Номер двигателя и ФИО исполнителя живут в карточках EAV; строгих таблиц с
    // ними у v4 нет, а второй источник не должен ронять отчёт.
    data.listEntities('engine').catch(() => []),
    data.listEntities('employee').catch(() => []),
  ]);

  const engineNumberById = new Map<string, string>();
  for (const engine of engines) {
    engineNumberById.set(
      engine.id,
      pickHumanText(engine.attrs?.engine_number) || UNKNOWN_ENGINE_NUMBER_LABEL,
    );
  }
  const fullNameByLogin = buildFullNameByLogin(employees);

  const rows: proposed_ReportRow[] = [];
  let totalQty = 0;
  // Свежие движения — сверху; порядок внутри одного момента времени
  // детерминируется id, чтобы повторный прогон давал тот же журнал.
  const ordered = [...movements].sort(
    (a, b) => b.performedAt - a.performedAt || a.id.localeCompare(b.id),
  );
  for (const movement of ordered) {
    if (startMs > 0 && movement.performedAt < startMs) continue;
    if (endMs > 0 && movement.performedAt > endMs) continue;
    if (warehouseFilter.length > 0 && !warehouseFilter.includes(movement.warehouseLocationId)) {
      continue;
    }
    if (movementTypeFilter.length > 0 && !movementTypeFilter.includes(movement.movementType)) {
      continue;
    }

    const engineLabel = movement.engineId
      ? engineNumberById.get(movement.engineId) ?? UNKNOWN_ENGINE_NUMBER_LABEL
      : HUMAN_LABEL_DASH;
    // Оператор вводит номер двигателя, а не его код: сравниваем и с тем, и с
    // другим — иначе фильтр, подписанный «№ двигателя», не находил бы ничего.
    if (engineFilter && movement.engineId !== engineFilter && engineLabel !== engineFilter) {
      continue;
    }

    const item = nomenclature.get(movement.nomenclatureId);
    if (nomenclatureSearch) {
      const hay = `${item?.name ?? ''} ${item?.code ?? ''}`.toLowerCase();
      if (!hay.includes(nomenclatureSearch)) continue;
    }

    const location = locations.get(movement.warehouseLocationId);
    totalQty += movement.qty;
    rows.push({
      performedAt: movement.performedAt,
      movementTypeLabel: movementTypeLabel(movement.movementType),
      direction: directionLabel(movement.direction),
      warehouseLabel:
        pickHumanText(location?.name) || warehouseLocationLabel(location?.code ?? '', null),
      nomenclatureName: item?.name ?? '',
      nomenclatureCode: item?.code ?? '',
      qty: movement.qty,
      engineLabel,
      documentDocNo: HUMAN_LABEL_DASH,
      documentDocType: HUMAN_LABEL_DASH,
      performedBy: performerLabel(fullNameByLogin, movement.performedBy),
      reason: movement.reason ?? '',
    });
  }

  const totals: proposed_ReportTotals = { totalQty, movements: rows.length };

  const footerNotes: string[] = [DOCUMENT_NOTE, ENGINE_NOTE];
  const limitNote = rowLimitNote(movements.length, 'журнал движений');
  if (limitNote) footerNotes.push(limitNote);

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: rows.length === 0 ? 'Нет движений по фильтру' : `Записей: ${rows.length}`,
    columns: COLUMNS,
    rows,
    totals,
    footerNotes,
    generatedAt: Date.now(),
  };
};

export default buildPartMovementJournal;
