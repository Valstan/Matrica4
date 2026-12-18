import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { proposed_ReportDataPort, proposed_ReportResult } from '@matrica4/contract';
import { createPostgresReportDataPort, createSqliteReportDataPort, type PostgresQueryExecutor } from '../src/index.js';
import buildEmployeesRoster from '../../../modules/reports/dist/reports/employeesRoster.js';
import buildProductsCatalog from '../../../modules/reports/dist/reports/productsCatalog.js';
import buildOrganizationStructure from '../../../modules/reports/dist/reports/organizationStructure.js';
import buildToolsInventory from '../../../modules/reports/dist/reports/toolsInventory.js';
import buildServicesPricelist from '../../../modules/reports/dist/reports/servicesPricelist.js';

/**
 * Интеграция варианта A: один и тот же билдер модуля отчётов исполняется над
 * SQLite-адаптером и над PG-адаптером и даёт одинаковый результат (без
 * `generatedAt`). Проверяется на собранном `modules/reports/dist` (CI: build → test).
 */

const TYPE_CODES = ['employee', 'product', 'department', 'tool', 'part', 'service'] as const;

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
  { entity_id: 's-1', type_code: 'service', attr_code: 'name', value_json: JSON.stringify('Замена масла') },
  { entity_id: 's-1', type_code: 'service', attr_code: 'unit', value_json: JSON.stringify('л') },
  { entity_id: 's-1', type_code: 'service', attr_code: 'price', value_json: JSON.stringify(500) },
  { entity_id: 's-1', type_code: 'service', attr_code: 'part_ids', value_json: JSON.stringify(['part-1']) },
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
  `);
  const entitiesByType: Record<string, string[]> = {
    employee: ['e-1', 'e-2'],
    product: ['p-1', 'p-2'],
    department: ['d-1'],
    tool: ['t-1'],
    part: ['part-1'],
    service: ['s-1'],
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
  return {
    port: createSqliteReportDataPort({
      database: db,
      allowedEntityTypes: TYPE_CODES,
      allowedTables: ['directory_workshops'],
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
    throw new Error(`неожиданный SQL: ${sql}`);
  };
  return createPostgresReportDataPort({
    query,
    allowedEntityTypes: TYPE_CODES,
    allowedTables: ['directory_workshops'],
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
