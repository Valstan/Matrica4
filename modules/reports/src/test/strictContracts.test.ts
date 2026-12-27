import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import {
  loadStrictContracts,
  loadStrictCounterparties,
  loadStrictPaymentSlots,
  loadStrictPayments,
} from '../reports/strictContracts.js';
import buildContractsPayments from '../reports/contractsPayments.js';

type Row = Record<string, proposed_ReportCellValue>;

function portWith(rows: Record<string, Row[]>): proposed_ReportDataPort {
  return {
    async listEntities(_typeCode: string): Promise<readonly proposed_ReportEntity[]> {
      return [];
    },
    async listRows(table: string) {
      const found = rows[table];
      if (!found) throw new Error(`таблица ${table} не разрешена`);
      return found;
    },
  };
}

test('строгие договоры: колонки → атрибуты, soft-delete отсекается, JSON парсится', async () => {
  const port = portWith({
    erp_contracts: [
      {
        id: 'k1',
        number: 'Д-1',
        internal_number: 'ВН-1',
        signed_at: 1000,
        due_at: 2000,
        customer_id: 'cp1',
        goz_igk: 'ИГК-1',
        goz_separate_account_number: '40702810900000000001',
        sections_json: JSON.stringify({ primary: { number: 'Д-1', kind: 'civil' }, addons: [] }),
        sync_status: 'synced',
        last_server_seq: 42,
        deleted_at: null,
      },
      { id: 'k2', number: 'Д-2', sections_json: 'не-json', deleted_at: null },
      { id: 'k3', number: 'Удалён', sections_json: null, deleted_at: 123 },
    ],
  });

  const contracts = await loadStrictContracts(port);
  assert.deepEqual(contracts.map((contract) => contract.id), ['k1', 'k2']);
  const first = contracts[0];
  assert.equal(first?.typeCode, 'contract');
  assert.equal(first?.attrs.number, 'Д-1');
  assert.equal(first?.attrs.internal_number, 'ВН-1');
  assert.equal(first?.attrs.date, 1000);
  assert.equal(first?.attrs.due_date, 2000);
  assert.equal(first?.attrs.customer_id, 'cp1');
  assert.equal(first?.attrs.igk, 'ИГК-1');
  assert.equal(first?.attrs.separate_account, '40702810900000000001');
  assert.deepEqual(first?.attrs.contract_sections, { primary: { number: 'Д-1', kind: 'civil' }, addons: [] });
  // Служебные колонки синка в атрибуты не попадают.
  assert.equal(first?.attrs.sync_status, undefined);
  assert.equal(first?.attrs.last_server_seq, undefined);
  // Кривой JSON не роняет читателя.
  assert.equal(contracts[1]?.attrs.contract_sections, null);
});

test('строгие контрагенты: подпись, ИНН, удалённые строки и неизвестный id', async () => {
  const port = portWith({
    erp_counterparties: [
      { id: 'cp1', name: 'ООО Ромашка', inn: '7700000000', deleted_at: null },
      { id: 'cp2', name: '  ', inn: '', deleted_at: null },
      { id: 'cp3', name: 'Удалён', inn: '7700000002', deleted_at: 5 },
    ],
  });
  const lookup = await loadStrictCounterparties(port);
  assert.equal(lookup.nameOf('cp1'), 'ООО Ромашка');
  assert.equal(lookup.innOf('cp1'), '7700000000');
  assert.equal(lookup.nameOf('cp2'), '(не указан)');
  assert.equal(lookup.nameOf('cp3'), '(не указан)');
  assert.equal(lookup.innOf('cp3'), '');
  assert.equal(lookup.nameOf(''), '(не указан)');
});

test('строгие платежи: слоты и строки, копейки, фильтры и totals', async () => {
  const port = portWith({
    erp_contracts: [
      { id: 'k1', number: 'Д-1', customer_id: 'cp1', sections_json: null, deleted_at: null },
      { id: 'k2', number: 'Д-2', customer_id: 'cp1', sections_json: null, deleted_at: null },
    ],
    erp_counterparties: [{ id: 'cp1', name: 'ООО Ромашка', inn: '7700000000', deleted_at: null }],
    erp_contract_payment_slots: [
      {
        id: 's1',
        contract_id: 'k1',
        section_key: 'primary',
        engine_brand_id: 'b1',
        engine_id: null,
        contract_price_kop: 100000,
        deleted_at: null,
      },
      { id: 's2', contract_id: 'k2', section_key: 'ДС 1', engine_brand_id: null, deleted_at: null },
      { id: 's3', contract_id: 'k1', section_key: 'primary', deleted_at: 7 },
    ],
    erp_contract_payments: [
      { id: 'p1', slot_id: 's1', date: '2026-01-10', amount_kop: 50000, kind: 'advance', note: 'Аванс 50%', countdown_start: true, deleted_at: null },
      { id: 'p2', slot_id: 's1', date: '2026-02-15', amount_kop: 50000, kind: 'final', note: '', countdown_start: false, deleted_at: null },
      { id: 'p3', slot_id: 's2', date: '2026-03-01', amount_kop: 250000, kind: 'contract_price', note: null, countdown_start: 0, deleted_at: null },
      { id: 'p4', slot_id: 's1', date: '2026-04-01', amount_kop: 1000, kind: 'advance', deleted_at: 9 },
      { id: 'p5', slot_id: 'нет-слота', date: '2026-05-01', amount_kop: 1000, kind: 'advance', deleted_at: null },
      { id: 'p6', slot_id: 's3', date: '2026-06-01', amount_kop: 1000, kind: 'advance', deleted_at: null },
    ],
  });

  const slots = await loadStrictPaymentSlots(port);
  const payments = await loadStrictPayments(port);
  assert.deepEqual(slots.map((slot) => slot.id), ['s1', 's2']);
  assert.equal(payments.length, 5);
  assert.equal(payments[0]?.amountKop, 50000);
  assert.equal(payments[0]?.countdownStart, true);

  const result = await buildContractsPayments(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'contracts_payments');
  assert.deepEqual(
    result.rows.map((row) => [row.contractLabel, row.sectionKey, row.kindLabel, row.date, row.amountRub]),
    [
      ['Д-1', 'primary', 'Аванс', '2026-01-10', 500],
      ['Д-1', 'primary', 'Окончательный расчёт', '2026-02-15', 500],
      ['Д-2', 'ДС 1', 'Цена договора', '2026-03-01', 2500],
    ],
  );
  // Удалённые строки, платежи без слота и слоты удалённого договора не попадают.
  assert.deepEqual(result.totals, {
    payments: 3,
    totalAmountRub: 3500,
    contractPrice: 1,
    advance: 1,
    extraAdvance: 0,
    final: 1,
    countdownStarts: 1,
  });
  assert.equal(result.rows[0]?.counterpartyLabel, 'ООО Ромашка');
  assert.equal(result.rows[0]?.countdownStart, 'Да');
  assert.equal(result.rows[2]?.brandLabel, '—');

  const byKind = await buildContractsPayments(port, { kinds: ['advance'] });
  assert.equal(byKind.ok, true);
  if (!byKind.ok) return;
  assert.equal(byKind.rows.length, 1);

  const byContract = await buildContractsPayments(port, { contractIds: ['k2'] });
  assert.equal(byContract.ok, true);
  if (!byContract.ok) return;
  assert.deepEqual(byContract.rows.map((row) => row.contractLabel), ['Д-2']);

  const period = await buildContractsPayments(port, {
    startMs: Date.parse('2026-02-01T00:00:00Z'),
    endMs: Date.parse('2026-02-28T00:00:00Z'),
  });
  assert.equal(period.ok, true);
  if (!period.ok) return;
  assert.deepEqual(period.rows.map((row) => row.date), ['2026-02-15']);
});
