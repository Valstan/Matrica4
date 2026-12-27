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
  matchesPresenceFilter,
  msToDate,
  normalizeText,
  readPeriod,
} from './shared.js';
import { loadStrictContracts, loadStrictCounterparties } from './strictContracts.js';
import { contractLabelOf } from './contractHelpers.js';

/**
 * Отчёт «Контракты: реквизиты для бухгалтерии» (перенос `contracts_requisites` v3):
 * ИГК, отдельные счета, сроки и контроль полноты реквизитов.
 */

const REPORT_ID = 'contracts_requisites';
const REPORT_TITLE = 'Контракты: реквизиты для бухгалтерии';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'contractLabel', label: 'Контракт' },
  { key: 'internalNumber', label: 'Внутр. номер' },
  { key: 'counterpartyLabel', label: 'Контрагент' },
  { key: 'kindLabel', label: 'Вид договора' },
  { key: 'signedAt', label: 'Дата заключения', kind: 'date' },
  { key: 'dueAt', label: 'Срок исполнения', kind: 'date' },
  { key: 'igk', label: 'ИГК' },
  { key: 'separateAccount', label: 'Отдельный счет' },
  { key: 'requisitesState', label: 'Полнота реквизитов' },
  { key: 'totalAmountRub', label: 'Сумма (руб)', kind: 'number', align: 'right' },
];

const buildContractsRequisites: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const counterpartyFilter = asStringArray(filters?.counterpartyIds);
  const contractFilter = asStringArray(filters?.contractIds);
  const igkState = normalizeText(filters?.igkState, 'all');
  const separateAccountState = normalizeText(filters?.separateAccountState, 'all');

  // Договоры и контрагенты — строгие таблицы v3.
  const [contracts, counterparties] = await Promise.all([
    loadStrictContracts(data),
    loadStrictCounterparties(data),
  ]);
  const contractLabels = new Map(
    contracts.map((contract) => [contract.id, contractLabelOf(contract.attrs)] as const),
  );
  const rows: proposed_ReportRow[] = [];

  for (const contract of contracts) {
    const contractId = contract.id;
    if (contractFilter.length > 0 && !contractFilter.includes(contractId)) continue;
    const attrs = contract.attrs ?? {};
    const { sections, totalAmountRub } = collectContractTotals(attrs);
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
    const igk = normalizeText(attrs.igk ?? attrs.goz_igk, '');
    const separateAccount = normalizeText(
      attrs.separate_account ?? attrs.separate_account_number,
      '',
    );
    if (!matchesPresenceFilter(igk, igkState)) continue;
    if (!matchesPresenceFilter(separateAccount, separateAccountState)) continue;
    const requisitesState = hasText(igk) && hasText(separateAccount) ? 'Полные' : 'Неполные';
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
      igk,
      separateAccount,
      requisitesState,
      totalAmountRub,
    });
  }

  rows.sort((a, b) =>
    String(a.contractLabel ?? '').localeCompare(String(b.contractLabel ?? ''), 'ru'),
  );
  const totals: proposed_ReportTotals = {
    contracts: rows.length,
    withIgk: rows.filter((row) => hasText(row.igk)).length,
    withoutIgk: rows.filter((row) => !hasText(row.igk)).length,
    withSeparateAccount: rows.filter((row) => hasText(row.separateAccount)).length,
    withoutSeparateAccount: rows.filter((row) => !hasText(row.separateAccount)).length,
    totalAmountRub: rows.reduce((acc, row) => acc + (asNumber(row.totalAmountRub) ?? 0), 0),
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

export default buildContractsRequisites;
