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
  const allowedTables = ['directory_workshops', 'erp_employee_children', 'erp_gift_records'];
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
    throw new Error(`неожиданный SQL: ${sql}`);
  };
  return createPostgresReportDataPort({
    query,
    allowedEntityTypes: TYPE_CODES,
    allowedTables: ['directory_workshops', 'erp_employee_children', 'erp_gift_records'],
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
      ] as const;
      for (const [build, filters] of cases) {
        const fromSqlite = await build(sqlite.port, filters);
        const fromPg = await build(pg, filters);
        expect(fromSqlite.ok).toBe(true);
        expect(withoutTimestamp(fromPg)).toEqual(withoutTimestamp(fromSqlite));
      }
    } finally {
      sqlite.close();
    }
  });
});
