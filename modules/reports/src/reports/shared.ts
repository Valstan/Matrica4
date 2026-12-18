/** Общие безопасные приведения и помощники, перенесённые из v3. */

export const UNKNOWN_ENTITY_LABEL = '(без названия)';
export const NOT_SPECIFIED_LABEL = '(не указано)';

export type EmploymentStatusCode = 'working' | 'fired' | 'decret' | 'sick_leave';

export function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function normalizeText(value: unknown, fallback = ''): string {
  const s = typeof value === 'string' ? value : value == null ? '' : String(value);
  const t = s.trim();
  return t ? t : fallback;
}

export function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  }
  return false;
}

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

export function readPeriod(filters: Readonly<Record<string, unknown>> | undefined): {
  startMs?: number;
  endMs: number;
} {
  const endRaw = asNumber(filters?.endMs);
  const startRaw = asNumber(filters?.startMs);
  const endMs = endRaw != null && endRaw > 0 ? endRaw : Number.MAX_SAFE_INTEGER;
  const startMs = startRaw != null && startRaw > 0 ? startRaw : undefined;
  return { ...(startMs !== undefined ? { startMs } : {}), endMs };
}

export function msToDate(ms: number | null | undefined): string {
  if (ms == null || ms >= 8.64e15) return '—';
  return new Date(ms).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Первый непустой кандидат, не похожий на идентификатор. Никогда не отдаёт id. */
export function pickHumanText(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' && typeof candidate !== 'number') continue;
    const value = String(candidate).trim();
    if (!value || UUID_RE.test(value)) continue;
    return value;
  }
  return '';
}

/** Подпись сущности EAV — как `entityLabel` v3. */
export function entityLabel(attrs: Readonly<Record<string, unknown>> | undefined): string {
  if (!attrs) return '';
  const candidates = [
    attrs.display_name,
    attrs.name,
    attrs.number,
    attrs.contract_number,
    attrs.full_name,
    attrs.engine_number,
    attrs.internal_number,
  ];
  for (const candidate of candidates) {
    const value = normalizeText(candidate, '');
    if (value) return value;
  }
  return '';
}

export function parseEmploymentStatusAttr(raw: unknown): EmploymentStatusCode {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return 'working';
  if (value === 'fired' || value.includes('уволен')) return 'fired';
  if (value === 'dismissed' || value === 'terminated') return 'fired';
  if (value === 'decret' || value.includes('декрет') || value === 'maternity' || value === 'child_leave') {
    return 'decret';
  }
  if (
    value === 'sick_leave' ||
    value === 'sick' ||
    value === 'ill' ||
    value.includes('лечени') ||
    value.includes('болезн')
  ) {
    return 'sick_leave';
  }
  if (value === 'working' || value === 'work' || value === 'works' || value === 'active') {
    return 'working';
  }
  if (value.includes('работ')) return 'working';
  return 'working';
}

export function resolveEmploymentStatusCode(
  raw: unknown,
  terminationDateMs?: number | null,
): EmploymentStatusCode {
  if (terminationDateMs != null && Number.isFinite(terminationDateMs) && terminationDateMs > 0) {
    return 'fired';
  }
  return parseEmploymentStatusAttr(raw);
}

export function employmentStatusLabelRu(code: EmploymentStatusCode): string {
  if (code === 'fired') return 'уволен';
  if (code === 'decret') return 'в декрете';
  if (code === 'sick_leave') return 'на лечении';
  return 'работает';
}

/** Флаг из ячейки/фильтра: boolean, 0/1, строка «true/false». */
export function flagValue(value: unknown, fallback = true): boolean {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const s = String(value).trim().toLowerCase();
  if (!s) return fallback;
  return !['0', 'false', 'no', 'off'].includes(s);
}
