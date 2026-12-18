import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { proposed_ReportDataPort, proposed_ReportResult } from '@matrica4/contract';
import { createPostgresReportDataPort, createSqliteReportDataPort, type PostgresQueryExecutor } from '../src/index.js';
import buildEmployeesRoster from '../../../modules/reports/dist/reports/employeesRoster.js';
import buildProductsCatalog from '../../../modules/reports/dist/reports/productsCatalog.js';

/**
 * Интеграция варианта A: один и тот же билдер модуля отчётов исполняется над
 * SQLite-адаптером и над PG-адаптером и даёт одинаковый результат (без
 * `generatedAt`). Проверяется на собранном `modules/reports/dist` (CI: build → test).
 */

const EAV_ROWS: Array<Record<string, unknown>> = [
  { entity_id: 'e-1', type_code: 'employee', attr_code: 'name', value_json: JSON.stringify('Иванов Иван') },
  { entity_id: 'e-1', type_code: 'employee', attr_code: 'employment_status', value_json: JSON.stringify('working') },
  { entity_id: 'e-2', type_code: 'employee', attr_code: 'name', value_json: JSON.stringify('Петров Пётр') },
  { entity_id: 'e-2', type_code: 'employee', attr_code: 'employment_status', value_json: JSON.stringify('fired') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'name', value_json: JSON.stringify('Антифриз') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'article', value_json: JSON.stringify('A-050') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'unit', value_json: JSON.stringify('л') },
  { entity_id: 'p-1', type_code: 'product', attr_code: 'price', value_json: JSON.stringify(1200.5) },
  { entity_id: 'p-2', type_code: 'product', attr_code: 'name', value_json: JSON.stringify('Фильтр') },
  { entity_id: 'p-2', type_code: 'product', attr_code: 'price', value_json: JSON.stringify(450) },
];

function makeSqlitePort(): { port: proposed_ReportDataPort; close: () => void } {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE entity_types (id TEXT PRIMARY KEY, code TEXT, name TEXT, deleted_at INTEGER);
    CREATE TABLE entities (id TEXT PRIMARY KEY, type_id TEXT, created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);
    CREATE TABLE attribute_defs (id TEXT PRIMARY KEY, entity_type_id TEXT, code TEXT, deleted_at INTEGER);
    CREATE TABLE attribute_values (id TEXT PRIMARY KEY, entity_id TEXT, attribute_def_id TEXT, value_json TEXT, deleted_at INTEGER);
  `);
  db.prepare("INSERT INTO entity_types VALUES ('t-emp', 'employee', 'Сотрудник', NULL)").run();
  db.prepare("INSERT INTO entity_types VALUES ('t-prod', 'product', 'Товар', NULL)").run();
  db.prepare("INSERT INTO entities VALUES ('e-1', 't-emp', 1, 1, NULL)").run();
  db.prepare("INSERT INTO entities VALUES ('e-2', 't-emp', 1, 1, NULL)").run();
  db.prepare("INSERT INTO entities VALUES ('p-1', 't-prod', 1, 1, NULL)").run();
  db.prepare("INSERT INTO entities VALUES ('p-2', 't-prod', 1, 1, NULL)").run();
  const defs: Array<{ id: string; typeId: string; code: string }> = [
    { id: 'name-emp', typeId: 't-emp', code: 'name' },
    { id: 'status', typeId: 't-emp', code: 'employment_status' },
    { id: 'name-prod', typeId: 't-prod', code: 'name' },
    { id: 'article', typeId: 't-prod', code: 'article' },
    { id: 'unit', typeId: 't-prod', code: 'unit' },
    { id: 'price', typeId: 't-prod', code: 'price' },
  ];
  for (const def of defs) {
    db.prepare('INSERT INTO attribute_defs VALUES (?, ?, ?, NULL)').run(def.id, def.typeId, def.code);
  }
  const defIdByCode: Record<string, string> = {
    'employee:name': 'name-emp',
    'employee:employment_status': 'status',
    'product:name': 'name-prod',
    'product:article': 'article',
    'product:unit': 'unit',
    'product:price': 'price',
  };
  for (const [index, row] of EAV_ROWS.entries()) {
    const defId = defIdByCode[`${String(row.type_code)}:${String(row.attr_code)}`];
    db.prepare('INSERT INTO attribute_values VALUES (?, ?, ?, ?, NULL)').run(
      `v-${index}`, String(row.entity_id), String(defId), String(row.value_json),
    );
  }
  return {
    port: createSqliteReportDataPort({ database: db, allowedEntityTypes: ['employee', 'product'] }),
    close: () => db.close(),
  };
}

function makePgPort(): proposed_ReportDataPort {
  const query: PostgresQueryExecutor = async (sql, params) => {
    if (sql.includes('et.code = $1')) {
      return { rows: EAV_ROWS.filter((row) => row.type_code === params[0]) };
    }
    throw new Error(`неожиданный SQL: ${sql}`);
  };
  return createPostgresReportDataPort({
    query,
    allowedEntityTypes: ['employee', 'product'],
  });
}

function withoutTimestamp(result: proposed_ReportResult): unknown {
  if (!result.ok) return result;
  const copy: Record<string, unknown> = { ...result };
  delete copy.generatedAt;
  return copy;
}

describe('вариант A: один билдер поверх SQLite и PostgreSQL', () => {
  it('employees_roster и products_catalog дают одинаковый результат на обоих адаптерах', async () => {
    const sqlite = makeSqlitePort();
    try {
      const pg = makePgPort();
      for (const build of [buildEmployeesRoster, buildProductsCatalog]) {
        const filters = { employmentStatus: 'работает' };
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
