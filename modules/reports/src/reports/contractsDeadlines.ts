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
  classifyContractRisk,
  collectContractTotals,
  effectiveContractDueAt,
  matchesDueState,
  matchesProgressState,
  msToDate,
  normalizeText,
  readPeriod,
} from './shared.js';
import { loadStrictContracts, loadStrictCounterparties } from './strictContracts.js';
import { contractLabelOf, progressByContractId } from './contractHelpers.js';

/**
 * Отчёт «Контракты: сроки и риски» (перенос `contracts_deadlines` v3):
 * дедлайны, риск просрочки и прогресс исполнения по двигателям.
 */

const REPORT_ID = 'contracts_deadlines';
const REPORT_TITLE = 'Контракты: сроки и риски';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'contractLabel', label: 'Контракт' },
  { key: 'counterpartyLabel', label: 'Контрагент' },
  { key: 'kindLabel', label: 'Вид договора' },
  { key: 'signedAt', label: 'Дата заключения', kind: 'date' },
  { key: 'dueAt', label: 'Срок исполнения', kind: 'date' },
  { key: 'daysLeft', label: 'Дней до окончания', kind: 'number', align: 'right' },
  { key: 'riskLabel', label: 'Риск срока' },
  { key: 'progressPct', label: 'Прогресс, %', kind: 'number', align: 'right' },
  { key: 'totalAmountRub', label: 'Сумма (руб)', kind: 'number', align: 'right' },
];

const buildContractsDeadlines: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const counterpartyFilter = asStringArray(filters?.counterpartyIds);
  const contractFilter = asStringArray(filters?.contractIds);
  const dueState = normalizeText(filters?.dueState, 'all');
  const progressState = normalizeText(filters?.progressState, 'all');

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
    const { sections, totalAmountRub } = collectContractTotals(attrs);
    const signedAt = sections.primary.signedAt ?? asNumber(attrs.date);
    const dueAt = effectiveContractDueAt(sections) ?? asNumber(attrs.due_date);
    if (signedAt != null) {
      if (period.startMs != null && signedAt < period.startMs) continue;
      if (signedAt > period.endMs) continue;
    }
    if (!matchesDueState(dueAt, now, dueState)) continue;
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
    if (!matchesProgressState(progressPct, progressState)) continue;
    const daysLeft = dueAt ? Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000)) : null;
    rows.push({
      contractLabel: contractLabels.get(contractId) ?? UNKNOWN_CONTRACT_LABEL,
      counterpartyLabel: counterparties.nameOf(counterpartyId),
      kindLabel: CONTRACT_KIND_LABELS[sections.primary.kind],
      signedAt,
      dueAt,
      daysLeft,
      riskLabel: classifyContractRisk(dueAt, now),
      progressPct,
      totalAmountRub,
    });
  }

  rows.sort(
    (a, b) =>
      (asNumber(a.daysLeft) ?? 0) - (asNumber(b.daysLeft) ?? 0) ||
      String(a.contractLabel ?? '').localeCompare(String(b.contractLabel ?? ''), 'ru'),
  );
  const sum = (key: string): number =>
    rows.reduce((acc, row) => acc + (asNumber(row[key]) ?? 0), 0);
  const totals: proposed_ReportTotals = {
    contracts: rows.length,
    overdueContracts: rows.filter((row) => (asNumber(row.daysLeft) ?? 0) < 0).length,
    dueSoonContracts: rows.filter((row) => {
      const days = asNumber(row.daysLeft) ?? 0;
      return days >= 0 && days <= 30;
    }).length,
    totalAmountRub: sum('totalAmountRub'),
    progressPct: rows.length ? sum('progressPct') / rows.length : 0,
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

export default buildContractsDeadlines;
