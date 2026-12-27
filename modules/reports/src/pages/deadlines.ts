import type { proposed_PageProvider, proposed_PageView } from '@matrica4/contract';

/**
 * Страница «Сроки и риски по договорам» (Ф1.5).
 *
 * Блок `report` ссылается на отчёт по глобальному ключу — исполняет его
 * оболочка через реестр отчётов ядра. Модуль про отчёты ничего не знает.
 */

const PAGE_TITLE = 'Сроки и риски по договорам';

const buildDeadlines: proposed_PageProvider = () => {
  const view: proposed_PageView = {
    title: PAGE_TITLE,
    subtitle: 'Отчёт встроен в страницу как блок',
    blocks: [
      {
        kind: 'text',
        text: 'Ниже — отчёт «Контракты: сроки и риски» без дополнительных фильтров.',
      },
      {
        kind: 'report',
        reportKey: 'reports.contracts_deadlines',
        title: 'Контракты: сроки и риски',
      },
    ],
  };
  return view;
};

export default buildDeadlines;
