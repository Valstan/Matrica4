import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { proposed_ReportEntity } from '@matrica4/contract';
import {
  createPostgresReportDataPort,
  createSqliteReportDataPort,
  parseAttributeValue,
  toCellValue,
  type PostgresQueryExecutor,
} from '../src/index.js';

/**
 * Общие фикстуры v3-схемы для обоих адаптеров: SQLite гоняется на встроенном
 * `node:sqlite`, PostgreSQL — через подменённый исполнитель, проверяющий SQL и
 * эквивалентность проекции.
 */

const TYPES = ['employee', 'product'];
const ENTITIES = [
  { id: 'e-2', type: 'employee', createdAt: 10, deletedAt: null },
  { id: 'e-1', type: 'employee', createdAt: 5, deletedAt: 99 },
  { id: 'p-1', type: 'product', createdAt: 7, deletedAt: null },
];
const DEFS = [
  { id: 'd-name', type: 'employee', code: 'name' },
  { id: 'd-status', type: 'employee', code: 'employment_status' },
  { id: 'd-price', type: 'product', code: 'price' },
  { id: 'd-gone', type: 'employee', code: 'gone', deletedAt: 77 },
];
const VALUES = [
  { entity: 'e-2', def: 'd-name', valueJson: JSON.stringify('Петров Пётр'), deletedAt: null },
  { entity: 'e-2', def: 'd-status', valueJson: JSON.stringify('working'), deletedAt: null },
  { entity: 'e-1', def: 'd-name', valueJson: JSON.stringify('Удалённый'), deletedAt: null },
  { entity: 'p-1', def: 'd-price', valueJson: JSON.stringify(1250.5), deletedAt: null },
  { entity: 'p-1', def: 'd-name', valueJson: 'not-json', deletedAt: null },
  { entity: 'e-2', def: 'd-gone', valueJson: JSON.stringify('скрыто'), deletedAt: null },
  { entity: 'e-2', def: 'd-status', valueJson: JSON.stringify('fired'), deletedAt: 55 },
];

const DIRECTORIES_SQL = `
CREATE TABLE directory_units (code TEXT, name TEXT, weight REAL, blob BLOB, is_active INTEGER);
INSERT INTO directory_units VALUES ('pcs', 'шт', 1.5, X'CAFE', 1), ('kg', 'кг', 1, NULL, 0);
`;

function makeSqliteDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE entity_types (id TEXT PRIMARY KEY, code TEXT, name TEXT, deleted_at INTEGER);
    CREATE TABLE entities (id TEXT PRIMARY KEY, type_id TEXT, created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);
    CREATE TABLE attribute_defs (id TEXT PRIMARY KEY, entity_type_id TEXT, code TEXT, deleted_at INTEGER);
    CREATE TABLE attribute_values (id TEXT PRIMARY KEY, entity_id TEXT, attribute_def_id TEXT, value_json TEXT, deleted_at INTEGER);
  `);
  for (const type of TYPES) {
    db.prepare('INSERT INTO entity_types VALUES (?, ?, ?, NULL)').run(`t-${type}`, type, type);
  }
  for (const entity of ENTITIES) {
    db.prepare('INSERT INTO entities VALUES (?, ?, ?, ?, ?)').run(
      entity.id, `t-${entity.type}`, entity.createdAt, entity.createdAt, entity.deletedAt,
    );
  }
  for (const def of DEFS) {
    db.prepare('INSERT INTO attribute_defs VALUES (?, ?, ?, ?)').run(
      def.id, `t-${def.type}`, def.code, def.deletedAt ?? null,
    );
  }
  for (const [index, value] of VALUES.entries()) {
    db.prepare('INSERT INTO attribute_values VALUES (?, ?, ?, ?, ?)').run(
      `v-${index}`, value.entity, value.def, value.valueJson, value.deletedAt,
    );
  }
  db.exec(DIRECTORIES_SQL);
  return db;
}

function makePostgresExecutor(): { calls: Array<{ sql: string; params: readonly unknown[] }>; query: PostgresQueryExecutor } {
  const calls: Array<{ sql: string; params: readonly unknown[] }> = [];
  const query: PostgresQueryExecutor = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM "directory_units"')) {
      return {
        rows: [
          { code: 'pcs', name: 'шт', weight: 1.5, blob: Buffer.from([0xca, 0xfe]), is_active: 1 },
          { code: 'kg', name: 'кг', weight: 1, blob: null, is_active: 0 },
        ],
      };
    }
    if (sql.includes('et.code = $1')) {
      const typeCode = params[0];
      const rows: Array<Record<string, unknown>> = [];
      for (const entity of ENTITIES) {
        if (entity.type !== typeCode || entity.deletedAt != null) continue;
        const defs = DEFS.filter((d) => d.deletedAt == null);
        const hasValue = VALUES.some((v) => v.entity === entity.id && v.deletedAt == null && defs.some((d) => d.id === v.def));
        if (!hasValue) {
          rows.push({ entity_id: entity.id, type_code: entity.type, attr_code: null, value_json: null });
          continue;
        }
        for (const value of VALUES) {
          if (value.entity !== entity.id || value.deletedAt != null) continue;
          const def = defs.find((d) => d.id === value.def);
          if (!def) continue;
          rows.push({
            entity_id: entity.id,
            type_code: entity.type,
            attr_code: def.code,
            value_json: value.valueJson,
          });
        }
      }
      return { rows };
    }
    throw new Error(`неожиданный SQL: ${sql}`);
  };
  return { calls, query };
}

function sortEntities(entities: readonly proposed_ReportEntity[]) {
  return [...entities]
    .map((entity) => ({ id: entity.id, typeCode: entity.typeCode, attrs: { ...entity.attrs } }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

describe('proposed_ReportDataPort: адаптеры SQLite и PostgreSQL', () => {
  it('SQLite: собирает живые сущности типа из EAV и отбрасывает удалённое', async () => {
    const db = makeSqliteDb();
    try {
      const port = createSqliteReportDataPort({ database: db, allowedTables: ['directory_units'] });
      const employees = await port.listEntities('employee');
      expect(sortEntities(employees)).toEqual([
        {
          id: 'e-2',
          typeCode: 'employee',
          attrs: { name: 'Петров Пётр', employment_status: 'working' },
        },
      ]);

      const products = await port.listEntities('product');
      expect(sortEntities(products)).toEqual([
        { id: 'p-1', typeCode: 'product', attrs: { name: 'not-json', price: 1250.5 } },
      ]);
      expect(Object.isFrozen(employees)).toBe(true);
      expect(Object.isFrozen(employees[0])).toBe(true);
      expect(Object.isFrozen(employees[0]?.attrs)).toBe(true);
    } finally {
      db.close();
    }
  });

  it('SQLite: listRows отдаёт только белый список и нормализует ячейки', async () => {
    const db = makeSqliteDb();
    try {
      const port = createSqliteReportDataPort({
        database: db,
        allowedTables: ['directory_units'],
        allowedEntityTypes: ['employee', 'product'],
      });
      const rows = await port.listRows('directory_units');
      expect(rows).toEqual([
        { code: 'pcs', name: 'шт', weight: 1.5, blob: Buffer.from([0xca, 0xfe]).toString('base64'), is_active: 1 },
        { code: 'kg', name: 'кг', weight: 1, blob: null, is_active: 0 },
      ]);
      await expect(port.listRows('entities')).rejects.toThrow('не разрешена');
      await expect(port.listEntities('secret_type')).rejects.toThrow('не разрешён');
    } finally {
      db.close();
    }
  });

  it('PostgreSQL: тот же SQL-контракт ($1) и та же проекция, что у SQLite', async () => {
    const db = makeSqliteDb();
    try {
      const sqlite = createSqliteReportDataPort({ database: db, allowedTables: ['directory_units'] });
      const pgMock = makePostgresExecutor();
      const pg = createPostgresReportDataPort({
        query: pgMock.query,
        allowedTables: ['directory_units'],
        allowedEntityTypes: ['employee', 'product'],
      });

      expect(sortEntities(await pg.listEntities('employee'))).toEqual(
        sortEntities(await sqlite.listEntities('employee')),
      );
      expect(await pg.listEntities('product')).toEqual(await sqlite.listEntities('product'));
      const pgRows = await pg.listRows('directory_units');
      expect(pgRows.map((row) => ({ ...row, blob: row.blob === null ? null : 'CAFE' }))).toEqual(
        (await sqlite.listRows('directory_units')).map((row) => ({
          ...row,
          blob: row.blob === null ? null : 'CAFE',
        })),
      );

      expect(pgMock.calls[0]?.params).toEqual(['employee']);
      expect(pgMock.calls[0]?.sql).toContain('et.code = $1');
      await expect(pg.listRows('attribute_values')).rejects.toThrow('не разрешена');
      await expect(pg.listEntities('engine')).rejects.toThrow('не разрешён');
    } finally {
      db.close();
    }
  });

  it('PostgreSQL: принимает простой массив строк от исполнителя', async () => {
    const port = createPostgresReportDataPort({
      query: async () => [
        { entity_id: 'x', type_code: 'product', attr_code: 'name', value_json: '"Деталь"' },
      ],
    });
    expect(await port.listEntities('product')).toEqual([
      { id: 'x', typeCode: 'product', attrs: { name: 'Деталь' } },
    ]);
  });

  it('валидирует опции адаптера', () => {
    const db = makeSqliteDb();
    try {
      expect(() => createSqliteReportDataPort({
        database: db,
        allowedTables: ['bad name; DROP TABLE entities'],
      })).toThrow('недопустимое имя таблицы');
      expect(() => createSqliteReportDataPort({ database: db, rowLimit: 0 })).toThrow('положительное целое');
      expect(() => createSqliteReportDataPort({
        database: db,
        allowedEntityTypes: ['   '],
      })).toThrow('пустой код типа');
      expect(() => createSqliteReportDataPort({
        database: db,
        rowLimit: 1.5,
      })).toThrow('положительное целое');
    } finally {
      db.close();
    }
  });

  it('parseAttributeValue и toCellValue: безопасные примитивы', () => {
    expect(parseAttributeValue(null)).toBeNull();
    expect(parseAttributeValue('')).toBeNull();
    expect(parseAttributeValue('{"a":1}')).toEqual({ a: 1 });
    expect(parseAttributeValue('broken')).toBe('broken');

    expect(toCellValue(1)).toBe(1);
    expect(toCellValue(Number.NaN)).toBeNull();
    expect(toCellValue(true)).toBe(true);
    expect(toCellValue(10n)).toBe(10);
    expect(toCellValue(BigInt('9007199254740993'))).toBe('9007199254740993');
    expect(toCellValue(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(toCellValue(new Uint8Array([1, 2, 3]))).toBe('AQID');
    expect(toCellValue({ a: 1 })).toBe('{"a":1}');
  });
});
