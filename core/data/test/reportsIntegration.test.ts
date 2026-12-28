import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { proposed_ReportDataPort, proposed_ReportResult } from '@matrica4/contract';
import { createPostgresReportDataPort, createSqliteReportDataPort, type PostgresQueryExecutor } from '../src/index.js';
import buildEmployeesRoster from '../../../modules/reports/dist/reports/employeesRoster.js';
import buildProductsCatalog from '../../../modules/reports/dist/reports/productsCatalog.js';
import buildOrganizationStructure from '../../../modules/reports/dist/reports/organizationStructure.js';
import buildToolsInventory from '../../../modules/reports/dist/reports/toolsInventory.js';
import buildServicesPricelist from '../../../modules/reports/dist/reports/servicesPricelist.js';
import buildChildrenRoster from '../../../modules/reports/dist/reports/childrenRoster.js';
import buildPartsCompatibility from '../../../modules/reports/dist/reports/partsCompatibility.js';
import buildCounterpartiesSummary from '../../../modules/reports/dist/reports/counterpartiesSummary.js';
import buildContractsFinance from '../../../modules/reports/dist/reports/contractsFinance.js';
import buildContractsDeadlines from '../../../modules/reports/dist/reports/contractsDeadlines.js';
import buildContractsRequisites from '../../../modules/reports/dist/reports/contractsRequisites.js';
import buildContractsPayments from '../../../modules/reports/dist/reports/contractsPayments.js';
import buildEngineFlowByCounterparty from '../../../modules/reports/dist/reports/engineFlowByCounterparty.js';
import buildWorkshopThroughput from '../../../modules/reports/dist/reports/workshopThroughput.js';
import buildDefectReturnsSummary from '../../../modules/reports/dist/reports/defectReturnsSummary.js';
import buildMovementIntegrityAudit from '../../../modules/reports/dist/reports/movementIntegrityAudit.js';
import buildPartMovementJournal from '../../../modules/reports/dist/reports/partMovementJournal.js';
import buildStockPathAudit from '../../../modules/reports/dist/reports/warehouseStockPathAudit.js';

/**
 * Интеграция варианта A: один и тот же билдер модуля отчётов исполняется над
 * SQLite-адаптером и над PG-адаптером и даёт одинаковый результат (без
 * `generatedAt`). Проверяется на собранном `modules/reports/dist` (CI: build → test).
 */

const TYPE_CODES = [
  'employee',
  'product',
  'department',
  'tool',
  'part',
  'service',
  'counterparty',
  'customer',
  'contract',
  'engine',
  'part_engine_brand',
  'engine_brand',
] as const;

const EAV_ROWS: Array<Record<string, unknown>> = [
  { entity_id: 'e-1', type_code: 'employee', attr_code: 'name', value_json: JSON.stringify('Иванов Иван') },
  { entity_id: 'e-1', type_code: 'employee', attr_code: 'employment_status', value_json: JSON.stringify('working') },
  { entity_id: 'e-1', type_code: 'employee', attr_code: 'department_id', value_json: JSON.stringify('d-1') },
  { entity_id: 'e-2', type_code: 'employee', attr_code: 'name', value_json: JSON.stringify('Петров Пётр') },
  { entity_id: 'e-2', type_code: 'employee', attr_code: 'employment_status', value_json: JSON.stringify('fired') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'name', value_json: JSON.stringify('Антифриз') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'article', value_json: JSON.stringify('A-050') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'unit', value_json: JSON.stringify('л') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'price', value_json: JSON.stringify(1200.5) },
  { entity_id: 'p-2', type_code: 'product', attr_code: 'name', value_json: JSON.stringify('Фильтр') },
  { entity_id: 'p-2', type_code: 'product', attr_code: 'price', value_json: JSON.stringify(450) },
  { entity_id: 'd-1', type_code: 'department', attr_code: 'name', value_json: JSON.stringify('Офис') },
  { entity_id: 'd-1', type_code: 'department', attr_code: 'code', value_json: JSON.stringify('D-1') },
  { entity_id: 't-1', type_code: 'tool', attr_code: 'name', value_json: JSON.stringify('Ключ') },
  { entity_id: 't-1', type_code: 'tool', attr_code: 'tool_number', value_json: JSON.stringify('T-1') },
  { entity_id: 't-1', type_code: 'tool', attr_code: 'department_id', value_json: JSON.stringify('d-1') },
  { entity_id: 't-1', type_code: 'tool', attr_code: 'received_at', value_json: JSON.stringify(1000) },
  { entity_id: 'part-1', type_code: 'part', attr_code: 'name', value_json: JSON.stringify('Фильтр') },
  { entity_id: 'part-1', type_code: 'part', attr_code: 'article', value_json: JSON.stringify('F-1') },
  { entity_id: 'part-1', type_code: 'part', attr_code: 'supplier_id', value_json: JSON.stringify('cp-1') },
  { entity_id: 's-1', type_code: 'service', attr_code: 'name', value_json: JSON.stringify('Замена масла') },
  { entity_id: 's-1', type_code: 'service', attr_code: 'unit', value_json: JSON.stringify('л') },
  { entity_id: 's-1', type_code: 'service', attr_code: 'price', value_json: JSON.stringify(500) },
  { entity_id: 's-1', type_code: 'service', attr_code: 'part_ids', value_json: JSON.stringify(['part-1']) },
  { entity_id: 'cp-1', type_code: 'counterparty', attr_code: 'name', value_json: JSON.stringify('ООО Ромашка') },
  { entity_id: 'cp-1', type_code: 'counterparty', attr_code: 'inn', value_json: JSON.stringify('7700000000') },
  {
    entity_id: 'c-1',
    type_code: 'contract',
    attr_code: 'contract_sections',
    value_json: JSON.stringify({
      primary: {
        number: 'Д-1',
        signedAt: 1000,
        customerId: 'cp-1',
        engineBrands: [{ qty: 1, unitPrice: 1000 }],
        parts: [],
      },
      addons: [],
    }),
  },
  { entity_id: 'eng-1', type_code: 'engine', attr_code: 'contract_id', value_json: JSON.stringify('c-1') },
  { entity_id: 'eng-1', type_code: 'engine', attr_code: 'status_repaired', value_json: JSON.stringify(true) },
  { entity_id: 'b-1', type_code: 'engine_brand', attr_code: 'name', value_json: JSON.stringify('ЯМЗ') },
  { entity_id: 'link-1', type_code: 'part_engine_brand', attr_code: 'part_id', value_json: JSON.stringify('part-1') },
  { entity_id: 'link-1', type_code: 'part_engine_brand', attr_code: 'engine_brand_id', value_json: JSON.stringify('b-1') },
  { entity_id: 'link-1', type_code: 'part_engine_brand', attr_code: 'assembly_unit_number', value_json: JSON.stringify('A-1') },
  { entity_id: 'link-1', type_code: 'part_engine_brand', attr_code: 'quantity', value_json: JSON.stringify(2) },
];

const CHILDREN = [
  {
    id: 'ch-1',
    employee_id: 'e-1',
    full_name: 'Иванов Пётр',
    birth_date: new Date(2020, 0, 1).getTime(),
    gender: 'male',
    tags_json: JSON.stringify(['svo']),
    deleted_at: null,
  },
];

const GIFTS = [
  { id: 'gift-1', recipient_child_id: 'ch-1', given_at: 1000, deleted_at: null },
];

const WORKSHOPS = [
  { id: 'w-1', code: 'W-1', name: 'Цех 1', is_active: 1, display_order: 1, deleted_at: null },
];

// Строгие таблицы договоров, контрагентов и платежей (форма v3: 0084 + 0104).
const CONTRACTS = [
  {
    id: 'c-1',
    number: 'Д-1',
    internal_number: 'ВН-1',
    signed_at: 1000,
    due_at: null,
    customer_id: 'cp-1',
    goz_igk: 'ИГК-1',
    goz_separate_account_number: '',
    sections_json: JSON.stringify({
      primary: {
        number: 'Д-1',
        signedAt: 1000,
        customerId: 'cp-1',
        engineBrands: [{ qty: 1, unitPrice: 1000 }],
        parts: [],
      },
      addons: [],
    }),
    deleted_at: null,
  },
];

const COUNTERPARTIES = [
  { id: 'cp-1', name: 'ООО Ромашка', inn: '7700000000', deleted_at: null },
];

const PAYMENT_SLOTS = [
  {
    id: 's-1',
    contract_id: 'c-1',
    section_key: 'primary',
    engine_brand_id: 'b-1',
    engine_id: null,
    contract_price_kop: 100000,
    deleted_at: null,
  },
];

const PAYMENTS = [
  {
    id: 'p-1',
    slot_id: 's-1',
    date: '2026-01-10',
    amount_kop: 50000,
    kind: 'advance',
    note: '',
    countdown_start: 1,
    deleted_at: null,
  },
];

const STRICT_TABLES = [
  'erp_contracts',
  'erp_counterparties',
  'erp_contract_payment_slots',
  'erp_contract_payments',
];

// Склад (форма v3): справочник локаций, номенклатура со спекой, журнал движений
// и остатки. `nom-1` — зеркало карточки детали `part-1`, поэтому остаток по
// номенклатуре и остаток по карточке на одном складе дают двойной учёт.
const WAREHOUSE_LOCATIONS = [
  { id: 'loc-1', type: 'workshop', code: 'workshop_1', name: 'Цех 1', deleted_at: null },
  { id: 'loc-2', type: 'system', code: 'default', name: 'Основной склад', deleted_at: null },
];

const NOMENCLATURE = [
  {
    id: 'nom-1',
    code: 'НМ-1',
    name: 'Гильза',
    spec_json: JSON.stringify({ source: 'part', partId: 'part-1' }),
    deleted_at: null,
  },
  { id: 'nom-2', code: 'НМ-2', name: 'Поршень', spec_json: null, deleted_at: null },
];

const STOCK_MOVEMENTS = [
  {
    id: 'm-1',
    nomenclature_id: 'nom-1',
    warehouse_location_id: 'loc-2',
    document_header_id: null,
    movement_type: 'receipt',
    qty: 5,
    direction: 'in',
    engine_id: null,
    counterparty_id: null,
    reason: null,
    performed_at: 1000,
    performed_by: 'local',
    prev_hash: null,
    self_hash: null,
    created_at: 1000,
  },
  {
    id: 'm-2',
    nomenclature_id: 'nom-1',
    warehouse_location_id: 'loc-1',
    document_header_id: null,
    movement_type: 'repair_in',
    qty: 3,
    direction: 'in',
    engine_id: 'eng-1',
    counterparty_id: null,
    reason: null,
    performed_at: 2000,
    performed_by: 'local',
    prev_hash: null,
    self_hash: 'h-2',
    created_at: 2000,
  },
  {
    id: 'm-3',
    nomenclature_id: 'nom-2',
    warehouse_location_id: 'loc-1',
    document_header_id: null,
    movement_type: 'assembly_return_in_scrap',
    qty: 1,
    direction: 'in',
    engine_id: 'eng-1',
    counterparty_id: null,
    reason: 'Брак',
    performed_at: 3000,
    performed_by: 'local',
    prev_hash: 'h-2',
    self_hash: 'h-3',
    created_at: 3000,
  },
];

const STOCK_BALANCES = [
  {
    id: 'b-1',
    nomenclature_id: 'nom-1',
    part_card_id: null,
    warehouse_location_id: 'loc-2',
    qty: 10,
    reserved_qty: 2,
    updated_at: 1,
  },
  {
    id: 'b-2',
    nomenclature_id: null,
    part_card_id: 'part-1',
    warehouse_location_id: 'loc-2',
    qty: 7,
    reserved_qty: 0,
    updated_at: 1,
  },
];

const WAREHOUSE_TABLES = [
  'warehouse_locations',
  'erp_nomenclature',
  'erp_reg_stock_movements',
  'erp_reg_stock_balance',
];

function makeSqlitePort(): { port: proposed_ReportDataPort; close: () => void } {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE entity_types (id TEXT PRIMARY KEY, code TEXT, name TEXT, deleted_at INTEGER);
    CREATE TABLE entities (id TEXT PRIMARY KEY, type_id TEXT, created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);
    CREATE TABLE attribute_defs (id TEXT PRIMARY KEY, entity_type_id TEXT, code TEXT, deleted_at INTEGER);
    CREATE TABLE attribute_values (id TEXT PRIMARY KEY, entity_id TEXT, attribute_def_id TEXT, value_json TEXT, deleted_at INTEGER);
    CREATE TABLE directory_workshops (id TEXT PRIMARY KEY, code TEXT, name TEXT, is_active INTEGER, display_order INTEGER, deleted_at INTEGER);
    CREATE TABLE erp_employee_children (id TEXT PRIMARY KEY, employee_id TEXT, full_name TEXT, birth_date INTEGER, gender TEXT, tags_json TEXT, deleted_at INTEGER);
    CREATE TABLE erp_gift_records (id TEXT PRIMARY KEY, recipient_child_id TEXT, given_at INTEGER, deleted_at INTEGER);
    CREATE TABLE erp_counterparties (
      id TEXT PRIMARY KEY, name TEXT, short_name TEXT, inn TEXT, kpp TEXT,
      address TEXT, email TEXT, phone TEXT, engine_kind TEXT, deleted_at INTEGER
    );
    CREATE TABLE erp_contracts (
      id TEXT PRIMARY KEY, number TEXT, internal_number TEXT, goz_name TEXT, goz_igk TEXT,
      goz_separate_account_number TEXT, goz_separate_account_bank TEXT, goz_separate_account TEXT,
      signed_at INTEGER, due_at INTEGER, customer_id TEXT, comment TEXT,
      sections_json TEXT, execution_parts_json TEXT, payments_json TEXT, deleted_at INTEGER
    );
    CREATE TABLE erp_contract_payment_slots (
      id TEXT PRIMARY KEY, contract_id TEXT, section_key TEXT, engine_brand_id TEXT,
      engine_id TEXT, contract_price_kop INTEGER, deleted_at INTEGER
    );
    CREATE TABLE erp_contract_payments (
      id TEXT PRIMARY KEY, slot_id TEXT, date TEXT, amount_kop INTEGER,
      kind TEXT, note TEXT, countdown_start INTEGER, deleted_at INTEGER
    );
    CREATE TABLE warehouse_locations (
      id TEXT PRIMARY KEY, type TEXT, code TEXT, name TEXT, deleted_at INTEGER
    );
    CREATE TABLE erp_nomenclature (
      id TEXT PRIMARY KEY, code TEXT, name TEXT, spec_json TEXT, deleted_at INTEGER
    );
    CREATE TABLE erp_reg_stock_movements (
      id TEXT PRIMARY KEY, nomenclature_id TEXT, warehouse_location_id TEXT,
      document_header_id TEXT, movement_type TEXT, qty INTEGER, direction TEXT,
      engine_id TEXT, counterparty_id TEXT, reason TEXT, performed_at INTEGER,
      performed_by TEXT, prev_hash TEXT, self_hash TEXT, created_at INTEGER
    );
    CREATE TABLE erp_reg_stock_balance (
      id TEXT PRIMARY KEY, nomenclature_id TEXT, part_card_id TEXT,
      warehouse_location_id TEXT, qty INTEGER, reserved_qty INTEGER, updated_at INTEGER
    );
  `);
  const entitiesByType: Record<string, string[]> = {
    employee: ['e-1', 'e-2'],
    product: ['p-1', 'p-2'],
    department: ['d-1'],
    tool: ['t-1'],
    part: ['part-1'],
    service: ['s-1'],
    counterparty: ['cp-1'],
    contract: ['c-1'],
    engine: ['eng-1'],
    part_engine_brand: ['link-1'],
    engine_brand: ['b-1'],
  };
  for (const typeCode of TYPE_CODES) {
    const typeId = `t-${typeCode}`;
    db.prepare('INSERT INTO entity_types VALUES (?, ?, ?, NULL)').run(typeId, typeCode, typeCode);
    for (const entityId of entitiesByType[typeCode] ?? []) {
      db.prepare('INSERT INTO entities VALUES (?, ?, 1, 1, NULL)').run(entityId, typeId);
    }
  }
  const defIdByCode: Record<string, string> = {};
  for (const row of EAV_ROWS) {
    const key = `${String(row.type_code)}:${String(row.attr_code)}`;
    if (defIdByCode[key]) continue;
    const defId = `def-${key}`;
    defIdByCode[key] = defId;
    db.prepare('INSERT INTO attribute_defs VALUES (?, ?, ?, NULL)').run(
      defId, `t-${String(row.type_code)}`, String(row.attr_code),
    );
  }
  for (const [index, row] of EAV_ROWS.entries()) {
    const defId = defIdByCode[`${String(row.type_code)}:${String(row.attr_code)}`];
    db.prepare('INSERT INTO attribute_values VALUES (?, ?, ?, ?, NULL)').run(
      `v-${index}`, String(row.entity_id), String(defId), String(row.value_json),
    );
  }
  for (const workshop of WORKSHOPS) {
    db.prepare('INSERT INTO directory_workshops VALUES (?, ?, ?, ?, ?, ?)').run(
      workshop.id, workshop.code, workshop.name, workshop.is_active, workshop.display_order, workshop.deleted_at,
    );
  }
  const allowedTables = [
    'directory_workshops',
    'erp_employee_children',
    'erp_gift_records',
    ...STRICT_TABLES,
    ...WAREHOUSE_TABLES,
  ];
  for (const location of WAREHOUSE_LOCATIONS) {
    db.prepare('INSERT INTO warehouse_locations VALUES (?, ?, ?, ?, ?)').run(
      location.id, location.type, location.code, location.name, location.deleted_at,
    );
  }
  for (const item of NOMENCLATURE) {
    db.prepare('INSERT INTO erp_nomenclature VALUES (?, ?, ?, ?, ?)').run(
      item.id, item.code, item.name, item.spec_json, item.deleted_at,
    );
  }
  for (const movement of STOCK_MOVEMENTS) {
    db.prepare(
      `INSERT INTO erp_reg_stock_movements VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      movement.id, movement.nomenclature_id, movement.warehouse_location_id,
      movement.document_header_id, movement.movement_type, movement.qty, movement.direction,
      movement.engine_id, movement.counterparty_id, movement.reason, movement.performed_at,
      movement.performed_by, movement.prev_hash, movement.self_hash, movement.created_at,
    );
  }
  for (const balance of STOCK_BALANCES) {
    db.prepare('INSERT INTO erp_reg_stock_balance VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      balance.id, balance.nomenclature_id, balance.part_card_id, balance.warehouse_location_id,
      balance.qty, balance.reserved_qty, balance.updated_at,
    );
  }
  for (const counterparty of COUNTERPARTIES) {
    db.prepare(
      'INSERT INTO erp_counterparties (id, name, short_name, inn, kpp, address, email, phone, engine_kind, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      counterparty.id,
      counterparty.name,
      null,
      counterparty.inn,
      null,
      null,
      null,
      null,
      null,
      counterparty.deleted_at,
    );
  }
  for (const contract of CONTRACTS) {
    db.prepare(
      `INSERT INTO erp_contracts (
        id, number, internal_number, goz_name, goz_igk,
        goz_separate_account_number, goz_separate_account_bank, goz_separate_account,
        signed_at, due_at, customer_id, comment,
        sections_json, execution_parts_json, payments_json, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      contract.id,
      contract.number,
      contract.internal_number,
      null,
      contract.goz_igk,
      contract.goz_separate_account_number,
      null,
      null,
      contract.signed_at,
      contract.due_at,
      contract.customer_id,
      null,
      contract.sections_json,
      null,
      null,
      contract.deleted_at,
    );
  }
  for (const slot of PAYMENT_SLOTS) {
    db.prepare(
      `INSERT INTO erp_contract_payment_slots (
        id, contract_id, section_key, engine_brand_id, engine_id, contract_price_kop, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      slot.id,
      slot.contract_id,
      slot.section_key,
      slot.engine_brand_id,
      slot.engine_id,
      slot.contract_price_kop,
      slot.deleted_at,
    );
  }
  for (const payment of PAYMENTS) {
    db.prepare(
      `INSERT INTO erp_contract_payments (
        id, slot_id, date, amount_kop, kind, note, countdown_start, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      payment.id,
      payment.slot_id,
      payment.date,
      payment.amount_kop,
      payment.kind,
      payment.note,
      payment.countdown_start,
      payment.deleted_at,
    );
  }

  for (const child of CHILDREN) {
    db.prepare('INSERT INTO erp_employee_children VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      child.id, child.employee_id, child.full_name, child.birth_date, child.gender, child.tags_json, child.deleted_at,
    );
  }
  for (const gift of GIFTS) {
    db.prepare('INSERT INTO erp_gift_records VALUES (?, ?, ?, ?)').run(
      gift.id, gift.recipient_child_id, gift.given_at, gift.deleted_at,
    );
  }
  return {
    port: createSqliteReportDataPort({
      database: db,
      allowedEntityTypes: TYPE_CODES,
      allowedTables,
    }),
    close: () => db.close(),
  };
}

function makePgPort(): proposed_ReportDataPort {
  const query: PostgresQueryExecutor = async (sql, params) => {
    if (sql.includes('et.code = $1')) {
      return { rows: EAV_ROWS.filter((row) => row.type_code === params[0]) };
    }
    if (sql.includes('FROM "directory_workshops"')) {
      return { rows: WORKSHOPS };
    }
    if (sql.includes('FROM "erp_employee_children"')) {
      return { rows: CHILDREN };
    }
    if (sql.includes('FROM "erp_gift_records"')) {
      return { rows: GIFTS };
    }
    if (sql.includes('FROM "erp_contracts"')) {
      return { rows: CONTRACTS };
    }
    if (sql.includes('FROM "erp_counterparties"')) {
      return { rows: COUNTERPARTIES };
    }
    if (sql.includes('FROM "erp_contract_payment_slots"')) {
      return { rows: PAYMENT_SLOTS };
    }
    if (sql.includes('FROM "erp_contract_payments"')) {
      return { rows: PAYMENTS };
    }
    if (sql.includes('FROM "warehouse_locations"')) {
      return { rows: WAREHOUSE_LOCATIONS };
    }
    if (sql.includes('FROM "erp_nomenclature"')) {
      return { rows: NOMENCLATURE };
    }
    if (sql.includes('FROM "erp_reg_stock_movements"')) {
      return { rows: STOCK_MOVEMENTS };
    }
    if (sql.includes('FROM "erp_reg_stock_balance"')) {
      return { rows: STOCK_BALANCES };
    }
    throw new Error(`неожиданный SQL: ${sql}`);
  };
  return createPostgresReportDataPort({
    query,
    allowedEntityTypes: TYPE_CODES,
    allowedTables: [
      'directory_workshops',
      'erp_employee_children',
      'erp_gift_records',
      ...STRICT_TABLES,
      ...WAREHOUSE_TABLES,
    ],
  });
}

function withoutTimestamp(result: proposed_ReportResult): unknown {
  if (!result.ok) return result;
  const copy: Record<string, unknown> = { ...result };
  delete copy.generatedAt;
  return copy;
}

describe('вариант A: один билдер поверх SQLite и PostgreSQL', () => {
  it('все отчёты модуля дают одинаковый результат на обоих адаптерах', async () => {
    const sqlite = makeSqlitePort();
    try {
      const pg = makePgPort();
      const cases = [
        [buildEmployeesRoster, { employmentStatus: 'работает' }],
        [buildProductsCatalog, undefined],
        [buildOrganizationStructure, { structureKind: 'all', includeInactive: true }],
        [buildToolsInventory, { status: 'all' }],
        [buildServicesPricelist, { onlyLinkedParts: true }],
        [buildChildrenRoster, { state: 'all' }],
        [buildPartsCompatibility, undefined],
        [buildCounterpartiesSummary, { startMs: 500, endMs: 5000 }],
        [buildContractsFinance, { startMs: 500, endMs: 5000 }],
        [buildContractsDeadlines, { startMs: 500, endMs: 5000 }],
        [buildContractsRequisites, { startMs: 500, endMs: 5000 }],
        [buildContractsPayments, undefined],
        [buildEngineFlowByCounterparty, undefined],
        [buildWorkshopThroughput, undefined],
        [buildDefectReturnsSummary, undefined],
        [buildMovementIntegrityAudit, { includePreChain: true }],
        [buildPartMovementJournal, undefined],
        [buildStockPathAudit, undefined],
      ] as const;
      for (const [build, filters] of cases) {
        const fromSqlite = await build(sqlite.port, filters);
        const fromPg = await build(pg, filters);
        expect(fromSqlite.ok).toBe(true);
        expect(withoutTimestamp(fromPg)).toEqual(withoutTimestamp(fromSqlite));
      }

      // Паритет не должен быть пустым: на этих данных аудит обязан увидеть
      // двойной учёт `part-1` на основном складе (8 по номенклатуре, 7 по карточке).
      const audit = await buildStockPathAudit(sqlite.port, undefined);
      expect(audit.ok).toBe(true);
      if (audit.ok) {
        expect(audit.totals).toEqual({ dualPathRows: 1, nomOnlyRows: 0, partOnlyRows: 0 });
        expect(audit.rows[0]?.nomenclatureQty).toBe(8);
        expect(audit.rows[0]?.partCardQty).toBe(7);
      }
    } finally {
      sqlite.close();
    }
  });
});
