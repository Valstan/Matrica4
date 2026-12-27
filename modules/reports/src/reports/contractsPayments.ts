import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { UNKNOWN_CONTRACT_LABEL, asNumber, asStringArray, normalizeText } from './shared.js';
import { contractLabelOf } from './contractHelpers.js';
import {
  loadStrictContracts,
  loadStrictCounterparties,
  loadStrictPaymentSlots,
  loadStrictPayments,
} from './strictContracts.js';

/**
 * Отчёт «Платежи по договорам» — первый читатель строгих платёжных таблиц v3
 * (`erp_contract_payment_slots` + `erp_contract_payments`, миграция 0104).
 *
 * Раньше платежи лежали JSON-атрибутом `contract_payments` на карточке договора;
 * в v3 они уже разложены в строгие таблицы, поэтому v4 читает их напрямую.
 * Суммы в таблицах — в копейках, здесь переводятся в рубли.
 */

const REPORT_ID = 'contracts_payments';
const REPORT_TITLE = 'Платежи по договорам';

const KIND_LABELS: Readonly<Record<string, string>> = {
  contract_price: 'Цена договора',
  advance: 'Аванс',
  extra_advance: 'Доп. аванс',
  final: 'Окончательный расчёт',
};

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'contractLabel', label: 'Контракт' },
  { key: 'counterpartyLabel', label: 'Контрагент' },
  { key: 'sectionKey', label: 'Раздел' },
  { key: 'brandLabel', label: 'Марка' },
  { key: 'kindLabel', label: 'Вид платежа' },
  { key: 'date', label: 'Дата платежа' },
  { key: 'amountRub', label: 'Сумма (руб)', kind: 'number', align: 'right' },
  { key: 'countdownStart', label: 'Старт отсчёта' },
  { key: 'note', label: 'Примечание' },
];

/** ISO-дата `yyyy-mm-dd` → epoch ms (пустая/кривая дата → null). */
function parseIsoDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

const buildContractsPayments: proposed_ReportBuilder = async (data, filters) => {
  const contractFilter = asStringArray(filters?.contractIds);
  const kindFilter = asStringArray(filters?.kinds);
  const startMs = asNumber(filters?.startMs);
  const endMs = asNumber(filters?.endMs);

  const [contracts, counterparties, slots, payments, brands] = await Promise.all([
    loadStrictContracts(data),
    loadStrictCounterparties(data),
    loadStrictPaymentSlots(data),
    loadStrictPayments(data),
    // Марки двигателей в v3 остаются EAV-справочником: берём best-effort.
    data.listEntities('engine_brand').catch(() => []),
  ]);

  const contractById = new Map(contracts.map((contract) => [contract.id, contract] as const));
  const slotById = new Map(slots.map((slot) => [slot.id, slot] as const));
  const brandLabels = new Map(
    brands.map((brand) => [brand.id, normalizeText(brand.attrs?.name, '') || brand.id] as const),
  );

  const rows: proposed_ReportRow[] = [];
  for (const payment of payments) {
    const slot = slotById.get(payment.slotId);
    if (!slot) continue;
    const contract = contractById.get(slot.contractId);
    if (!contract) continue;
    if (contractFilter.length > 0 && !contractFilter.includes(slot.contractId)) continue;
    if (kindFilter.length > 0 && !kindFilter.includes(payment.kind)) continue;
    const paidAt = parseIsoDate(payment.date);
    if (startMs != null && (paidAt == null || paidAt < startMs)) continue;
    if (endMs != null && (paidAt == null || paidAt > endMs)) continue;

    const attrs = contract.attrs ?? {};
    const customerId = normalizeText(attrs.customer_id, '');
    rows.push({
      contractLabel: contractLabelOf(attrs) || UNKNOWN_CONTRACT_LABEL,
      counterpartyLabel: counterparties.nameOf(customerId),
      sectionKey: slot.sectionKey || 'primary',
      brandLabel: slot.engineBrandId ? brandLabels.get(slot.engineBrandId) ?? slot.engineBrandId : '—',
      kindLabel: KIND_LABELS[payment.kind] ?? payment.kind,
      date: payment.date || '—',
      amountRub: Math.round(payment.amountKop) / 100,
      countdownStart: payment.countdownStart ? 'Да' : 'Нет',
      note: payment.note,
    });
  }

  rows.sort(
    (a, b) =>
      String(a.date ?? '').localeCompare(String(b.date ?? '')) ||
      String(a.contractLabel ?? '').localeCompare(String(b.contractLabel ?? ''), 'ru'),
  );

  const sum = (key: string): number =>
    rows.reduce((acc, row) => acc + (asNumber(row[key]) ?? 0), 0);
  const countKind = (label: string): number =>
    rows.filter((row) => row.kindLabel === label).length;
  const totals: proposed_ReportTotals = {
    payments: rows.length,
    totalAmountRub: Math.round(sum('amountRub') * 100) / 100,
    contractPrice: countKind(KIND_LABELS.contract_price ?? 'Цена договора'),
    advance: countKind(KIND_LABELS.advance ?? 'Аванс'),
    extraAdvance: countKind(KIND_LABELS.extra_advance ?? 'Доп. аванс'),
    final: countKind(KIND_LABELS.final ?? 'Окончательный расчёт'),
    countdownStarts: rows.filter((row) => row.countdownStart === 'Да').length,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: 'Строгие таблицы платежей v3 (слоты и строки платежей)',
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildContractsPayments;
