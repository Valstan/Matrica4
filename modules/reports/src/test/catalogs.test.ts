import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  proposed_ReportDataPort,
  proposed_ReportEntity,
  proposed_ReportFilters,
} from '@matrica4/contract';
import buildOrganizationStructure from '../reports/organizationStructure.js';
import buildToolsInventory from '../reports/toolsInventory.js';
import buildServicesPricelist from '../reports/servicesPricelist.js';

function portWith(input: {
  entities?: Record<string, proposed_ReportEntity[]>;
  rows?: Record<string, Array<Record<string, string | number | boolean | null>>>;
  rejectRows?: boolean;
}): proposed_ReportDataPort {
  return {
    async listEntities(typeCode) {
      return input.entities?.[typeCode] ?? [];
    },
    async listRows(table) {
      if (input.rejectRows) throw new Error(`таблица ${table} не разрешена`);
      return input.rows?.[table] ?? [];
    },
  };
}

test('organization_structure: цеха, подразделения, неактивные и пустые', async () => {
  const port = portWith({
    entities: {
      employee: [
        { id: 'e1', typeCode: 'employee', attrs: { workshop_id: 'w1', employment_status: 'working' } },
        { id: 'e2', typeCode: 'employee', attrs: { workshop_id: 'w1', employment_status: 'fired' } },
        { id: 'e3', typeCode: 'employee', attrs: { department_id: 'd1', employment_status: 'работает' } },
        { id: 'e4', typeCode: 'employee', attrs: { employment_status: 'working' } },
        { id: 'e5', typeCode: 'employee', attrs: { workshop_id: 'w2', employment_status: 'decret' } },
      ],
      department: [
        { id: 'd1', typeCode: 'department', attrs: { name: 'Офис', code: 'D-1' } },
        { id: 'd2', typeCode: 'department', attrs: { name: 'Склад', code: 'D-2' } },
      ],
    },
    rows: {
      directory_workshops: [
        { id: 'w1', code: 'W-1', name: 'Цех 1', is_active: 1, display_order: 1, deleted_at: null },
        { id: 'w2', code: 'W-2', name: 'Цех 2', is_active: 0, display_order: 2, deleted_at: null },
        { id: 'w3', code: 'W-3', name: 'Удалённый', is_active: 1, deleted_at: 1700000000000 },
      ],
    },
  });

  const result = await buildOrganizationStructure(port, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'organization_structure');
  assert.deepEqual(
    result.rows.map((row) => [row.structureKind, row.name, row.employees, row.workingEmployees, row.firedEmployees]),
    [
      ['Подразделение', 'Офис', 1, 1, 0],
      ['Подразделение', 'Склад', 0, 0, 0],
      ['Цех', 'Цех 1', 2, 1, 1],
    ],
  );
  assert.deepEqual(result.totals, {
    structures: 3,
    employees: 3,
    workingEmployees: 2,
    firedEmployees: 1,
  });

  const workshopsOnly = await buildOrganizationStructure(port, {
    structureKind: 'workshop',
    includeInactive: true,
    includeEmpty: false,
  });
  assert.equal(workshopsOnly.ok, true);
  if (!workshopsOnly.ok) return;
  assert.deepEqual(
    workshopsOnly.rows.map((row) => [row.name, row.isActive, row.employees, row.workingEmployees]),
    [
      ['Цех 1', 'Да', 2, 1],
      ['Цех 2', 'Нет', 1, 1],
    ],
  );
  assert.deepEqual(workshopsOnly.totals, {
    structures: 2,
    employees: 3,
    workingEmployees: 2,
    firedEmployees: 1,
  });
});

test('organization_structure: недоступный справочник цехов не роняет отчёт', async () => {
  const port = portWith({
    entities: {
      department: [{ id: 'd1', typeCode: 'department', attrs: { name: 'Офис' } }],
    },
    rejectRows: true,
  });
  const result = await buildOrganizationStructure(port, { structureKind: 'department' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0]?.name, 'Офис');
});

function toolsPort(): proposed_ReportDataPort {
  return portWith({
    entities: {
      department: [{ id: 'd1', typeCode: 'department', attrs: { name: 'Цех 1' } }],
      tool: [
        { id: 't1', typeCode: 'tool', attrs: { name: 'Ключ', tool_number: 'T-1', department_id: 'd1', received_at: 1000 } },
        { id: 't2', typeCode: 'tool', attrs: { name: 'Пресс', tool_number: 'T-2', department_id: 'd1', received_at: 2000, retired_at: 3000, retire_reason: 'износ' } },
        { id: 't3', typeCode: 'tool', attrs: { name: 'Нож', tool_number: 'T-3', department_id: 'd2', department: 'Склад', received_at: 3000 } },
        { id: 't4', typeCode: 'tool', attrs: { name: 'Насос', department_id: 'd1' } },
        { id: 't5', typeCode: 'tool', attrs: { name: 'Дрель', department_id: 'd1', received_at: 500 } },
      ],
    },
  });
}

test('tools_inventory: период, подразделение и статус отбирают строки', async () => {
  const result = await buildToolsInventory(toolsPort(), {
    startMs: 1500,
    endMs: 2500,
    departmentIds: ['d1'],
    status: 'retired',
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'tools_inventory');
  assert.deepEqual(result.rows, [
    {
      toolNumber: 'T-2',
      name: 'Пресс',
      serialNumber: '',
      departmentName: 'Цех 1',
      receivedAt: 2000,
      retiredAt: 3000,
      retireReason: 'износ',
    },
  ]);
  assert.deepEqual(result.totals, { tools: 1, inInventory: 0, retired: 1 });
  assert.match(result.subtitle ?? '', /—/);
});

test('tools_inventory: без периода включает инструменты без даты и считает статусы', async () => {
  const result = await buildToolsInventory(toolsPort(), { status: 'in_inventory' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.rows.length, 4);
  assert.deepEqual(result.totals, { tools: 4, inInventory: 4, retired: 0 });
  const byName = new Map(result.rows.map((row) => [String(row.name), row]));
  assert.equal(byName.get('Нож')?.departmentName, 'Склад');
  assert.equal(byName.get('Насос')?.departmentName, 'Цех 1');
});

test('services_pricelist: привязки, фильтр только с деталями и нормализация цены', async () => {
  const port = portWith({
    entities: {
      part: [
        { id: 'p1', typeCode: 'part', attrs: { name: 'Фильтр' } },
        { id: 'p2', typeCode: 'part', attrs: { article: 'A-2' } },
      ],
      service: [
        { id: 's1', typeCode: 'service', attrs: { name: 'Замена масла', unit: 'л', price: 500, part_ids: ['p1', 'missing'] } },
        { id: 's2', typeCode: 'service', attrs: { name: 'Диагностика', unit: 'раз', price: '0', part_ids: [] } },
        { id: 's3', typeCode: 'service', attrs: { name: '', price: -5, part_ids: ['p2'] } },
      ],
    },
  });

  const all = await buildServicesPricelist(port, undefined);
  assert.equal(all.ok, true);
  if (!all.ok) return;
  assert.equal(all.reportId, 'services_pricelist');
  assert.deepEqual(
    all.rows.map((row) => [row.serviceName, row.priceRub, row.linkedParts]),
    [
      ['(без названия)', 0, 'A-2'],
      ['Диагностика', 0, ''],
      ['Замена масла', 500, 'Фильтр, (без названия)'],
    ],
  );
  assert.deepEqual(all.totals, { services: 3, avgAmountRub: 500 / 3 });

  const linked: proposed_ReportFilters = { onlyLinkedParts: true };
  const onlyLinked = await buildServicesPricelist(port, linked);
  assert.equal(onlyLinked.ok, true);
  if (!onlyLinked.ok) return;
  assert.equal(onlyLinked.rows.length, 2);
  assert.equal(onlyLinked.subtitle, 'Только услуги с привязкой к деталям');
  assert.deepEqual(onlyLinked.totals, { services: 2, avgAmountRub: 250 });
});
