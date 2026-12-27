import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportCellValue,
  proposed_ReportDataPort,
  proposed_ReportEntity,
} from '@matrica4/contract';
import buildEngineFlow from '../reports/engineFlowByCounterparty.js';
import {
  engineSectionToken,
  isShippingFlagSet,
  resolveEngineFlowState,
} from '../reports/engineHelpers.js';

type Row = Record<string, proposed_ReportCellValue>;

function entity(id: string, typeCode: string, attrs: Record<string, unknown>): proposed_ReportEntity {
  return { id, typeCode, attrs };
}

function portWith(
  entities: Record<string, proposed_ReportEntity[]>,
  rows: Record<string, Row[]>,
): proposed_ReportDataPort {
  return {
    async listEntities(typeCode: string): Promise<readonly proposed_ReportEntity[]> {
      const found = entities[typeCode];
      if (!found) throw new Error(`тип ${typeCode} не разрешён`);
      return found;
    },
    async listRows(table: string) {
      const found = rows[table];
      if (!found) throw new Error(`таблица ${table} не разрешена`);
      return found;
    },
  };
}

const ARRIVAL_2025 = Date.parse('2025-06-15T12:00:00Z');
const ARRIVAL_2024 = Date.parse('2024-03-10T12:00:00Z');
const SHIPPED_AT = Date.parse('2025-07-01T12:00:00Z');

function makePort(): proposed_ReportDataPort {
  return portWith(
    {
      engine: [
        // На заводе, ремонт не начат.
        entity('e1', 'engine', {
          engine_number: 'ДВ-0001',
          contract_id: 'k1',
          engine_brand_id: 'b1',
          arrival_date: ARRIVAL_2025,
        }),
        // Отгружен заказчику.
        entity('e2', 'engine', {
          engine_number: 'ДВ-0002',
          contract_id: 'k1',
          engine_brand_id: 'b1',
          arrival_date: ARRIVAL_2025,
          status_customer_sent: true,
          status_customer_sent_date: SHIPPED_AT,
        }),
        // Утиль на заводе, марка только текстом.
        entity('e3', 'engine', {
          engine_number: 'ДВ-0003',
          contract_id: 'k2',
          engine_brand_id: 'b2',
          engine_brand: 'КАМАЗ-740',
          arrival_date: ARRIVAL_2024,
          status_scrap_confirmed: true,
        }),
        // Утиль отправлен (rework), даты прихода нет.
        entity('e4', 'engine', {
          engine_number: 'ДВ-0004',
          contract_id: 'k2',
          engine_brand_id: 'b2',
          engine_brand: 'КАМАЗ-740',
          status_rework_sent: true,
        }),
        // Допсоглашение, ремонт начат.
        entity('e5', 'engine', {
          engine_number: 'ДВ-0005',
          contract_id: 'k1',
          contract_section_number: 'ДС 2',
          engine_brand_id: 'b1',
          arrival_date: ARRIVAL_2025,
          status_repair_started: true,
        }),
      ],
      engine_brand: [entity('b1', 'engine_brand', { name: 'ЯМЗ-534' })],
      // Поставщики остались на EAV: отчёт не должен падать без них.
      counterparty: [],
      customer: [],
    },
    {
      erp_contracts: [
        {
          id: 'k1',
          number: 'Д-1',
          customer_id: 'cp1',
          sections_json: JSON.stringify({ primary: { number: 'Д-1', customerId: 'cp1' }, addons: [] }),
          deleted_at: null,
        },
        { id: 'k2', number: 'Д-2', customer_id: 'cp2', sections_json: null, deleted_at: null },
      ],
      erp_counterparties: [
        { id: 'cp1', name: 'ООО «Ромашка»', inn: '7700000000', deleted_at: null },
        { id: 'cp2', name: 'АО «Астра»', inn: '7700000001', deleted_at: null },
      ],
    },
  );
}

test('движение двигателей: счётчики, инварианты, иерархия и сноски', async () => {
  const result = await buildEngineFlow(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'engine_flow_by_counterparty');
  assert.equal(result.columns.length, 12);

  // Инварианты методики: A = S + R + F, F = SF + IR.
  const totals = result.totals ?? {};
  assert.equal(totals.arrivedQty, 5);
  assert.equal(totals.shippedQty, 1);
  assert.equal(totals.scrapQty, 2);
  assert.equal(totals.atFactoryQty, 3);
  assert.equal(totals.arrivedQty, totals.shippedQty! + 1 + totals.atFactoryQty!);
  assert.equal(totals.years, 3);
  assert.equal(totals.counterparties, 2);
  assert.equal(totals.contracts, 3);

  // Годы по убыванию, «Без даты прихода» всегда последним.
  assert.deepEqual(
    [...new Set(result.rows.map((row) => String(row.yearLabel)))],
    ['2025', '2024', 'Без даты прихода'],
  );

  const shipped = result.rows.find((row) => row.shippedQty === 1);
  assert.equal(shipped?.counterpartyLabel, 'ООО «Ромашка»');
  assert.equal(shipped?.engineBrand, 'ЯМЗ-534');
  assert.equal(shipped?.contractFullLabel, 'Д-1');

  const addon = result.rows.find((row) => row.contractShortLabel === 'Д-1 / ДС 2');
  assert.equal(addon?.inRepairQty, 1);
  assert.equal(addon?.contractFullLabel, 'Д-1');

  const scrapAtFactory = result.rows.find((row) => row.scrapAtFactoryQty === 1);
  assert.equal(scrapAtFactory?.engineBrand, 'КАМАЗ-740');
  assert.equal(scrapAtFactory?.counterpartyLabel, 'АО «Астра»');

  const scrapSent = result.rows.find((row) => row.scrapSentQty === 1);
  assert.equal(scrapSent?.yearLabel, 'Без даты прихода');

  // Служебные ключи группировки печатной формы в колонки не попадают.
  assert.equal(result.columns.some((column) => column.key.startsWith('_')), false);
  assert.equal(typeof result.rows[0]?._yearKey, 'string');

  assert.equal(result.footerNotes?.length, 6);
  assert.ok(result.footerNotes?.some((note) => note.includes('Доля утиля: 40.0%')));
  assert.equal(result.printLayout?.sections?.brandSummary, true);
  assert.equal(result.printLayout?.sections?.contractSubtotals, true);
});

test('движение двигателей: фильтры', async () => {
  const port = makePort();

  const scrapOnly = await buildEngineFlow(port, { scrapFilter: 'yes' });
  assert.equal(scrapOnly.ok, true);
  if (scrapOnly.ok) assert.equal(scrapOnly.totals?.arrivedQty, 2);

  const onSite = await buildEngineFlow(port, { onSiteFilter: 'yes' });
  assert.equal(onSite.ok, true);
  if (onSite.ok) assert.equal(onSite.totals?.atFactoryQty, 3);

  const repairActive = await buildEngineFlow(port, { repairActiveFilter: 'yes' });
  assert.equal(repairActive.ok, true);
  if (repairActive.ok) {
    assert.equal(repairActive.rows.length, 1);
    assert.equal(repairActive.rows[0]?.contractShortLabel, 'Д-1 / ДС 2');
  }

  const addons = await buildEngineFlow(port, { contractSectionFilter: 'addon' });
  assert.equal(addons.ok, true);
  if (addons.ok) assert.equal(addons.totals?.arrivedQty, 1);

  const byBrand = await buildEngineFlow(port, { brandIds: ['b2'] });
  assert.equal(byBrand.ok, true);
  if (byBrand.ok) assert.equal(byBrand.totals?.arrivedQty, 2);

  const byNumber = await buildEngineFlow(port, { engineNumberQuery: '0005' });
  assert.equal(byNumber.ok, true);
  if (byNumber.ok) assert.equal(byNumber.totals?.arrivedQty, 1);

  const byContract = await buildEngineFlow(port, { contractIds: ['k2'] });
  assert.equal(byContract.ok, true);
  if (byContract.ok) assert.equal(byContract.totals?.counterparties, 1);

  const arrivalPeriod = await buildEngineFlow(port, {
    arrivalStartMs: Date.parse('2025-01-01T00:00:00Z'),
    arrivalEndMs: Date.parse('2025-12-31T00:00:00Z'),
  });
  assert.equal(arrivalPeriod.ok, true);
  // Двигатель без даты прихода при заданном периоде отсекается.
  if (arrivalPeriod.ok) assert.equal(arrivalPeriod.totals?.arrivedQty, 3);

  const shippingPeriod = await buildEngineFlow(port, {
    shippingStartMs: Date.parse('2025-06-01T00:00:00Z'),
    shippingEndMs: Date.parse('2025-12-31T00:00:00Z'),
  });
  assert.equal(shippingPeriod.ok, true);
  if (shippingPeriod.ok) assert.equal(shippingPeriod.totals?.arrivedQty, 1);

  const asc = await buildEngineFlow(port, { yearOrder: 'asc' });
  assert.equal(asc.ok, true);
  if (asc.ok) {
    assert.deepEqual(
      [...new Set(asc.rows.map((row) => String(row.yearLabel)))],
      ['2024', '2025', 'Без даты прихода'],
    );
  }

  const layout = await buildEngineFlow(port, {
    showBrandSummary: false,
    printLayout: { basePx: 12, hidden: ['yearLabel', 'shippedQty'] },
  });
  assert.equal(layout.ok, true);
  if (layout.ok) {
    assert.equal(layout.printLayout?.basePx, 12);
    assert.equal(layout.printLayout?.sections?.brandSummary, false);
    // Обязательные колонки иерархии скрыть нельзя.
    assert.deepEqual(layout.printLayout?.hidden, ['shippedQty']);
  }
});

test('хелперы двигателей: состояние, раздел и флаги отгрузки', () => {
  const atFactory = resolveEngineFlowState({ arrival_date: 10, status_repair_started: true });
  assert.equal(atFactory.atFactory, true);
  assert.equal(atFactory.inRepair, true);
  assert.equal(atFactory.repairActive, true);
  assert.equal(atFactory.shipped, false);

  const shipped = resolveEngineFlowState({ status_customer_accepted: 'true' });
  assert.equal(shipped.leftFactory, true);
  assert.equal(shipped.shipped, true);
  assert.equal(shipped.atFactory, false);

  // Строка '1' флагом отгрузки не считается (как в v3), а EAV-флагом статуса — да.
  assert.equal(isShippingFlagSet('1'), false);
  assert.equal(isShippingFlagSet(1), true);
  const notShipped = resolveEngineFlowState({ status_customer_sent: '1' });
  assert.equal(notShipped.leftFactory, false);

  const scrapSent = resolveEngineFlowState({ status_rework_sent: true, arrival_date: 5 });
  assert.equal(scrapSent.scrap, true);
  assert.equal(scrapSent.leftFactory, true);
  assert.equal(scrapSent.scrapSent, true);
  assert.equal(scrapSent.scrapAtFactory, false);

  assert.deepEqual(engineSectionToken('ДС 2'), { token: 'ДС 2', isAddon: true });
  assert.deepEqual(engineSectionToken('  дс   3 '), { token: 'дс 3', isAddon: true });
  assert.deepEqual(engineSectionToken('727/ГОЗ-24'), { token: '727/ГОЗ-24', isAddon: false });
  assert.deepEqual(engineSectionToken(''), { token: '', isAddon: false });
});
