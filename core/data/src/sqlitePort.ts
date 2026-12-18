import { DatabaseSync } from 'node:sqlite';
import type { proposed_ReportDataPort } from '@matrica4/contract';
import {
  assertTableAllowed,
  assertTypeAllowed,
  buildListEntitiesSql,
  buildListRowsSql,
  mapEntityRows,
  mapTableRows,
  normalizeOptions,
  type ReportDataPortOptions,
} from './common.js';

export interface SqliteReportDataPortOptions extends ReportDataPortOptions {
  /** Открытая read-only (или реплика) база SQLite v3-схемы. */
  database: DatabaseSync;
}

/**
 * Адаптер порта отчётов поверх локальной SQLite-реплики.
 * Использует встроенный `node:sqlite` — без нативных зависимостей.
 */
export function createSqliteReportDataPort(options: SqliteReportDataPortOptions): proposed_ReportDataPort {
  const { database } = options;
  const normalized = normalizeOptions(options);

  return {
    async listEntities(typeCode) {
      assertTypeAllowed(normalized, typeCode);
      const rows = database.prepare(buildListEntitiesSql('?')).all(typeCode) as Array<
        Record<string, unknown>
      >;
      return mapEntityRows(rows);
    },
    async listRows(table) {
      assertTableAllowed(normalized, table);
      const rows = database.prepare(buildListRowsSql(table, normalized.rowLimit)).all() as Array<
        Record<string, unknown>
      >;
      return mapTableRows(rows);
    },
  };
}
