import type {
  proposed_PageFieldOption,
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import { UNKNOWN_COUNTERPARTY_LABEL, type CounterpartyLookup } from './counterpartyOptions.js';
import { normalizeText } from './shared.js';

/**
 * Строгие читатели договоров, контрагентов и платежей (решение владельца 24.12.2026).
 *
 * Источник данных — строгие таблицы v3 (`erp_contracts`, `erp_counterparties`,
 * `erp_contract_payment_slots`, `erp_contract_payments`), а не EAV. Причина:
 * строгая таблица переживает заморозку записи в EAV (C5 / шаг 5 платежей),
 * а EAV — то, что умрёт. Читать безопасно и до, и после заморозки.
 *
 * Внутренняя форма договора — те же «атрибуты», что у EAV-сущности: так
 * существующая логика отчётов (разделы, суммы, сроки) не меняется, меняется
 * только источник. Служебные колонки синка (`sync_status`, `last_server_seq`,
 * `created_at`, `updated_at`) читателю не нужны; soft-delete отсекается здесь.
 */

export const STRICT_CONTRACTS_TABLE = 'erp_contracts';
export const STRICT_COUNTERPARTIES_TABLE = 'erp_counterparties';
export const STRICT_PAYMENT_SLOTS_TABLE = 'erp_contract_payment_slots';
export const STRICT_PAYMENTS_TABLE = 'erp_contract_payments';

type StrictRow = Readonly<Record<string, proposed_ReportCellValue>>;

/** Живая строка: `deleted_at` пуст (soft-delete/tombstone отсекаем). */
export function isLiveRow(row: StrictRow): boolean {
  const deleted = row.deleted_at;
  return deleted === null || deleted === undefined || deleted === '';
}

export function rowText(row: StrictRow, key: string): string {
  const value = row[key];
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value);
}

export function rowNumber(row: StrictRow, key: string): number | null {
  const value = row[key];
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function rowBool(row: StrictRow, key: string): boolean {
  const value = row[key];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  return false;
}

/** JSON-колонка (`text` в v3): строка парсится, мусор и пустота → null. */
export function rowJson(row: StrictRow, key: string): unknown {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return value;
  if (value.trim() === '') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * Договоры из `erp_contracts`. Ключи атрибутов — те же, что читают отчёты
 * (`number`, `internal_number`, `date`, `due_date`, `customer_id`, `igk`,
 * `separate_account`, `contract_sections`), чтобы логика расчёта не менялась.
 */
export async function loadStrictContracts(
  data: proposed_ReportDataPort,
): Promise<readonly proposed_ReportEntity[]> {
  const rows = await data.listRows(STRICT_CONTRACTS_TABLE);
  return Object.freeze(
    rows
      .filter(isLiveRow)
      .map((row) => {
        const attrs: Record<string, unknown> = {
          number: rowText(row, 'number'),
          internal_number: rowText(row, 'internal_number'),
          date: rowNumber(row, 'signed_at'),
          due_date: rowNumber(row, 'due_at'),
          customer_id: rowText(row, 'customer_id'),
          igk: rowText(row, 'goz_igk'),
          separate_account: rowText(row, 'goz_separate_account_number'),
          contract_sections: rowJson(row, 'sections_json'),
        };
        return Object.freeze({
          id: rowText(row, 'id'),
          typeCode: 'contract',
          attrs: Object.freeze(attrs),
        });
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}

/**
 * Контрагенты из `erp_counterparties`.
 *
 * В v3 таблица зеркалит тип сущности `customer` (заказчики договоров);
 * поставщики (`counterparty`) в неё не попадают и остаются на EAV.
 */
export async function loadStrictCounterparties(
  data: proposed_ReportDataPort,
): Promise<CounterpartyLookup> {
  const rows = await data.listRows(STRICT_COUNTERPARTIES_TABLE);
  const labels = new Map<string, string>();
  const inns = new Map<string, string>();
  for (const row of rows) {
    if (!isLiveRow(row)) continue;
    const id = rowText(row, 'id');
    if (!id) continue;
    labels.set(id, normalizeText(rowText(row, 'name'), '') || UNKNOWN_COUNTERPARTY_LABEL);
    inns.set(id, normalizeText(rowText(row, 'inn'), ''));
  }
  return {
    attrsById: new Map(),
    nameOf(id: string): string {
      if (!id) return UNKNOWN_COUNTERPARTY_LABEL;
      return normalizeText(labels.get(id), '') || UNKNOWN_COUNTERPARTY_LABEL;
    },
    innOf(id: string): string {
      if (!id) return '';
      return normalizeText(inns.get(id), '');
    },
  };
}

/**
 * Варианты для поля `multiselect` страницы: id контрагента → подпись.
 *
 * Тот же источник и те же правила, что у `loadStrictCounterparties`, — форма и
 * отчёт не расходятся. Значения уникальны (дубликат id берётся один раз),
 * порядок — по подписи.
 */
export async function loadStrictCounterpartyOptions(
  data: proposed_ReportDataPort,
): Promise<readonly proposed_PageFieldOption[]> {
  const rows = await data.listRows(STRICT_COUNTERPARTIES_TABLE);
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (!isLiveRow(row)) continue;
    const id = rowText(row, 'id');
    if (!id || byId.has(id)) continue;
    byId.set(id, normalizeText(rowText(row, 'name'), '') || UNKNOWN_COUNTERPARTY_LABEL);
  }
  return Object.freeze(
    [...byId.entries()]
      .map(([value, label]) => Object.freeze({ value, label }))
      .sort((a, b) => {
        // Контрагенты без названия — в конец списка: подпись «(не указан)»
        // начинается со скобки и иначе встаёт первой.
        const unknownA = a.label === UNKNOWN_COUNTERPARTY_LABEL ? 1 : 0;
        const unknownB = b.label === UNKNOWN_COUNTERPARTY_LABEL ? 1 : 0;
        return (
          unknownA - unknownB ||
          a.label.localeCompare(b.label, 'ru') ||
          a.value.localeCompare(b.value)
        );
      }),
  );
}

export interface StrictPaymentSlot {
  id: string;
  contractId: string;
  sectionKey: string;
  engineBrandId: string;
  engineId: string;
  /** Стоимость двигателя по контракту, копейки. */
  contractPriceKop: number | null;
}

export interface StrictPayment {
  id: string;
  slotId: string;
  /** ISO-дата `yyyy-mm-dd` (в v3 может быть пустой строкой). */
  date: string;
  /** Сумма платежа, копейки. */
  amountKop: number;
  kind: string;
  note: string;
  countdownStart: boolean;
}

export async function loadStrictPaymentSlots(
  data: proposed_ReportDataPort,
): Promise<readonly StrictPaymentSlot[]> {
  const rows = await data.listRows(STRICT_PAYMENT_SLOTS_TABLE);
  return Object.freeze(
    rows
      .filter(isLiveRow)
      .map((row) => ({
        id: rowText(row, 'id'),
        contractId: rowText(row, 'contract_id'),
        sectionKey: rowText(row, 'section_key'),
        engineBrandId: rowText(row, 'engine_brand_id'),
        engineId: rowText(row, 'engine_id'),
        contractPriceKop: rowNumber(row, 'contract_price_kop'),
      }))
      .filter((slot) => slot.id !== ''),
  );
}

export async function loadStrictPayments(
  data: proposed_ReportDataPort,
): Promise<readonly StrictPayment[]> {
  const rows = await data.listRows(STRICT_PAYMENTS_TABLE);
  return Object.freeze(
    rows
      .filter(isLiveRow)
      .map((row) => ({
        id: rowText(row, 'id'),
        slotId: rowText(row, 'slot_id'),
        date: rowText(row, 'date'),
        amountKop: rowNumber(row, 'amount_kop') ?? 0,
        kind: rowText(row, 'kind'),
        note: rowText(row, 'note'),
        countdownStart: rowBool(row, 'countdown_start'),
      }))
      .filter((payment) => payment.id !== ''),
  );
}
