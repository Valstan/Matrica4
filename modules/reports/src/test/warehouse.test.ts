import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import buildDefectReturns from '../reports/defectReturnsSummary.js';
import buildMovementIntegrity from '../reports/movementIntegrityAudit.js';
import buildWorkshopThroughput from '../reports/workshopThroughput.js';
import {
  HUMAN_LABEL_DASH,
  REPORT_ROW_LIMIT_DEFAULT,
  UNKNOWN_ENGINE_NUMBER_LABEL,
  movementTypeLabel,
  rowLimitNote,
  warehouseLocationLabel,
} from '../reports/warehouseHelpers.js';

type Row = Record<string, proposed_ReportCellValue>;

function entity(id: string, typeCode: string, attrs: Record<string, unknown>): proposed_ReportEntity {
  return { id, typeCode, attrs };
}

function portWith(
  entities: Record<string, proposed_ReportEntity[]>,
  rows: Record<string, Row[]>,
): proposed_ReportDataPort {
  return {
    async listEntities(typeCode: string): Promise<readonly proposed_ReportEntity[]> {
      const found = entities[typeCode];
      if (!found) throw new Error(`тип ${typeCode} не разрешён`);
      return found;
    },
    async listRows(table: string) {
      const found = rows[table];
      if (!found) throw new Error(`таблица ${table} не разрешена`);
      return found;
    },
  };
}

interface MovementSeed {
  id: string;
  performedAt: number;
  movementType: string;
  location: string;
  nomenclatureId: string;
  qty: number;
  direction: 'in' | 'out';
  engineId?: string;
  reason?: string;
  prevHash?: string;
  selfHash?: string;
}

function movement(seed: MovementSeed): Row {
  return {
    id: seed.id,
    nomenclature_id: seed.nomenclatureId,
    warehouse_location_id: seed.location,
    document_header_id: null,
    movement_type: seed.movementType,
    qty: seed.qty,
    direction: seed.direction,
    engine_id: seed.engineId ?? null,
    counterparty_id: null,
    reason: seed.reason ?? null,
    performed_at: seed.performedAt,
    performed_by: 'local',
    prev_hash: seed.prevHash ?? null,
    self_hash: seed.selfHash ?? null,
    created_at: seed.performedAt,
  };
}

const LOCATIONS: Row[] = [
  { id: 'loc-ws-01', type: 'workshop', code: 'workshop_1', name: 'Цех № 1 — разборка', deleted_at: null },
  { id: 'loc-ws-02', type: 'workshop', code: 'workshop_2', name: 'Цех № 2 — ремонт', deleted_at: null },
  { id: 'loc-default', type: 'system', code: 'default', name: 'Основной склад', deleted_at: null },
  { id: 'loc-repair-fund', type: 'system', code: 'repair_fund', name: 'Ремонтный фонд', deleted_at: null },
  { id: 'loc-scrap', type: 'system', code: 'scrap', name: 'Утиль', deleted_at: null },
  { id: 'loc-deleted', type: 'workshop', code: 'workshop_9', name: 'Списанный цех', deleted_at: 123 },
];

const NOMENCLATURE: Row[] = [
  { id: 'nom-1', code: 'НМ-0001', name: 'Гильза цилиндра', deleted_at: null },
  { id: 'nom-2', code: 'НМ-0002', name: 'Поршень', deleted_at: null },
  { id: 'nom-3', code: 'НМ-0003', name: 'Удалённая позиция', deleted_at: 456 },
];

// Цепочка: m1 — до включения проверки (отпечатков нет), m2…m6 — цепочка,
// у m4 отпечаток предыдущей записи подменён (единственный разрыв).
const MOVEMENTS: Row[] = [
  movement({
    id: 'm1', performedAt: 1_000, movementType: 'receipt', location: 'loc-default',
    nomenclatureId: 'nom-1', qty: 5, direction: 'in',
  }),
  movement({
    id: 'm2', performedAt: 2_000, movementType: 'repair_in', location: 'loc-ws-01',
    nomenclatureId: 'nom-1', qty: 3, direction: 'in', selfHash: 'hash-m2',
  }),
  movement({
    id: 'm3', performedAt: 3_000, movementType: 'repair_in', location: 'loc-ws-01',
    nomenclatureId: 'nom-2', qty: 2, direction: 'in', prevHash: 'hash-m2', selfHash: 'hash-m3',
  }),
  movement({
    id: 'm4', performedAt: 4_000, movementType: 'assembly_return_in_rework',
    location: 'loc-repair-fund', nomenclatureId: 'nom-1', qty: 4, direction: 'in',
    engineId: 'e1', reason: 'Трещина корпуса', prevHash: 'tampered', selfHash: 'hash-m4',
  }),
  movement({
    id: 'm5', performedAt: 5_000, movementType: 'assembly_return_in_scrap',
    location: 'loc-scrap', nomenclatureId: 'nom-2', qty: 1, direction: 'in',
    engineId: 'e2', reason: 'Брак литья', prevHash: 'hash-m4', selfHash: 'hash-m5',
  }),
  movement({
    id: 'm6', performedAt: 6_000, movementType: 'repair_in', location: 'loc-default',
    nomenclatureId: 'nom-1', qty: 7, direction: 'in', prevHash: 'hash-m5', selfHash: 'hash-m6',
  }),
  movement({
    id: 'm7', performedAt: 7_000, movementType: 'repair_in', location: 'loc-ws-02',
    nomenclatureId: 'nom-1', qty: 6, direction: 'in', prevHash: 'hash-m6', selfHash: 'hash-m7',
  }),
];

function makePort(): proposed_ReportDataPort {
  return portWith(
    {
      engine: [
        entity('e1', 'engine', { engine_number: 'ДВ-0001' }),
        // Двигатель без номера карточки — подпись «(без номера)».
        entity('e2', 'engine', {}),
      ],
    },
    {
      warehouse_locations: LOCATIONS,
      erp_nomenclature: NOMENCLATURE,
      erp_reg_stock_movements: MOVEMENTS,
    },
  );
}

test('целостность журнала: разрыв, доцепочечные записи и счётчики по всему журналу', async () => {
  const result = await buildMovementIntegrity(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'movement_integrity_audit');
  assert.equal(result.columns.length, 9);

  // Счётчики — по всему журналу: 6 записей с отпечатком, из них одна разорвана.
  assert.deepEqual(result.totals, { okHashed: 5, brokenLinks: 1, preChain: 1 });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0]?.status, 'Разрыв цепочки');
  assert.equal(result.rows[0]?.movementId, 'm4');
  assert.equal(result.rows[0]?.prevHash, 'tampered');
  assert.equal(result.rows[0]?.selfHash, 'hash-m4');
  assert.equal(result.rows[0]?.expectedPrev, 'hash-m3');
  assert.equal(result.rows[0]?.movementType, 'Возврат → ремфонд (доработка)');
  // В «Деталях» — полные отпечатки, а не срез.
  assert.ok(String(result.rows[0]?.detail).includes('hash-m3'));
  assert.ok(String(result.rows[0]?.detail).includes('tampered'));
  assert.ok(result.subtitle?.includes('Цепочка нарушена'));
});

test('целостность журнала: фильтры периода и доцепочечных записей', async () => {
  const withPreChain = await buildMovementIntegrity(makePort(), { includePreChain: true });
  assert.equal(withPreChain.ok, true);
  if (!withPreChain.ok) return;
  assert.equal(withPreChain.rows.length, 2);
  const preChain = withPreChain.rows.find((row) => row.movementId === 'm1');
  assert.equal(preChain?.status, 'До включения проверки');
  assert.equal(preChain?.selfHash, '');
  assert.equal(preChain?.detail, 'Запись создана до активации hash-chain');

  // Период отсекает строки, но не счётчики.
  const narrowed = await buildMovementIntegrity(makePort(), { startMs: 5_000 });
  assert.equal(narrowed.ok, true);
  if (!narrowed.ok) return;
  assert.equal(narrowed.rows.length, 0);
  assert.deepEqual(narrowed.totals, { okHashed: 5, brokenLinks: 1, preChain: 1 });

  const brokenInPeriod = await buildMovementIntegrity(makePort(), {
    startMs: 3_500,
    endMs: 4_500,
  });
  assert.equal(brokenInPeriod.ok, true);
  if (brokenInPeriod.ok) assert.equal(brokenInPeriod.rows.length, 1);
});

test('целостность журнала: целая цепочка без разрывов', async () => {
  const intact: Row[] = MOVEMENTS.filter((row) => row.self_hash !== 'hash-m4').map((row) =>
    row.id === 'm5' ? { ...row, prev_hash: 'hash-m3' } : row,
  );
  const port = portWith({}, { erp_reg_stock_movements: intact });
  const result = await buildMovementIntegrity(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.totals?.brokenLinks, 0);
  assert.equal(result.rows.length, 0);
  assert.ok(result.subtitle?.includes('Цепочка цела'));
});

test('выработка цехов: только цеха, агрегация и сортировка по количеству', async () => {
  const result = await buildWorkshopThroughput(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'workshop_throughput');
  assert.equal(result.columns.length, 5);
  assert.deepEqual(result.totals, { totalRepaired: 11, lines: 3 });

  // Склад не цех (m6) и удалённая локация в отчёт не попадают.
  assert.deepEqual(
    result.rows.map((row) => [row.warehouseLabel, row.nomenclatureName, row.qtyRepaired, row.records]),
    [
      ['Цех № 2 — ремонт', 'Гильза цилиндра', 6, 1],
      ['Цех № 1 — разборка', 'Гильза цилиндра', 3, 1],
      ['Цех № 1 — разборка', 'Поршень', 2, 1],
    ],
  );
  // Удалённая номенклатура не подписывается названием.
  assert.equal(result.rows.some((row) => row.nomenclatureName === 'Удалённая позиция'), false);
  assert.ok(result.subtitle?.includes('Цех × деталь: 3'));
});

test('выработка цехов: фильтры и недоступный справочник', async () => {
  const byWorkshop = await buildWorkshopThroughput(makePort(), { warehouseIds: ['loc-ws-01'] });
  assert.equal(byWorkshop.ok, true);
  if (byWorkshop.ok) {
    // Цех № 1 даёт два разреза «цех × номенклатура».
    assert.equal(byWorkshop.rows.length, 2);
    assert.deepEqual(byWorkshop.totals, { totalRepaired: 5, lines: 2 });
    assert.equal(
      byWorkshop.rows.every((row) => row.warehouseLabel === 'Цех № 1 — разборка'),
      true,
    );
  }

  const inPeriod = await buildWorkshopThroughput(makePort(), { startMs: 6_500 });
  assert.equal(inPeriod.ok, true);
  if (inPeriod.ok) {
    assert.equal(inPeriod.rows.length, 1);
    assert.equal(inPeriod.rows[0]?.warehouseLabel, 'Цех № 2 — ремонт');
  }

  const empty = await buildWorkshopThroughput(makePort(), { endMs: 1_500 });
  assert.equal(empty.ok, true);
  if (empty.ok) {
    assert.equal(empty.rows.length, 0);
    assert.equal(empty.subtitle, 'Нет данных по фильтру');
  }

  // Справочник локаций не разрешён адаптером — отчёт называет причину, а не показывает ноль.
  const withoutLocations = portWith({}, {
    erp_nomenclature: NOMENCLATURE,
    erp_reg_stock_movements: MOVEMENTS,
  });
  const unavailable = await buildWorkshopThroughput(withoutLocations, undefined);
  assert.equal(unavailable.ok, true);
  if (!unavailable.ok) return;
  assert.equal(unavailable.rows.length, 0);
  assert.equal(unavailable.subtitle, 'Справочник складов недоступен — цеха не определяются');
  assert.equal(unavailable.footerNotes?.length, 1);
  assert.ok(unavailable.footerNotes?.[0]?.includes('warehouse_locations'));
});

test('возвраты брака: режимы, подписи двигателей и причины', async () => {
  const result = await buildDefectReturns(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'defect_returns_summary');
  assert.equal(result.columns.length, 7);
  assert.deepEqual(result.totals, { totalReturnedQty: 5, returns: 2 });
  assert.deepEqual(
    result.rows.map((row) => [row.modeLabel, row.engineLabel, row.nomenclatureName, row.qty, row.reasons]),
    [
      ['На доработку', 'ДВ-0001', 'Гильза цилиндра', 4, 'Трещина корпуса'],
      ['В утиль', UNKNOWN_ENGINE_NUMBER_LABEL, 'Поршень', 1, 'Брак литья'],
    ],
  );
  // Сноска про источник номера двигателя — всегда.
  assert.ok(result.footerNotes?.some((note) => note.includes('EAV')));
});

test('возвраты брака: фильтры режима и периода', async () => {
  const scrapOnly = await buildDefectReturns(makePort(), { mode: 'scrap' });
  assert.equal(scrapOnly.ok, true);
  if (scrapOnly.ok) {
    assert.equal(scrapOnly.rows.length, 1);
    assert.equal(scrapOnly.rows[0]?.modeLabel, 'В утиль');
  }

  const reworkInPeriod = await buildDefectReturns(makePort(), { mode: 'rework', startMs: 4_500 });
  assert.equal(reworkInPeriod.ok, true);
  if (reworkInPeriod.ok) {
    assert.equal(reworkInPeriod.rows.length, 0);
    assert.equal(reworkInPeriod.subtitle, 'Нет возвратов по фильтру');
  }
});

test('подписи склада: типы движений, локации и предел строк', () => {
  assert.equal(movementTypeLabel('repair_in'), 'Ремонт: приход на склад цеха');
  assert.equal(movementTypeLabel('reversal_receipt'), 'Сторно: Приход');
  assert.equal(movementTypeLabel('reversal_unknown'), HUMAN_LABEL_DASH);
  assert.equal(movementTypeLabel('some_new_server_type'), HUMAN_LABEL_DASH);
  assert.equal(movementTypeLabel(''), HUMAN_LABEL_DASH);

  assert.equal(warehouseLocationLabel('scrap'), 'Утиль');
  assert.equal(warehouseLocationLabel('workshop_3'), 'Цех 3');
  assert.equal(warehouseLocationLabel('workshop_3', 'Сборка'), 'Цех Сборка');
  assert.equal(warehouseLocationLabel('custom-uuid-like-value'), 'custom-uuid-like-value');
  assert.equal(warehouseLocationLabel(''), HUMAN_LABEL_DASH);

  assert.equal(rowLimitNote(REPORT_ROW_LIMIT_DEFAULT - 1, 'журнал движений'), null);
  const note = rowLimitNote(REPORT_ROW_LIMIT_DEFAULT, 'журнал движений');
  assert.ok(note?.includes('журнал движений'));
});
