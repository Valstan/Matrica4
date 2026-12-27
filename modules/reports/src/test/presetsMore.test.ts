import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import buildChildrenRoster from '../reports/childrenRoster.js';
import buildCounterpartiesSummary from '../reports/counterpartiesSummary.js';
import buildPartsCompatibility from '../reports/partsCompatibility.js';

type Row = Record<string, proposed_ReportCellValue>;

function portWith(input: {
  entities?: Record<string, proposed_ReportEntity[]>;
  rows?: Record<string, Row[]>;
}): proposed_ReportDataPort {
  return {
    async listEntities(typeCode) {
      return input.entities?.[typeCode] ?? [];
    },
    async listRows(table) {
      return input.rows?.[table] ?? [];
    },
  };
}

test('children_roster: возраст, родитель, состояние и подарки в этом году', async () => {
  const now = Date.now();
  const year = new Date(now).getFullYear();
  const birthDate = new Date(year - 10, 0, 1).getTime();
  const port = portWith({
    entities: {
      employee: [
        { id: 'e1', typeCode: 'employee', attrs: { full_name: 'Петров Пётр', employment_status: 'working' } },
        { id: 'e2', typeCode: 'employee', attrs: { employment_status: 'fired' } },
        { id: 'e3', typeCode: 'employee', attrs: { employment_status: 'decret', last_name: 'Иванов', first_name: 'Иван' } },
        { id: 'e4', typeCode: 'employee', attrs: { full_name: 'Сидоров Сидор', employment_status: 'working' } },
      ],
    },
    rows: {
      erp_employee_children: [
        {
          id: 'c1',
          employee_id: 'e1',
          full_name: 'Петров Алексей',
          birth_date: birthDate,
          gender: 'male',
          tags_json: JSON.stringify(['svo', 'treatment']),
          deleted_at: null,
        },
        {
          id: 'c2',
          employee_id: 'e2',
          full_name: 'Без даты',
          birth_date: null,
          gender: 'female',
          tags_json: 'не-json',
          deleted_at: null,
        },
        {
          id: 'c3',
          employee_id: 'e3',
          full_name: 'Иванов Иван',
          birth_date: birthDate,
          gender: 'm',
          tags_json: JSON.stringify(['unknown_tag']),
          deleted_at: null,
        },
        {
          id: 'c4',
          employee_id: 'e4',
          full_name: 'Удалённый ребёнок',
          birth_date: birthDate,
          gender: 'male',
          deleted_at: 123,
        },
      ],
      erp_gift_records: [
        { id: 'g1', recipient_child_id: 'c1', given_at: new Date(year, 5, 1).getTime(), deleted_at: null },
        { id: 'g2', recipient_child_id: 'c1', given_at: new Date(year, 6, 1).getTime(), deleted_at: null },
        { id: 'g3', recipient_child_id: 'c1', given_at: new Date(year - 1, 5, 1).getTime(), deleted_at: null },
        { id: 'g4', recipient_child_id: 'c2', given_at: new Date(year, 2, 1).getTime(), deleted_at: null },
        { id: 'g5', recipient_child_id: 'c2', given_at: new Date(year, 3, 1).getTime(), deleted_at: 55 },
      ],
    },
  });

  const result = await buildChildrenRoster(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'children_roster');
  assert.equal(result.rows.length, 3);
  const byName = new Map(result.rows.map((row) => [String(row.fullName), row]));
  const c1 = byName.get('Петров Алексей');
  assert.equal(c1?.parentName, 'Петров Пётр');
  assert.equal(c1?.age, '10');
  assert.equal(c1?.birthDate, birthDate);
  assert.equal(c1?.gender, 'мальчик');
  assert.equal(c1?.tags, 'дети СВО, на лечении');
  assert.equal(c1?.state, 'участвует');
  assert.equal(c1?.giftsThisYear, 2);
  const c2 = byName.get('Без даты');
  assert.equal(c2?.parentName, '(без названия)');
  assert.equal(c2?.age, '');
  assert.equal(c2?.gender, 'девочка');
  assert.equal(c2?.tags, '');
  assert.equal(c2?.state, 'серенький');
  assert.equal(c2?.giftsThisYear, 1);
  const c3 = byName.get('Иванов Иван');
  assert.equal(c3?.parentName, 'Иванов Иван');
  assert.equal(c3?.tags, 'unknown_tag');
  assert.equal(c3?.state, 'серенький');
  assert.deepEqual(result.totals, { children: 3, active: 1, silver: 2, gifted: 2 });

  const silver = await buildChildrenRoster(port, { state: 'silver' });
  assert.equal(silver.ok, true);
  if (!silver.ok) return;
  assert.deepEqual(
    silver.rows.map((row) => row.fullName),
    ['Без даты', 'Иванов Иван'],
  );
  assert.deepEqual(silver.totals, { children: 2, active: 0, silver: 2, gifted: 1 });

  const period = await buildChildrenRoster(port, { startMs: birthDate + 1, endMs: birthDate + 1000 });
  assert.equal(period.ok, true);
  if (!period.ok) return;
  assert.equal(period.rows.length, 0);
});

test('counterparties_summary: период, фильтр, разделы договора и средний прогресс', async () => {
  const port = portWith({
    entities: {
      engine: [
        { id: 'e1', typeCode: 'engine', attrs: { contract_id: 'k1', status_repaired: true, status_storage_received: 'false' } },
        { id: 'e2', typeCode: 'engine', attrs: { contract_id: 'k1', status_repair_started: '1' } },
        { id: 'e3', typeCode: 'engine', attrs: { contract_id: 'k3', status_customer_sent: true } },
      ],
    },
    // Договоры и контрагенты — строгие таблицы v3. Полей `engine_count_total`
    // и `contract_amount_rub` в них нет: объём и сумма берутся из разделов.
    rows: {
      erp_contracts: [
        {
          id: 'k1',
          number: 'Д-1',
          signed_at: 1000,
          customer_id: 'c1',
          sections_json: JSON.stringify({
            primary: {
              number: 'Д-1',
              signedAt: 1000,
              customerId: 'c1',
              engineBrands: [{ qty: 2, unitPrice: 1000 }],
              parts: [{ qty: 1, unitPrice: 500 }],
            },
            addons: [],
          }),
          deleted_at: null,
        },
        { id: 'k2', number: 'Д-2', signed_at: 1500, customer_id: 'c2', sections_json: null, deleted_at: null },
        { id: 'k3', number: 'Д-3', signed_at: 100, customer_id: 'c1', sections_json: null, deleted_at: null },
        { id: 'k4', number: 'Д-4', signed_at: 1200, customer_id: 'cust1', sections_json: null, deleted_at: null },
      ],
      erp_counterparties: [
        { id: 'c1', name: 'ООО Ромашка', inn: '7700000000', deleted_at: null },
        { id: 'c2', name: 'ИП Иванов', inn: '7700000001', deleted_at: null },
        { id: 'cust1', name: 'Заказчик Один', inn: '', deleted_at: null },
      ],
    },
  });

  const result = await buildCounterpartiesSummary(port, { startMs: 900, endMs: 2000 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'counterparties_summary');
  assert.deepEqual(
    result.rows.map((row) => [
      row.counterpartyName,
      row.inn,
      row.contractsCount,
      row.enginesCount,
      row.totalAmountRub,
      row.progressPct,
    ]),
    [
      ['Заказчик Один', '', 1, 0, 0, 0],
      ['ИП Иванов', '7700000001', 1, 0, 0, 0],
      ['ООО Ромашка', '7700000000', 1, 2, 2500, 55],
    ],
  );
  assert.deepEqual(result.totals, {
    counterparties: 3,
    contracts: 3,
    engines: 2,
    totalAmountRub: 2500,
    progressPct: 55,
  });

  const filtered = await buildCounterpartiesSummary(port, { startMs: 900, endMs: 2000, counterpartyIds: ['c1'] });
  assert.equal(filtered.ok, true);
  if (!filtered.ok) return;
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0]?.counterpartyName, 'ООО Ромашка');
  assert.deepEqual(filtered.totals, {
    counterparties: 1,
    contracts: 1,
    engines: 2,
    totalAmountRub: 2500,
    progressPct: 55,
  });
});

test('parts_compatibility: обе ветки, висячие марки, поставщики и фильтры', async () => {
  const port = portWith({
    entities: {
      engine_brand: [{ id: 'b1', typeCode: 'engine_brand', attrs: { name: 'ЯМЗ' } }],
      counterparty: [
        { id: 's1', typeCode: 'counterparty', attrs: { name: 'Поставщик Один' } },
        { id: 's2', typeCode: 'counterparty', attrs: { name: 'Поставщик Два' } },
      ],
      part_engine_brand: [
        { id: 'l1', typeCode: 'part_engine_brand', attrs: { part_id: 'p1', engine_brand_id: 'b1', assembly_unit_number: 'A-1', quantity: 2 } },
        { id: 'l2', typeCode: 'part_engine_brand', attrs: { part_id: 'p1', engine_brand_id: '', quantity: 5 } },
      ],
      part: [
        {
          id: 'p1',
          typeCode: 'part',
          attrs: {
            name: 'Фильтр',
            article: 'F-1',
            supplier_id: 's1',
            engine_brand_ids: ['b1', 'b2'],
            engine_brand_qty_map: { b1: 9, b2: 1 },
            assembly_unit_number: 'P-1',
          },
        },
        {
          id: 'p2',
          typeCode: 'part',
          attrs: {
            name: 'Насос',
            supplier_id: 's2',
            engine_brand_ids: ['b2'],
            engine_brand_qty_map: { b2: 3 },
          },
        },
        {
          id: 'p3',
          typeCode: 'part',
          attrs: {
            name: 'Прокладка',
            shop: 'Свой цех',
            engine_brand_ids: ['b1'],
            engine_brand_qty_map: { b1: 4 },
          },
        },
      ],
    },
  });

  const result = await buildPartsCompatibility(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'parts_compatibility');
  assert.equal(result.rows.length, 4);
  assert.deepEqual(result.totals, { parts: 3, brands: 2, totalQty: 10 });
  const byKey = new Map(
    result.rows.map((row) => [
      `${String(row.engineBrand)}|${String(row.partName)}|${String(row.assemblyUnitNumber)}`,
      row,
    ]),
  );
  const linked = byKey.get('ЯМЗ|Фильтр|A-1');
  assert.equal(linked?.article, 'F-1');
  assert.equal(linked?.qtyPerEngine, 2);
  assert.equal(linked?.supplierName, 'Поставщик Один');
  const partFallbackBrand = byKey.get('(без названия)|Фильтр|P-1');
  assert.equal(partFallbackBrand?.qtyPerEngine, 1);
  const pump = byKey.get('(без названия)|Насос|');
  assert.equal(pump?.qtyPerEngine, 3);
  assert.equal(pump?.supplierName, 'Поставщик Два');
  const gasket = byKey.get('ЯМЗ|Прокладка|');
  assert.equal(gasket?.qtyPerEngine, 4);
  assert.equal(gasket?.supplierName, 'Свой цех');

  const byBrand = await buildPartsCompatibility(port, { brandIds: ['b2'] });
  assert.equal(byBrand.ok, true);
  if (!byBrand.ok) return;
  assert.deepEqual(byBrand.rows.map((row) => [row.partName, row.qtyPerEngine]), [
    ['Насос', 3],
    ['Фильтр', 1],
  ]);
  assert.deepEqual(byBrand.totals, { parts: 2, brands: 1, totalQty: 4 });

  const bySupplier = await buildPartsCompatibility(port, { supplierIds: ['s1'] });
  assert.equal(bySupplier.ok, true);
  if (!bySupplier.ok) return;
  assert.equal(bySupplier.rows.length, 2);
  assert.deepEqual(bySupplier.totals, { parts: 1, brands: 2, totalQty: 3 });
});
