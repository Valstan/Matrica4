/** Общие безопасные приведения и помощники, перенесённые из v3. */

export const UNKNOWN_ENTITY_LABEL = '(без названия)';
export const NOT_SPECIFIED_LABEL = '(не указано)';
export const UNKNOWN_CONTRACT_LABEL = '(не указан)';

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

export function hasText(value: unknown): boolean {
  return normalizeText(value, '') !== '';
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

// ── Статусы договора/двигателя (как `contract.ts` v3) ───────────────────────

export const STATUS_CODES = [
  'status_rework_sent',
  'status_scrap_confirmed',
  'status_repair_started',
  'status_repaired',
  'status_customer_sent',
  'status_customer_accepted',
  'status_storage_received',
  'status_rejected',
] as const;

export type StatusCode = (typeof STATUS_CODES)[number];

/** Значение флага статуса из EAV: `true`/`1`/`'true'`; `'false'` — не установлен. */
export function isEavFlagSet(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    return t === 'true' || t === '1';
  }
  return false;
}

export function statusProgressPct(code: StatusCode | null | undefined): number {
  if (!code) return 0;
  switch (code) {
    case 'status_customer_sent':
    case 'status_rejected':
    case 'status_customer_accepted':
    case 'status_rework_sent':
      return 100;
    case 'status_repaired':
      return 70;
    case 'status_repair_started':
      return 40;
    case 'status_storage_received':
      return 20;
    default:
      return 0;
  }
}

export function computeObjectProgress(flags: Partial<Record<StatusCode, boolean>>): number {
  let max = 0;
  for (const code of STATUS_CODES) {
    if (flags[code]) {
      const p = statusProgressPct(code);
      if (p > max) max = p;
    }
  }
  return max;
}

// ── Вид договора, сроки и фильтры договоров (как v3) ───────────────────────

export type ContractKind = 'military' | 'civil';
export const DEFAULT_CONTRACT_KIND: ContractKind = 'military';
export const CONTRACT_KIND_LABELS: Record<ContractKind, string> = {
  military: 'ГОЗ',
  civil: 'Гражданский',
};

export function parseContractKind(raw: unknown): ContractKind | null {
  const value = String(raw ?? '').trim();
  return value === 'military' || value === 'civil' ? value : null;
}

export function matchesDueState(dueAt: number | null, now: number, dueState: string): boolean {
  if (dueState === 'all') return true;
  if (!dueAt) return dueState === 'no_due';
  const daysLeft = Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000));
  if (dueState === 'overdue') return daysLeft < 0;
  if (dueState === 'due_30') return daysLeft >= 0 && daysLeft <= 30;
  if (dueState === 'due_90') return daysLeft >= 0 && daysLeft <= 90;
  if (dueState === 'no_due') return false;
  return true;
}

export function matchesPresenceFilter(value: unknown, state: string): boolean {
  if (state === 'all') return true;
  const present = hasText(value);
  if (state === 'with') return present;
  if (state === 'without') return !present;
  return true;
}

export function classifyContractRisk(dueAt: number | null, now: number): string {
  if (!dueAt) return 'Без срока';
  const daysLeft = Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000));
  if (daysLeft < 0) return 'Просрочен';
  if (daysLeft <= 30) return 'Высокий (<= 30 дн.)';
  if (daysLeft <= 90) return 'Средний (<= 90 дн.)';
  return 'Низкий (> 90 дн.)';
}

export function matchesProgressState(progressPct: number, state: string): boolean {
  if (state === 'all') return true;
  if (state === 'no_progress') return progressPct <= 0;
  if (state === 'completed') return progressPct >= 100;
  if (state === 'in_progress') return progressPct > 0 && progressPct < 100;
  return true;
}

// ── Разделы договора (как `parseContractSections` v3, только чтение) ────────

export interface ContractSectionLike {
  number: string;
  signedAt: number | null;
  dueAt: number | null;
  internalNumber: string;
  customerId: string | null;
  kind: ContractKind;
  engineBrands: ReadonlyArray<Record<string, unknown>>;
  parts: ReadonlyArray<Record<string, unknown>>;
}

export interface ParsedContractSections {
  primary: ContractSectionLike;
  addons: ContractSectionLike[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseSectionItems(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const item of value) {
    const rec = asRecord(item);
    if (rec) out.push(rec);
  }
  return out;
}

function emptySection(): ContractSectionLike {
  return {
    number: '',
    signedAt: null,
    dueAt: null,
    internalNumber: '',
    customerId: null,
    kind: DEFAULT_CONTRACT_KIND,
    engineBrands: [],
    parts: [],
  };
}

export function parseContractSections(
  attrs: Readonly<Record<string, unknown>> | null | undefined,
): ParsedContractSections {
  const safe = asRecord(attrs) ?? {};
  let raw: unknown = safe.contract_sections;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const root = asRecord(raw);
  if (root) {
    const primaryRaw = asRecord(root.primary);
    const primary: ContractSectionLike =
      primaryRaw && typeof primaryRaw.number === 'string'
        ? {
            number: String(primaryRaw.number),
            signedAt: typeof primaryRaw.signedAt === 'number' ? primaryRaw.signedAt : null,
            dueAt: typeof primaryRaw.dueAt === 'number' ? primaryRaw.dueAt : null,
            internalNumber: String(primaryRaw.internalNumber ?? primaryRaw.number ?? ''),
            customerId:
              primaryRaw.customerId != null ? String(primaryRaw.customerId) : null,
            kind: parseContractKind(primaryRaw.kind) ?? DEFAULT_CONTRACT_KIND,
            engineBrands: parseSectionItems(primaryRaw.engineBrands),
            parts: parseSectionItems(primaryRaw.parts),
          }
        : emptySection();
    const addonsRaw = Array.isArray(root.addons) ? root.addons : [];
    const addons = addonsRaw.map((item): ContractSectionLike => {
      const add = asRecord(item) ?? {};
      return {
        number: String(add.number ?? ''),
        signedAt: typeof add.signedAt === 'number' ? add.signedAt : null,
        dueAt: typeof add.dueAt === 'number' ? add.dueAt : null,
        internalNumber: '',
        customerId: null,
        kind: DEFAULT_CONTRACT_KIND,
        engineBrands: parseSectionItems(add.engineBrands),
        parts: parseSectionItems(add.parts),
      };
    });
    return { primary, addons };
  }
  return {
    primary: {
      number: String(safe.number ?? ''),
      signedAt: typeof safe.date === 'number' ? safe.date : null,
      dueAt: typeof safe.due_date === 'number' ? safe.due_date : null,
      internalNumber: String(safe.internal_number ?? ''),
      customerId: safe.customer_id != null ? String(safe.customer_id) : null,
      kind: DEFAULT_CONTRACT_KIND,
      engineBrands: [],
      parts: [],
    },
    addons: [],
  };
}

function itemQty(item: Record<string, unknown>): number {
  return Math.max(0, asNumber(item.qty) ?? 0);
}

function itemUnitPrice(item: Record<string, unknown>): number {
  return Math.max(0, asNumber(item.unitPrice) ?? 0);
}

export function collectContractTotals(attrs: Readonly<Record<string, unknown>>): {
  sections: ParsedContractSections;
  totalQty: number;
  totalAmountRub: number;
} {
  const sections = parseContractSections(attrs);
  let totalQty = 0;
  let totalAmountRub = 0;
  for (const section of [sections.primary, ...sections.addons]) {
    for (const item of section.engineBrands) {
      const qty = itemQty(item);
      totalQty += qty;
      totalAmountRub += qty * itemUnitPrice(item);
    }
    for (const item of section.parts) {
      const qty = itemQty(item);
      totalQty += qty;
      totalAmountRub += qty * itemUnitPrice(item);
    }
  }
  return { sections, totalQty, totalAmountRub };
}

export function collectContractEngineQty(attrs: Readonly<Record<string, unknown>>): number {
  const sections = parseContractSections(attrs);
  let total = 0;
  for (const section of [sections.primary, ...sections.addons]) {
    for (const item of section.engineBrands) total += itemQty(item);
  }
  if (total > 0) return total;
  return Math.max(0, asNumber(attrs.engine_count_total) ?? 0);
}

/** Эффективный срок исполнения: последний заполненный срок ДС важнее основного. */
export function effectiveContractDueAt(sections: ParsedContractSections): number | null {
  let dueAt: number | null = sections.primary.dueAt ?? null;
  for (const addon of sections.addons) {
    if (addon.dueAt != null) dueAt = addon.dueAt;
  }
  return dueAt;
}

// ── Дети сотрудников ────────────────────────────────────────────────────────

export type ChildActivityState = 'active' | 'silver';

export function isSilverParentStatus(code: EmploymentStatusCode): boolean {
  return code === 'fired' || code === 'decret' || code === 'sick_leave';
}

export function childActivityState(args: {
  employmentStatus?: string | null;
  terminationDate?: number | null;
}): ChildActivityState {
  const code = resolveEmploymentStatusCode(args.employmentStatus, args.terminationDate);
  return isSilverParentStatus(code) ? 'silver' : 'active';
}

export function childAgeYears(
  birthDateMs: number | null | undefined,
  nowMs: number,
): number | null {
  const birth = Number(birthDateMs ?? 0);
  if (!Number.isFinite(birth) || birth <= 0) return null;
  const now = Number(nowMs ?? 0);
  if (!Number.isFinite(now) || now <= 0) return null;
  if (birth > now) return null;
  const b = new Date(birth);
  const n = new Date(now);
  let age = n.getFullYear() - b.getFullYear();
  const months = n.getMonth() - b.getMonth();
  if (months < 0 || (months === 0 && n.getDate() < b.getDate())) age -= 1;
  return age < 0 ? null : age;
}

export function childGenderLabelRu(gender: unknown): string {
  const g = String(gender ?? '').trim().toLowerCase();
  if (g === 'male' || g === 'm' || g === 'муж' || g === 'мальчик') return 'мальчик';
  if (g === 'female' || g === 'f' || g === 'жен' || g === 'девочка') return 'девочка';
  return 'не указан';
}

export function parseChildTags(raw: unknown): string[] {
  if (raw == null) return [];
  const textValue = String(raw).trim();
  if (!textValue) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(textValue);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: string[] = [];
  for (const item of parsed) {
    const value = String(item ?? '').trim().slice(0, 60);
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

const CHILD_TAG_CATALOG: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'svo', label: 'дети СВО' },
  { id: 'treatment', label: 'на лечении' },
];

export function childTagLabelRu(tag: string): string {
  const id = String(tag ?? '').trim();
  const known = CHILD_TAG_CATALOG.find((item) => item.id === id);
  return known ? known.label : id;
}

export function childTagsLabelRu(tags: readonly string[] | null | undefined): string {
  const list = (tags ?? []).map(childTagLabelRu).filter(Boolean);
  return list.length > 0 ? list.join(', ') : '';
}
