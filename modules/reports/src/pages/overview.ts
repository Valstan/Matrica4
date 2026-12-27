import type {
  proposed_PageProvider,
  proposed_PageStatItem,
  proposed_PageView,
} from '@matrica4/contract';
import { asNumber, resolveEmploymentStatusCode } from '../reports/shared.js';

/**
 * Страница «Сводка» модуля отчётов (Ф1.5).
 *
 * Модуль не рисует интерфейс: он возвращает описание страницы, оболочка
 * рендерит его сама. Данные — только через `proposed_ReportDataPort`.
 */

const PAGE_TITLE = 'Сводка по заводу';

const buildOverview: proposed_PageProvider = async (ctx) => {
  const [employees, departments, contracts, counterparties, products] = await Promise.all([
    ctx.data.listEntities('employee'),
    ctx.data.listEntities('department'),
    ctx.data.listEntities('contract'),
    ctx.data.listEntities('counterparty'),
    ctx.data.listEntities('product'),
  ]);

  let working = 0;
  for (const employee of employees) {
    const code = resolveEmploymentStatusCode(
      employee.attrs?.employment_status,
      asNumber(employee.attrs?.termination_date),
    );
    if (code === 'working') working += 1;
  }

  const items: proposed_PageStatItem[] = [
    { label: 'Сотрудников', value: employees.length },
    { label: 'Из них работают', value: working },
    { label: 'Подразделений', value: departments.length },
    { label: 'Договоров', value: contracts.length },
    { label: 'Контрагентов', value: counterparties.length },
    { label: 'Товаров', value: products.length },
  ];

  const view: proposed_PageView = {
    title: PAGE_TITLE,
    subtitle: 'Счётчики по живым сущностям EAV-слоя',
    blocks: [
      {
        kind: 'text',
        text:
          'Страница собрана модулем отчётов как декларативное описание: ' +
          'цифры ниже посчитаны тем же портом данных, что и отчёты.',
      },
      { kind: 'stats', title: 'Показатели', items },
      {
        kind: 'links',
        title: 'Дальше',
        items: [{ title: 'Сроки и риски по договорам', pageKey: 'reports.deadlines' }],
      },
    ],
  };
  return view;
};

export default buildOverview;
