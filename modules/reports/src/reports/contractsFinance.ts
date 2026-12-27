import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  CONTRACT_KIND_LABELS,
  UNKNOWN_CONTRACT_LABEL,
  asNumber,
  asStringArray,
  collectContractTotals,
  effectiveContractDueAt,
  hasText,
  matchesDueState,
  matchesPresenceFilter,
  msToDate,
  normalizeText,
  readPeriod,
} from './shared.js';
import { loadStrictContracts, loadStrictCounterparties } from './strictContracts.js';
import { contractLabelOf, progressByContractId } from './contractHelpers.js';

/**
 * Отчёт «Финансовая сводка по контрактам» (перенос `contracts_finance` v3):
 * суммы/объёмы из разделов договора, сроки и реквизиты ГОЗ, прогресс двигателей.
 */

const REPORT_ID = 'contracts_finance';
const REPORT_TITLE = 'Финансовая сводка по контрактам';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'contractLabel', label: 'Контракт' },
  { key: 'internalNumber', label: 'Внутр. номер' },
  { key: 'counterpartyLabel', label: 'Контрагент' },
  { key: 'kindLabel', label: 'Вид договора' },
  { key: 'signedAt', label: 'Дата заключения', kind: 'date' },
  { key: 'dueAt', label: 'Срок исполнения', kind: 'date' },
  { key: 'totalQty', label: 'Кол-во ед.', kind: 'number', align: 'right' },
  { key: 'totalAmountRub', label: 'Сумма (руб)', kind: 'number', align: 'right' },
  { key: 'progressPct', label: 'Прогресс, %', kind: 'number', align: 'right' },
  { key: 'daysLeft', label: 'Дней до окончания', kind: 'number', align: 'right' },
  { key: 'igk', label: 'ИГК' },
  { key: 'separateAccount', label: 'Отдельный счет' },
];

const buildContractsFinance: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const counterpartyFilter = asStringArray(filters?.counterpartyIds);
  const contractFilter = asStringArray(filters?.contractIds);
  const statusFilter = normalizeText(filters?.status, 'all');
  const dueState = normalizeText(filters?.dueState, 'all');
  const igkState = normalizeText(filters?.igkState, 'all');
  const separateAccountState = normalizeText(filters?.separateAccountState, 'all');

  // Договоры и контрагенты — строгие таблицы; двигатели остаются на EAV до B4/B5 в v3.
  const [contracts, engines, counterparties] = await Promise.all([
    loadStrictContracts(data),
    data.listEntities('engine'),
    loadStrictCounterparties(data),
  ]);
  const contractLabels = new Map(
    contracts.map((contract) => [contract.id, contractLabelOf(contract.attrs)] as const),
  );
  const progressByContract = progressByContractId(engines);
  const now = Date.now();
  const rows: proposed_ReportRow[] = [];

  for (const contract of contracts) {
    const contractId = contract.id;
    if (contractFilter.length > 0 && !contractFilter.includes(contractId)) continue;
    const attrs = contract.attrs ?? {};
    const { sections, totalQty, totalAmountRub } = collectContractTotals(attrs);
    const signedAt = sections.primary.signedAt ?? asNumber(attrs.date);
    const dueAt = effectiveContractDueAt(sections) ?? asNumber(attrs.due_date);
    if (signedAt != null) {
      if (period.startMs != null && signedAt < period.startMs) continue;
      if (signedAt > period.endMs) continue;
    }
    const counterpartyId = normalizeText(sections.primary.customerId ?? attrs.customer_id, '');
    if (
      counterpartyFilter.length > 0 &&
      (!counterpartyId || !counterpartyFilter.includes(counterpartyId))
    ) {
      continue;
    }
    const progressData = progressByContract.get(contractId);
    const progressPct =
      progressData && progressData.count > 0 ? progressData.sum / progressData.count : 0;
    const state =
      progressPct >= 100 ? 'completed' : dueAt && dueAt < now ? 'overdue' : 'active';
    if (statusFilter !== 'all' && statusFilter !== state) continue;
    if (!matchesDueState(dueAt, now, dueState)) continue;
    const igk = normalizeText(attrs.igk ?? attrs.goz_igk, '');
    const separateAccount = normalizeText(
      attrs.separate_account ?? attrs.separate_account_number,
      '',
    );
    if (!matchesPresenceFilter(igk, igkState)) continue;
    if (!matchesPresenceFilter(separateAccount, separateAccountState)) continue;
    const daysLeft = dueAt ? Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000)) : null;
    rows.push({
      contractLabel: contractLabels.get(contractId) ?? UNKNOWN_CONTRACT_LABEL,
      internalNumber: normalizeText(
        sections.primary.internalNumber ?? attrs.internal_number,
        '',
      ),
      kindLabel: CONTRACT_KIND_LABELS[sections.primary.kind],
      counterpartyLabel: counterparties.nameOf(counterpartyId),
      signedAt,
      dueAt,
      totalQty,
      totalAmountRub,
      progressPct,
      daysLeft,
      igk,
      separateAccount,
    });
  }

  rows.sort((a, b) =>
    String(a.contractLabel ?? '').localeCompare(String(b.contractLabel ?? ''), 'ru'),
  );
  const sum = (key: string): number =>
    rows.reduce((acc, row) => acc + (asNumber(row[key]) ?? 0), 0);
  const totals: proposed_ReportTotals = {
    contracts: rows.length,
    totalQty: sum('totalQty'),
    totalAmountRub: sum('totalAmountRub'),
    progressPct: rows.length ? sum('progressPct') / rows.length : 0,
    withIgk: rows.filter((row) => hasText(row.igk)).length,
    withoutIgk: rows.filter((row) => !hasText(row.igk)).length,
    withSeparateAccount: rows.filter((row) => hasText(row.separateAccount)).length,
    withoutSeparateAccount: rows.filter((row) => !hasText(row.separateAccount)).length,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: `${msToDate(period.startMs)} — ${msToDate(period.endMs)}`,
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildContractsFinance;
