import type {
  proposed_ReportCellValue,
  proposed_ReportEntity,
} from '@matrica4/contract';

/**
 * Общая часть SQL-адаптеров `proposed_ReportDataPort` (SQLite и PostgreSQL).
 * Схема читается read-only и совпадает по именам таблиц/колонок с v3:
 * `entity_types`, `entities`, `attribute_defs`, `attribute_values` (EAV)
 * и строгие справочники через `listRows`.
 */

const IDENTIFIER_RE = /^[a-z][a-z0-9_]*$/;

/** Лимит строк `listRows` по умолчанию — как в v3-снимке (200 тыс.). */
export const DEFAULT_REPORT_ROW_LIMIT = 200_000;

export interface ReportDataPortOptions {
  /** Белый список таблиц для `listRows`; всё остальное адаптер отвергает. */
  allowedTables?: readonly string[];
  /** Белый список кодов типов для `listEntities`; не задан — разрешены все. */
  allowedEntityTypes?: readonly string[];
  /** Предел строк для `listRows` (положительное целое). */
  rowLimit?: number;
}

export interface NormalizedReportDataPortOptions {
  allowedTables: ReadonlySet<string>;
  allowedEntityTypes: ReadonlySet<string> | null;
  rowLimit: number;
}

export function normalizeOptions(options: ReportDataPortOptions = {}): NormalizedReportDataPortOptions {
  const allowedTables = new Set<string>();
  for (const table of options.allowedTables ?? []) {
    if (!IDENTIFIER_RE.test(table)) {
      throw new Error(`allowedTables: недопустимое имя таблицы "${table}"`);
    }
    allowedTables.add(table);
  }

  let allowedEntityTypes: ReadonlySet<string> | null = null;
  if (options.allowedEntityTypes !== undefined) {
    const types = new Set<string>();
    for (const typeCode of options.allowedEntityTypes) {
      if (typeof typeCode !== 'string' || typeCode.trim().length === 0) {
        throw new Error('allowedEntityTypes: пустой код типа сущности');
      }
      types.add(typeCode.trim());
    }
    allowedEntityTypes = types;
  }

  const rowLimit = options.rowLimit ?? DEFAULT_REPORT_ROW_LIMIT;
  if (!Number.isInteger(rowLimit) || rowLimit <= 0) {
    throw new Error('rowLimit: требуется положительное целое число');
  }
  return { allowedTables, allowedEntityTypes, rowLimit };
}

export function assertTableAllowed(options: NormalizedReportDataPortOptions, table: string): void {
  if (!options.allowedTables.has(table)) {
    throw new Error(`таблица "${table}" не разрешена для отчётов`);
  }
}

export function assertTypeAllowed(options: NormalizedReportDataPortOptions, typeCode: string): void {
  if (options.allowedEntityTypes && !options.allowedEntityTypes.has(typeCode)) {
    throw new Error(`тип сущности "${typeCode}" не разрешён для отчётов`);
  }
}

export function buildListEntitiesSql(placeholder: string): string {
  return `SELECT e.id AS entity_id, et.code AS type_code, ad.code AS attr_code, av.value_json AS value_json
FROM entities e
JOIN entity_types et ON et.id = e.type_id AND et.deleted_at IS NULL
LEFT JOIN attribute_values av ON av.entity_id = e.id AND av.deleted_at IS NULL
LEFT JOIN attribute_defs ad ON ad.id = av.attribute_def_id AND ad.deleted_at IS NULL
WHERE e.deleted_at IS NULL AND et.code = ${placeholder}
ORDER BY e.id ASC, ad.code ASC`;
}

export function buildListRowsSql(table: string, rowLimit: number): string {
  return `SELECT * FROM "${table}" LIMIT ${rowLimit}`;
}

/** JSON-значение атрибута EAV: как `safeJsonParse` в v3 (ошибка парса → сырая строка). */
export function parseAttributeValue(raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') return raw;
  if (raw.length === 0) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function toCellValue(value: unknown): proposed_ReportCellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function mapEntityRows(rows: readonly Record<string, unknown>[]): readonly proposed_ReportEntity[] {
  const byId = new Map<string, { id: string; typeCode: string; attrs: Record<string, unknown> }>();
  for (const row of rows) {
    if (row.entity_id === null || row.entity_id === undefined) continue;
    const id = String(row.entity_id);
    let entity = byId.get(id);
    if (!entity) {
      entity = { id, typeCode: String(row.type_code ?? ''), attrs: {} };
      byId.set(id, entity);
    }
    const attrCode = row.attr_code;
    if (attrCode !== null && attrCode !== undefined && String(attrCode).length > 0) {
      entity.attrs[String(attrCode)] = parseAttributeValue(row.value_json);
    }
  }
  return Object.freeze(
    [...byId.values()]
      .map((entity) => Object.freeze({
        id: entity.id,
        typeCode: entity.typeCode,
        attrs: Object.freeze({ ...entity.attrs }),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}

export function mapTableRows(
  rows: readonly Record<string, unknown>[],
): readonly Readonly<Record<string, proposed_ReportCellValue>>[] {
  return Object.freeze(rows.map((row) => {
    const mapped: Record<string, proposed_ReportCellValue> = {};
    for (const [key, value] of Object.entries(row)) mapped[key] = toCellValue(value);
    return Object.freeze(mapped);
  }));
}
