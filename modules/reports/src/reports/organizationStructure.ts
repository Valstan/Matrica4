import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportDataPort,
  proposed_ReportEntity,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  UNKNOWN_ENTITY_LABEL,
  asBool,
  asNumber,
  entityLabel,
  flagValue,
  normalizeText,
  pickHumanText,
  resolveEmploymentStatusCode,
} from './shared.js';

/**
 * Отчёт «Структура предприятия» (перенос `organization_structure` v3):
 * цеха из строгого справочника `directory_workshops` (если адаптер его
 * разрешает) и подразделения из EAV `department`, с численностью сотрудников.
 */

const REPORT_ID = 'organization_structure';
const REPORT_TITLE = 'Структура предприятия';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'structureKind', label: 'Вид' },
  { key: 'code', label: 'Код' },
  { key: 'name', label: 'Наименование' },
  { key: 'employees', label: 'Всего сотрудников', kind: 'number', align: 'right' },
  { key: 'workingEmployees', label: 'Работает', kind: 'number', align: 'right' },
  { key: 'firedEmployees', label: 'Уволено', kind: 'number', align: 'right' },
  { key: 'isActive', label: 'Активно' },
];

interface Workshop {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  displayOrder: number;
}

interface Counts {
  employees: number;
  workingEmployees: number;
  firedEmployees: number;
}

async function loadWorkshops(data: proposed_ReportDataPort): Promise<Workshop[]> {
  try {
    const rows = await data.listRows('directory_workshops');
    return rows
      .filter((row) => row.deleted_at == null)
      .map((row) => ({
        id: normalizeText(row.id, ''),
        code: normalizeText(row.code, ''),
        name: normalizeText(row.name, ''),
        isActive: flagValue(row.is_active, true),
        displayOrder: asNumber(row.display_order) ?? 0,
      }))
      .filter((row) => row.id && row.name)
      .sort(
        (a, b) =>
          a.displayOrder - b.displayOrder || a.name.localeCompare(b.name, 'ru'),
      );
  } catch {
    // Таблица не разрешена/недоступна — отчёт строится по одним подразделениям.
    return [];
  }
}

function departmentLabel(entity: proposed_ReportEntity): string {
  return pickHumanText(entityLabel(entity.attrs)) || UNKNOWN_ENTITY_LABEL;
}

const buildOrganizationStructure: proposed_ReportBuilder = async (data, filters) => {
  const kindFilter = normalizeText(filters?.structureKind, 'all');
  const includeInactive = asBool(filters?.includeInactive);
  const includeEmpty = filters?.includeEmpty !== false;
  const [employees, departments, workshops] = await Promise.all([
    data.listEntities('employee'),
    data.listEntities('department'),
    loadWorkshops(data),
  ]);

  const counts = new Map<string, Counts>();
  for (const employee of employees) {
    const attrs = employee.attrs ?? {};
    const structureId = normalizeText(attrs.workshop_id, '') || normalizeText(attrs.department_id, '');
    if (!structureId) continue;
    const status = resolveEmploymentStatusCode(
      attrs.employment_status,
      asNumber(attrs.termination_date),
    );
    const current = counts.get(structureId) ?? {
      employees: 0,
      workingEmployees: 0,
      firedEmployees: 0,
    };
    current.employees += 1;
    if (status === 'fired') current.firedEmployees += 1;
    else current.workingEmployees += 1;
    counts.set(structureId, current);
  }

  const rows: proposed_ReportRow[] = [];
  if (kindFilter === 'all' || kindFilter === 'workshop') {
    for (const workshop of workshops) {
      if (!includeInactive && !workshop.isActive) continue;
      const c = counts.get(workshop.id) ?? { employees: 0, workingEmployees: 0, firedEmployees: 0 };
      if (!includeEmpty && c.employees === 0) continue;
      rows.push({
        structureKind: 'Цех',
        code: workshop.code,
        name: workshop.name,
        employees: c.employees,
        workingEmployees: c.workingEmployees,
        firedEmployees: c.firedEmployees,
        isActive: workshop.isActive ? 'Да' : 'Нет',
      });
    }
  }
  if (kindFilter === 'all' || kindFilter === 'department') {
    for (const department of departments) {
      const c = counts.get(department.id) ?? { employees: 0, workingEmployees: 0, firedEmployees: 0 };
      if (!includeEmpty && c.employees === 0) continue;
      rows.push({
        structureKind: 'Подразделение',
        code: normalizeText(department.attrs?.code, ''),
        name: departmentLabel(department),
        employees: c.employees,
        workingEmployees: c.workingEmployees,
        firedEmployees: c.firedEmployees,
        isActive: 'Да',
      });
    }
  }

  rows.sort(
    (a, b) =>
      String(a.structureKind ?? '').localeCompare(String(b.structureKind ?? ''), 'ru') ||
      String(a.name ?? '').localeCompare(String(b.name ?? ''), 'ru', { numeric: true }),
  );

  const totals: proposed_ReportTotals = {
    structures: rows.length,
    employees: rows.reduce((sum, row) => sum + Number(row.employees ?? 0), 0),
    workingEmployees: rows.reduce((sum, row) => sum + Number(row.workingEmployees ?? 0), 0),
    firedEmployees: rows.reduce((sum, row) => sum + Number(row.firedEmployees ?? 0), 0),
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: 'Цеха и подразделения предприятия · численность по каждой единице',
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildOrganizationStructure;
