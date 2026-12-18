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

/** Совместимо с результатом `pg.Pool.query` (`{ rows }`) и с простым массивом строк. */
export interface PostgresQueryResult {
  rows?: readonly Record<string, unknown>[];
}

export type PostgresQueryExecutor = (
  sql: string,
  params: readonly unknown[],
) => Promise<PostgresQueryResult | readonly Record<string, unknown>[]>;

export interface PostgresReportDataPortOptions extends ReportDataPortOptions {
  /**
   * Исполнитель SQL (пул/клиент PostgreSQL подставляет хост в Ф2).
   * Драйвер остаётся вне `@matrica4/data`: адаптер не тянет зависимость.
   */
  query: PostgresQueryExecutor;
}

function extractRows(result: PostgresQueryResult | readonly Record<string, unknown>[]): readonly Record<string, unknown>[] {
  if (Array.isArray(result)) return result as readonly Record<string, unknown>[];
  const rows = (result as PostgresQueryResult).rows;
  return Array.isArray(rows) ? rows : [];
}

/**
 * Адаптер порта отчётов поверх серверного PostgreSQL.
 * Тот же SQL и проекция, что у SQLite; различие только в placeholder `$1`.
 */
export function createPostgresReportDataPort(options: PostgresReportDataPortOptions): proposed_ReportDataPort {
  const { query } = options;
  const normalized = normalizeOptions(options);

  return {
    async listEntities(typeCode) {
      assertTypeAllowed(normalized, typeCode);
      const rows = extractRows(await query(buildListEntitiesSql('$1'), [typeCode]));
      return mapEntityRows(rows);
    },
    async listRows(table) {
      assertTableAllowed(normalized, table);
      const rows = extractRows(await query(buildListRowsSql(table, normalized.rowLimit), []));
      return mapTableRows(rows);
    },
  };
}
