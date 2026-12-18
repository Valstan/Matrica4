import assert from 'node:assert/strict';
import test from 'node:test';
import type { proposed_ReportDataPort, proposed_ReportEntity } from '@matrica4/contract';
import buildEmployeesRoster from '../reports/employeesRoster.js';

const employees: proposed_ReportEntity[] = [
  {
    id: 'e-2',
    typeCode: 'employee',
    attrs: {
      last_name: 'Петров',
      first_name: 'Пётр',
      personnel_number: '002',
      role: 'Слесарь',
      department: 'Цех 1',
      employment_status: 'working',
    },
  },
  {
    id: 'e-1',
    typeCode: 'employee',
    attrs: {
      full_name: 'Анна Иванова',
      personnel_number: '001',
      role: 'Мастер',
      department: 'Цех 1',
      employment_status: 'fired',
      termination_date: 1700000000000,
    },
  },
  {
    id: 'e-3',
    typeCode: 'employee',
    attrs: {
      last_name: 'Сидоров',
      first_name: 'Семён',
      department: 'Цех 2',
    },
  },
];

function makePort(): proposed_ReportDataPort {
  return {
    async listEntities(typeCode) {
      return typeCode === 'employee' ? employees : [];
    },
    async listRows(table) {
      throw new Error(`неожиданное чтение таблицы ${table}`);
    },
  };
}

test('employees_roster: строит строки, сортирует и считает итоги', async () => {
  const result = await buildEmployeesRoster(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'employees_roster');
  assert.equal(result.columns.length, 5);
  assert.deepEqual(
    result.rows.map((row) => row.fullName),
    ['Анна Иванова', 'Петров Пётр', 'Сидоров Семён'],
  );
  assert.equal(result.rows[2]?.employmentStatus, 'не указан');
  assert.deepEqual(result.totals, { employees: 3, workingEmployees: 1, firedEmployees: 1 });
});

test('employees_roster: фильтр по статусу применяется к строкам и итогам', async () => {
  const result = await buildEmployeesRoster(makePort(), { employmentStatus: 'уволен' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0]?.fullName, 'Анна Иванова');
  assert.deepEqual(result.totals, { employees: 1, workingEmployees: 0, firedEmployees: 1 });
});
