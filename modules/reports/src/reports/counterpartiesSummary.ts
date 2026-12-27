import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  STATUS_CODES,
  asNumber,
  asStringArray,
  collectContractEngineQty,
  collectContractTotals,
  computeObjectProgress,
  isEavFlagSet,
  msToDate,
  normalizeText,
  readPeriod,
} from './shared.js';
import { UNKNOWN_COUNTERPARTY_LABEL } from './counterpartyOptions.js';
import { loadStrictContracts, loadStrictCounterparties } from './strictContracts.js';

/**
 * Отчёт «Контрагенты: сводка по контрактам» (перенос `counterparties_summary` v3):
 * контракты в периоде по дате подписания, сумма и число двигателей по разделам,
 * средний прогресс двигателей по статусам.
 */

const REPORT_ID = 'counterparties_summary';
const REPORT_TITLE = 'Контрагенты: сводка по контрактам';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'counterpartyName', label: 'Контрагент' },
  { key: 'inn', label: 'ИНН' },
  { key: 'contractsCount', label: 'Контрактов, шт.', kind: 'number', align: 'right' },
  { key: 'enginesCount', label: 'Двигателей, шт.', kind: 'number', align: 'right' },
  { key: 'totalAmountRub', label: 'Сумма контрактов (руб)', kind: 'number', align: 'right' },
  { key: 'progressPct', label: 'Прогресс, %', kind: 'number', align: 'right' },
];

interface CounterpartyAcc {
  counterpartyName: string;
  inn: string;
  contractsCount: number;
  enginesCount: number;
  totalAmountRub: number;
  progressSum: number;
  progressWeight: number;
}

const buildCounterpartiesSummary: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const counterpartyFilter = asStringArray(filters?.counterpartyIds);
  // Договоры и контрагенты — строгие таблицы; двигатели остаются на EAV до B4/B5 в v3.
  const [engines, contracts, counterparties] = await Promise.all([
    data.listEntities('engine'),
    loadStrictContracts(data),
    loadStrictCounterparties(data),
  ]);

  const progressByContract = new Map<string, { sum: number; count: number }>();
  for (const engine of engines) {
    const attrs = engine.attrs ?? {};
    const contractId = normalizeText(attrs.contract_id, '');
    if (!contractId) continue;
    const statusFlags: Partial<Record<(typeof STATUS_CODES)[number], boolean>> = {};
    for (const code of STATUS_CODES) statusFlags[code] = isEavFlagSet(attrs[code]);
    const progress = computeObjectProgress(statusFlags);
    const current = progressByContract.get(contractId) ?? { sum: 0, count: 0 };
    current.sum += progress;
    current.count += 1;
    progressByContract.set(contractId, current);
  }

  const byCounterparty = new Map<string, CounterpartyAcc>();
  for (const contract of contracts) {
    const attrs = contract.attrs ?? {};
    const { sections, totalAmountRub } = collectContractTotals(attrs);
    const signedAt = sections.primary.signedAt ?? asNumber(attrs.date);
    if (signedAt != null) {
      if (period.startMs != null && signedAt < period.startMs) continue;
      if (signedAt > period.endMs) continue;
    } else if (period.startMs != null) {
      continue;
    }

    const counterpartyId = normalizeText(
      sections.primary.customerId ?? attrs.customer_id,
      '',
    );
    if (
      counterpartyFilter.length > 0 &&
      (!counterpartyId || !counterpartyFilter.includes(counterpartyId))
    ) {
      continue;
    }
    const counterpartyName = counterpartyId
      ? counterparties.nameOf(counterpartyId)
      : UNKNOWN_COUNTERPARTY_LABEL;
    const inn = counterparties.innOf(counterpartyId);
    const counterpartyKey = counterpartyId || `name:${counterpartyName.toLowerCase()}`;
    const contractAmount =
      totalAmountRub > 0
        ? totalAmountRub
        : Math.max(0, asNumber(attrs.contract_amount_rub) ?? 0);
    const engineQty = collectContractEngineQty(attrs);
    const progress = progressByContract.get(contract.id) ?? { sum: 0, count: 0 };
    const current = byCounterparty.get(counterpartyKey) ?? {
      counterpartyName,
      inn,
      contractsCount: 0,
      enginesCount: 0,
      totalAmountRub: 0,
      progressSum: 0,
      progressWeight: 0,
    };
    current.contractsCount += 1;
    current.enginesCount += engineQty;
    current.totalAmountRub += contractAmount;
    current.progressSum += progress.sum;
    current.progressWeight += progress.count;
    if (!current.inn && inn) current.inn = inn;
    byCounterparty.set(counterpartyKey, current);
  }

  const rows: proposed_ReportRow[] = Array.from(byCounterparty.values())
    .map((row) => ({
      counterpartyName: row.counterpartyName,
      inn: row.inn,
      contractsCount: row.contractsCount,
      enginesCount: row.enginesCount,
      totalAmountRub: Math.round(row.totalAmountRub * 100) / 100,
      progressPct: row.progressWeight > 0 ? row.progressSum / row.progressWeight : 0,
    }))
    .sort((a, b) =>
      String(a.counterpartyName ?? '').localeCompare(String(b.counterpartyName ?? ''), 'ru'),
    );

  const totalProgressSum = Array.from(byCounterparty.values()).reduce(
    (acc, row) => acc + row.progressSum,
    0,
  );
  const totalProgressWeight = Array.from(byCounterparty.values()).reduce(
    (acc, row) => acc + row.progressWeight,
    0,
  );
  const totals: proposed_ReportTotals = {
    counterparties: rows.length,
    contracts: rows.reduce((acc, row) => acc + Number(row.contractsCount ?? 0), 0),
    engines: rows.reduce((acc, row) => acc + Number(row.enginesCount ?? 0), 0),
    totalAmountRub: rows.reduce((acc, row) => acc + Number(row.totalAmountRub ?? 0), 0),
    progressPct: totalProgressWeight > 0 ? totalProgressSum / totalProgressWeight : 0,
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

export default buildCounterpartiesSummary;
