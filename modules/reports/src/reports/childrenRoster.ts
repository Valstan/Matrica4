import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  UNKNOWN_ENTITY_LABEL,
  asNumber,
  childActivityState,
  childAgeYears,
  childGenderLabelRu,
  childTagsLabelRu,
  msToDate,
  normalizeText,
  parseChildTags,
  pickHumanText,
  readPeriod,
} from './shared.js';

/**
 * Отчёт «Дети сотрудников: список и выдача подарков» (перенос `children_roster` v3):
 * карточки детей из `erp_employee_children`, родитель из EAV `employee`, возраст
 * считается от даты рождения, подарки в этом году — из `erp_gift_records`.
 */

const REPORT_ID = 'children_roster';
const REPORT_TITLE = 'Дети сотрудников: список и выдача подарков';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'fullName', label: 'ФИО ребёнка' },
  { key: 'parentName', label: 'Родитель' },
  { key: 'age', label: 'Возраст' },
  { key: 'birthDate', label: 'Дата рождения', kind: 'date' },
  { key: 'gender', label: 'Пол' },
  { key: 'tags', label: 'Признаки' },
  { key: 'state', label: 'Состояние' },
  { key: 'giftsThisYear', label: 'Подарков в этом году' },
];

const buildChildrenRoster: proposed_ReportBuilder = async (data, filters) => {
  const period = readPeriod(filters);
  const stateFilter = normalizeText(filters?.state, 'all');
  const [childrenRows, giftRows, employees] = await Promise.all([
    data.listRows('erp_employee_children'),
    data.listRows('erp_gift_records'),
    data.listEntities('employee'),
  ]);

  const children = childrenRows.filter((row) => row.deleted_at == null);
  const gifts = giftRows.filter((row) => row.deleted_at == null);
  const now = Date.now();
  const year = new Date(now).getFullYear();

  const giftsThisYearByChild = new Map<string, number>();
  for (const gift of gifts) {
    const childId = normalizeText(gift.recipient_child_id, '');
    if (!childId) continue;
    const at = asNumber(gift.given_at) ?? 0;
    if (!Number.isFinite(at) || at <= 0) continue;
    if (new Date(at).getFullYear() !== year) continue;
    giftsThisYearByChild.set(childId, (giftsThisYearByChild.get(childId) ?? 0) + 1);
  }

  const employeeAttrsById = new Map(
    employees.map((employee) => [employee.id, employee.attrs ?? {}] as const),
  );

  const rows: proposed_ReportRow[] = [];
  for (const child of children) {
    const birthRaw = asNumber(child.birth_date);
    const birthDate = child.birth_date == null ? null : birthRaw;
    if (birthDate != null) {
      if (period.startMs != null && birthDate < period.startMs) continue;
      if (birthDate > period.endMs) continue;
    } else if (period.startMs != null) {
      continue;
    }
    const employeeId = normalizeText(child.employee_id, '');
    const attrs = employeeId ? (employeeAttrsById.get(employeeId) ?? {}) : {};
    const parentName = employeeId
      ? pickHumanText(
          attrs.full_name,
          [
            normalizeText(attrs.last_name, ''),
            normalizeText(attrs.first_name, ''),
            normalizeText(attrs.middle_name, ''),
          ]
            .filter(Boolean)
            .join(' ')
            .trim(),
        ) || UNKNOWN_ENTITY_LABEL
      : '';
    const state = childActivityState({
      employmentStatus: normalizeText(attrs.employment_status, ''),
      terminationDate: asNumber(attrs.termination_date),
    });
    if (stateFilter !== 'all' && state !== stateFilter) continue;

    const age = childAgeYears(birthDate, now);
    rows.push({
      fullName: normalizeText(child.full_name, ''),
      parentName,
      age: age == null ? '' : String(age),
      birthDate,
      gender: childGenderLabelRu(child.gender),
      tags: childTagsLabelRu(parseChildTags(child.tags_json)),
      state: state === 'silver' ? 'серенький' : 'участвует',
      giftsThisYear: giftsThisYearByChild.get(normalizeText(child.id, '')) ?? 0,
    });
  }

  rows.sort(
    (a, b) =>
      String(a.parentName ?? '').localeCompare(String(b.parentName ?? ''), 'ru') ||
      String(a.fullName ?? '').localeCompare(String(b.fullName ?? ''), 'ru'),
  );

  const totals: proposed_ReportTotals = {
    children: rows.length,
    active: rows.filter((row) => String(row.state) === 'участвует').length,
    silver: rows.filter((row) => String(row.state) === 'серенький').length,
    gifted: rows.filter((row) => Number(row.giftsThisYear ?? 0) > 0).length,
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

export default buildChildrenRoster;
