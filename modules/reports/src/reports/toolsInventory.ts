import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  NOT_SPECIFIED_LABEL,
  UNKNOWN_ENTITY_LABEL,
  asNumber,
  asStringArray,
  entityLabel,
  msToDate,
  normalizeText,
  pickHumanText,
  readPeriod,
} from './shared.js';

/**
 * Отчёт «Инструменты: учет по подразделениям» (перенос `tools_inventory` v3):
 * период по дате получения, отбор по подразделениям и статусу учёта,
 * итоги по инструментам и подразделениям (в общие totals).
 */

const REPORT_ID = 'tools_inventory';
const REPORT_TITLE = 'Инструменты: учет по подразделениям';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'toolNumber', label: 'Табельный номер' },
  { key: 'name', label: 'Наименование' },
  { key: 'serialNumber', label: 'Серийный номер' },
  { key: 'departmentName', label: 'Подразделение' },
  { key: 'receivedAt', label: 'Дата получения', kind: 'date' },
  { key: 'retiredAt', label: 'Дата списания', kind: 'date' },
  { key: 'retireReason', label: 'Причина списания' },
];

const buildToolsInventory: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const departmentFilter = asStringArray(filters?.departmentIds);
  const statusFilter = normalizeText(filters?.status, 'all');
  const [tools, departments] = await Promise.all([
    data.listEntities('tool'),
    data.listEntities('department'),
  ]);
  const departmentOptions = new Map(
    departments.map((department) => [
      department.id,
      pickHumanText(entityLabel(department.attrs)) || UNKNOWN_ENTITY_LABEL,
    ]),
  );
  const rows: proposed_ReportRow[] = [];

  for (const tool of tools) {
    const attrs = tool.attrs ?? {};
    const receivedAt = asNumber(attrs.received_at);
    if (receivedAt != null) {
      if (period.startMs != null && receivedAt < period.startMs) continue;
      if (receivedAt > period.endMs) continue;
    } else if (period.startMs != null) {
      continue;
    }

    const departmentId = normalizeText(attrs.department_id, '');
    if (departmentFilter.length > 0 && (!departmentId || !departmentFilter.includes(departmentId))) {
      continue;
    }

    const retiredAt = asNumber(attrs.retired_at);
    const inventoryStatus = retiredAt != null && retiredAt > 0 ? 'retired' : 'in_inventory';
    if (statusFilter !== 'all' && statusFilter !== inventoryStatus) continue;

    rows.push({
      toolNumber: normalizeText(attrs.tool_number, ''),
      name: pickHumanText(attrs.name, entityLabel(attrs)) || UNKNOWN_ENTITY_LABEL,
      serialNumber: normalizeText(attrs.serial_number, ''),
      departmentName:
        departmentOptions.get(departmentId) ??
        normalizeText(attrs.department, departmentId || NOT_SPECIFIED_LABEL),
      receivedAt,
      retiredAt,
      retireReason: normalizeText(attrs.retire_reason, ''),
    });
  }

  rows.sort(
    (a, b) =>
      String(a.departmentName ?? '').localeCompare(String(b.departmentName ?? ''), 'ru') ||
      String(a.name ?? '').localeCompare(String(b.name ?? ''), 'ru') ||
      String(a.toolNumber ?? '').localeCompare(String(b.toolNumber ?? ''), 'ru'),
  );

  const totals: proposed_ReportTotals = {
    tools: rows.length,
    inInventory: rows.filter((row) => !row.retiredAt).length,
    retired: rows.filter((row) => Boolean(row.retiredAt)).length,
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

export default buildToolsInventory;
