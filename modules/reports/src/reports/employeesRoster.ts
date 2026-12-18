import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportEntity,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';

/**
 * Отчёт «Список сотрудников» — вертикальный срез Ф1.
 *
 * Код переносим: читает только `proposed_ReportDataPort` (никаких драйверов,
 * SQL-диалектов, Electron или HTTP-справочников), поэтому одна и та же функция
 * исполняется и над локальной SQLite-репликой, и над серверным PostgreSQL.
 */

const REPORT_ID = 'employees_roster';
const REPORT_TITLE = 'Список сотрудников';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'fullName', label: 'ФИО' },
  { key: 'personnelNumber', label: 'Табельный №' },
  { key: 'position', label: 'Должность' },
  { key: 'department', label: 'Подразделение' },
  { key: 'employmentStatus', label: 'Статус' },
];

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function joinName(attrs: Readonly<Record<string, unknown>>): string {
  const explicit = text(attrs.full_name);
  if (explicit) return explicit;
  return [text(attrs.last_name), text(attrs.first_name), text(attrs.middle_name)]
    .filter(Boolean)
    .join(' ');
}

function resolveStatus(raw: unknown, terminationDate: number | null): string {
  const normalized = text(raw).toLowerCase();
  if (normalized === 'fired' || normalized === 'уволен') return 'уволен';
  if (normalized === 'working' || normalized === 'работает') return 'работает';
  if (terminationDate != null) return 'уволен';
  return normalized || 'не указан';
}

function compareEntities(a: proposed_ReportEntity, b: proposed_ReportEntity): number {
  return joinName(a.attrs).localeCompare(joinName(b.attrs), 'ru') || a.id.localeCompare(b.id);
}

const buildEmployeesRoster: proposed_ReportBuilder = async (data, filters) => {
  const entities = [...(await data.listEntities('employee'))].sort(compareEntities);
  const statusFilter = text(filters?.employmentStatus).toLowerCase();
  const rows: proposed_ReportRow[] = [];
  let workingEmployees = 0;
  let firedEmployees = 0;

  for (const entity of entities) {
    const attrs = entity.attrs ?? {};
    const fullName = joinName(attrs);
    if (!fullName) continue;
    const terminationDate = asNumber(attrs.termination_date);
    const status = resolveStatus(attrs.employment_status, terminationDate);
    if (statusFilter && statusFilter !== 'all' && status !== statusFilter) continue;

    if (status === 'уволен') firedEmployees += 1;
    else if (status === 'работает') workingEmployees += 1;

    rows.push({
      fullName,
      personnelNumber: text(attrs.personnel_number),
      position: text(attrs.role),
      department: text(attrs.department),
      employmentStatus: status,
    });
  }

  const totals: proposed_ReportTotals = {
    employees: rows.length,
    workingEmployees,
    firedEmployees,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: `Сотрудников: ${rows.length}`,
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildEmployeesRoster;
