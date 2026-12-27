import { DatabaseSync } from 'node:sqlite';
import type { proposed_ReportDataPort } from '@matrica4/contract';
import { createSqliteReportDataPort } from '@matrica4/data';
import { DEMO_ALLOWED_TABLES, DEMO_ENTITY_TYPES } from './seed.js';

/**
 * Источник данных оболочки: read-only порт отчётов поверх SQLite-базы стенда.
 *
 * Белые списки — граница доверия адаптера: типы сущностей и таблицы, которые
 * оболочка разрешает читать модулям. Всё, чего здесь нет, порт отвергает.
 */
export interface ReportDataSource {
  port: proposed_ReportDataPort;
  close(): void;
}

export function createReportDataPort(database: DatabaseSync): proposed_ReportDataPort {
  return createSqliteReportDataPort({
    database,
    allowedEntityTypes: [...DEMO_ENTITY_TYPES],
    allowedTables: [...DEMO_ALLOWED_TABLES],
  });
}

/** Открывает базу стенда только на чтение. */
export function openSqliteDataSource(path: string): ReportDataSource {
  const database = new DatabaseSync(path, { readOnly: true });
  return {
    port: createReportDataPort(database),
    close: () => database.close(),
  };
}
