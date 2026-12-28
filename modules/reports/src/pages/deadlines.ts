import {
  proposed_pageFormFilters,
  type proposed_PageField,
  type proposed_PageProvider,
  type proposed_PageView,
  type proposed_ReportFilters,
} from '@matrica4/contract';

/**
 * Страница «Сроки и риски по договорам» (Ф1.5).
 *
 * Блок `form` объявляет поля ввода, блок `report` ссылается на отчёт по
 * глобальному ключу — исполняет его оболочка через реестр отчётов ядра.
 * Модуль про отчёты ничего не знает и интерфейс не рисует.
 *
 * Форма отправляется `GET` на эту же страницу: записи нет, меняются только
 * параметры адреса. Фильтры отчёта строятся из тех же полей, что объявлены
 * в форме, — форма и фильтры не расходятся.
 */

const PAGE_TITLE = 'Сроки и риски по договорам';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Поля формы страницы = фильтры отчёта `contracts_deadlines`. */
export const DEADLINES_FIELDS: readonly proposed_PageField[] = [
  {
    name: 'startMs',
    label: 'Дата заключения с',
    kind: 'date',
    hint: 'Необязательно: без значения — с начала данных.',
  },
  {
    name: 'endMs',
    label: 'Дата заключения по',
    kind: 'date',
    hint: 'Необязательно: без значения — по сегодняшний день.',
  },
  {
    name: 'dueState',
    label: 'Срок исполнения',
    kind: 'select',
    options: [
      { value: 'all', label: 'Все' },
      { value: 'overdue', label: 'Просроченные' },
      { value: 'due_30', label: 'Срок в ближайшие 30 дней' },
      { value: 'due_90', label: 'Срок в ближайшие 90 дней' },
      { value: 'no_due', label: 'Без срока' },
    ],
  },
  {
    name: 'progressState',
    label: 'Прогресс по двигателям',
    kind: 'select',
    options: [
      { value: 'all', label: 'Любой' },
      { value: 'no_progress', label: 'Без прогресса' },
      { value: 'in_progress', label: 'В работе' },
      { value: 'completed', label: 'Завершён' },
    ],
  },
];

const buildDeadlines: proposed_PageProvider = (ctx) => {
  const filters: Record<string, unknown> = { ...proposed_pageFormFilters(DEADLINES_FIELDS, ctx.params) };
  // Поле `date` даёт начало суток UTC; отчёт сравнивает дату заключения с
  // верхней границей периода включительно, поэтому «по» — конец суток.
  if (typeof filters.endMs === 'number') filters.endMs += DAY_MS - 1;
  const hasFilters = Object.keys(filters).length > 0;

  const view: proposed_PageView = {
    title: PAGE_TITLE,
    subtitle: 'Отчёт встроен в страницу как блок, фильтры задаются формой',
    blocks: [
      {
        kind: 'text',
        text:
          'Форма меняет только параметры адреса: записи в базу нет, ' +
          'ссылку на отфильтрованную страницу можно переслать.',
      },
      {
        kind: 'form',
        title: 'Фильтры',
        fields: DEADLINES_FIELDS,
        submitLabel: 'Построить',
        resetLabel: 'Сбросить',
      },
      {
        kind: 'report',
        reportKey: 'reports.contracts_deadlines',
        title: 'Контракты: сроки и риски',
        ...(hasFilters ? { filters: filters as proposed_ReportFilters } : {}),
      },
    ],
  };
  return view;
};

export default buildDeadlines;
