import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import buildContractsFinance from '../reports/contractsFinance.js';
import buildContractsDeadlines from '../reports/contractsDeadlines.js';
import buildContractsRequisites from '../reports/contractsRequisites.js';

type Row = Record<string, proposed_ReportCellValue>;

function portWith(input: {
  entities?: Record<string, proposed_ReportEntity[]>;
  rows?: Record<string, Row[]>;
}): proposed_ReportDataPort {
  return {
    async listEntities(typeCode) {
      return input.entities?.[typeCode] ?? [];
    },
    async listRows(table) {
      return input.rows?.[table] ?? [];
    },
  };
}

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const port = portWith({
  entities: {
    engine: [
      { id: 'e1', typeCode: 'engine', attrs: { contract_id: 'k1', status_repaired: true } },
      { id: 'e2', typeCode: 'engine', attrs: { contract_id: 'k1', status_repair_started: true } },
      { id: 'e3', typeCode: 'engine', attrs: { contract_id: 'k2', status_repair_started: true } },
      { id: 'e4', typeCode: 'engine', attrs: { contract_id: 'k3', status_customer_sent: true } },
    ],
  },
  // Договоры и контрагенты читаются из строгих таблиц v3 (не из EAV).
  rows: {
    erp_contracts: [
      {
        id: 'k1',
        number: 'Д-1',
        internal_number: 'ВН-1',
        signed_at: null,
        due_at: null,
        customer_id: 'cp1',
        goz_igk: 'ИГК-1',
        goz_separate_account_number: '40702810900000000001',
        sections_json: JSON.stringify({
          primary: {
            number: 'Д-1',
            signedAt: now - 10 * DAY,
            dueAt: now + 10 * DAY,
            internalNumber: 'ВН-1',
            customerId: 'cp1',
            kind: 'civil',
            engineBrands: [{ qty: 2, unitPrice: 1000 }],
            parts: [{ qty: 1, unitPrice: 500 }],
          },
          addons: [
            {
              number: 'ДС 1',
              dueAt: now + 40 * DAY,
              engineBrands: [{ qty: 1, unitPrice: 1000 }],
              parts: [],
            },
          ],
        }),
        deleted_at: null,
      },
      {
        id: 'k2',
        number: 'Д-2',
        internal_number: 'ВН-2',
        signed_at: now - 5 * DAY,
        due_at: now - 5 * DAY,
        customer_id: 'cust1',
        goz_igk: '',
        goz_separate_account_number: '',
        sections_json: null,
        deleted_at: null,
      },
      {
        id: 'k3',
        number: 'Д-3',
        internal_number: 'ВН-3',
        signed_at: null,
        due_at: null,
        customer_id: 'cp1',
        goz_igk: 'ИГК-3',
        goz_separate_account_number: '',
        sections_json: JSON.stringify({
          primary: {
            number: 'Д-3',
            signedAt: now - 100 * DAY,
            dueAt: now - 1 * DAY,
            internalNumber: 'ВН-3',
            customerId: 'cp1',
            kind: 'military',
            engineBrands: [{ qty: 1, unitPrice: 100 }],
            parts: [],
          },
          addons: [],
        }),
        deleted_at: null,
      },
      {
        id: 'k4',
        number: 'Д-4',
        internal_number: '',
        signed_at: null,
        due_at: null,
        customer_id: '',
        goz_igk: '',
        goz_separate_account_number: '',
        sections_json: null,
        deleted_at: null,
      },
    ],
    erp_counterparties: [
      { id: 'cp1', name: 'ООО Ромашка', inn: '7700000000', deleted_at: null },
      { id: 'cust1', name: 'Заказчик Один', inn: '', deleted_at: null },
    ],
  },
});

test('contracts_finance: суммы разделов, прогресс, статусы и реквизиты', async () => {
  const result = await buildContractsFinance(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'contracts_finance');
  assert.deepEqual(
    result.rows.map((row) => [
      row.contractLabel,
      row.internalNumber,
      row.counterpartyLabel,
      row.kindLabel,
      row.totalQty,
      row.totalAmountRub,
      row.progressPct,
      row.igk,
      row.separateAccount,
    ]),
    [
      ['Д-1', 'ВН-1', 'ООО Ромашка', 'Гражданский', 4, 3500, 55, 'ИГК-1', '40702810900000000001'],
      ['Д-2', 'ВН-2', 'Заказчик Один', 'ГОЗ', 0, 0, 40, '', ''],
      ['Д-3', 'ВН-3', 'ООО Ромашка', 'ГОЗ', 1, 100, 100, 'ИГК-3', ''],
      ['Д-4', '', '(не указан)', 'ГОЗ', 0, 0, 0, '', ''],
    ],
  );
  assert.deepEqual(result.totals, {
    contracts: 4,
    totalQty: 5,
    totalAmountRub: 3600,
    progressPct: 48.75,
    withIgk: 2,
    withoutIgk: 2,
    withSeparateAccount: 1,
    withoutSeparateAccount: 3,
  });

  const overdue = await buildContractsFinance(port, { status: 'overdue' });
  assert.equal(overdue.ok, true);
  if (!overdue.ok) return;
  assert.deepEqual(
    overdue.rows.map((row) => row.contractLabel),
    ['Д-2'],
  );

  const completed = await buildContractsFinance(port, { status: 'completed' });
  assert.equal(completed.ok, true);
  if (!completed.ok) return;
  assert.deepEqual(
    completed.rows.map((row) => row.contractLabel),
    ['Д-3'],
  );

  const noDue = await buildContractsFinance(port, { dueState: 'no_due' });
  assert.equal(noDue.ok, true);
  if (!noDue.ok) return;
  assert.deepEqual(
    noDue.rows.map((row) => row.contractLabel),
    ['Д-4'],
  );

  const withIgk = await buildContractsFinance(port, { igkState: 'with' });
  assert.equal(withIgk.ok, true);
  if (!withIgk.ok) return;
  assert.deepEqual(
    withIgk.rows.map((row) => row.contractLabel),
    ['Д-1', 'Д-3'],
  );

  const withSeparate = await buildContractsFinance(port, { separateAccountState: 'with' });
  assert.equal(withSeparate.ok, true);
  if (!withSeparate.ok) return;
  assert.deepEqual(
    withSeparate.rows.map((row) => row.contractLabel),
    ['Д-1'],
  );

  const byCounterparty = await buildContractsFinance(port, { counterpartyIds: ['cp1'] });
  assert.equal(byCounterparty.ok, true);
  if (!byCounterparty.ok) return;
  assert.deepEqual(
    byCounterparty.rows.map((row) => row.contractLabel),
    ['Д-1', 'Д-3'],
  );
  assert.deepEqual(byCounterparty.totals, {
    contracts: 2,
    totalQty: 5,
    totalAmountRub: 3600,
    progressPct: 77.5,
    withIgk: 2,
    withoutIgk: 0,
    withSeparateAccount: 1,
    withoutSeparateAccount: 1,
  });
});

test('contracts_deadlines: сортировка по сроку, риски и фильтры прогресса', async () => {
  const result = await buildContractsDeadlines(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'contracts_deadlines');
  assert.deepEqual(
    result.rows.map((row) => [row.contractLabel, row.daysLeft, row.riskLabel, row.progressPct]),
    [
      ['Д-2', -5, 'Просрочен', 40],
      ['Д-3', -1, 'Просрочен', 100],
      ['Д-4', null, 'Без срока', 0],
      ['Д-1', 40, 'Средний (<= 90 дн.)', 55],
    ],
  );
  assert.deepEqual(result.totals, {
    contracts: 4,
    overdueContracts: 2,
    dueSoonContracts: 1,
    totalAmountRub: 3600,
    progressPct: 48.75,
  });

  const completed = await buildContractsDeadlines(port, { progressState: 'completed' });
  assert.equal(completed.ok, true);
  if (!completed.ok) return;
  assert.deepEqual(
    completed.rows.map((row) => row.contractLabel),
    ['Д-3'],
  );

  const noProgress = await buildContractsDeadlines(port, { progressState: 'no_progress' });
  assert.equal(noProgress.ok, true);
  if (!noProgress.ok) return;
  assert.deepEqual(
    noProgress.rows.map((row) => row.contractLabel),
    ['Д-4'],
  );

  const inProgress = await buildContractsDeadlines(port, { progressState: 'in_progress' });
  assert.equal(inProgress.ok, true);
  if (!inProgress.ok) return;
  assert.deepEqual(
    inProgress.rows.map((row) => row.contractLabel),
    ['Д-2', 'Д-1'],
  );

  const overdue = await buildContractsDeadlines(port, { dueState: 'overdue' });
  assert.equal(overdue.ok, true);
  if (!overdue.ok) return;
  assert.deepEqual(
    overdue.rows.map((row) => row.contractLabel),
    ['Д-2', 'Д-3'],
  );

  const due90 = await buildContractsDeadlines(port, { dueState: 'due_90' });
  assert.equal(due90.ok, true);
  if (!due90.ok) return;
  assert.deepEqual(
    due90.rows.map((row) => row.contractLabel),
    ['Д-1'],
  );

  const period = await buildContractsDeadlines(port, {
    startMs: now - 6 * DAY,
    endMs: now + DAY,
  });
  assert.equal(period.ok, true);
  if (!period.ok) return;
  assert.deepEqual(
    period.rows.map((row) => row.contractLabel),
    ['Д-2', 'Д-4'],
  );

  // Фильтр контрагентов страницы `deadlines` (поле `multiselect`): массив id.
  const byCounterparty = await buildContractsDeadlines(port, { counterpartyIds: ['cp1'] });
  assert.equal(byCounterparty.ok, true);
  if (!byCounterparty.ok) return;
  assert.deepEqual(
    byCounterparty.rows.map((row) => [row.contractLabel, row.counterpartyLabel]),
    [
      ['Д-3', 'ООО Ромашка'],
      ['Д-1', 'ООО Ромашка'],
    ],
  );

  const twoCounterparties = await buildContractsDeadlines(port, {
    counterpartyIds: ['cp1', 'cust1'],
  });
  assert.equal(twoCounterparties.ok, true);
  if (!twoCounterparties.ok) return;
  assert.deepEqual(
    twoCounterparties.rows.map((row) => row.contractLabel),
    ['Д-2', 'Д-3', 'Д-1'],
  );

  // Неизвестный id и договор без контрагента в выборку не попадают.
  const unknownCounterparty = await buildContractsDeadlines(port, {
    counterpartyIds: ['нет-такого'],
  });
  assert.equal(unknownCounterparty.ok, true);
  if (!unknownCounterparty.ok) return;
  assert.deepEqual(unknownCounterparty.rows, []);
});

test('contracts_requisites: полнота реквизитов, фильтры и суммы', async () => {
  const result = await buildContractsRequisites(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'contracts_requisites');
  assert.deepEqual(
    result.rows.map((row) => [row.contractLabel, row.igk, row.separateAccount, row.requisitesState]),
    [
      ['Д-1', 'ИГК-1', '40702810900000000001', 'Полные'],
      ['Д-2', '', '', 'Неполные'],
      ['Д-3', 'ИГК-3', '', 'Неполные'],
      ['Д-4', '', '', 'Неполные'],
    ],
  );
  assert.deepEqual(result.totals, {
    contracts: 4,
    withIgk: 2,
    withoutIgk: 2,
    withSeparateAccount: 1,
    withoutSeparateAccount: 3,
    totalAmountRub: 3600,
  });

  const withIgk = await buildContractsRequisites(port, { igkState: 'with' });
  assert.equal(withIgk.ok, true);
  if (!withIgk.ok) return;
  assert.deepEqual(
    withIgk.rows.map((row) => row.contractLabel),
    ['Д-1', 'Д-3'],
  );

  const withoutSeparate = await buildContractsRequisites(port, {
    separateAccountState: 'without',
  });
  assert.equal(withoutSeparate.ok, true);
  if (!withoutSeparate.ok) return;
  assert.deepEqual(
    withoutSeparate.rows.map((row) => row.contractLabel),
    ['Д-2', 'Д-3', 'Д-4'],
  );

  const selected = await buildContractsRequisites(port, { contractIds: ['k1'] });
  assert.equal(selected.ok, true);
  if (!selected.ok) return;
  assert.equal(selected.rows.length, 1);
  assert.equal(selected.rows[0]?.totalAmountRub, 3500);
  assert.equal(selected.rows[0]?.kindLabel, 'Гражданский');
});
