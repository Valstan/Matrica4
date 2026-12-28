import {
  proposed_pageFormFilters,
  type proposed_PageField,
  type proposed_PageFieldOption,
  type proposed_PageProvider,
  type proposed_PageView,
  type proposed_ReportFilters,
} from '@matrica4/contract';
import { loadStrictCounterpartyOptions } from '../reports/strictContracts.js';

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
const REPORT_TIME_ZONE = 'Europe/Moscow';

/**
 * Смещение таймзоны на момент `instant`, мс (через `Intl`, без зависимостей).
 */
function zoneOffsetMs(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return asUtc - instant;
}

/**
 * Начало суток в таймзоне отчёта по началу суток UTC того же дня.
 * Отчёт показывает даты в `Europe/Moscow`, поэтому границы периода
 * считаются в той же зоне — иначе подпись «по 28.12» показывала бы 29.12.
 */
function reportStartOfDay(utcMidnight: number): number {
  const first = utcMidnight - zoneOffsetMs(REPORT_TIME_ZONE, utcMidnight);
  return utcMidnight - zoneOffsetMs(REPORT_TIME_ZONE, first);
}

/** Поля формы страницы, не зависящие от данных: фильтры отчёта `contracts_deadlines`. */
const BASE_FIELDS: readonly proposed_PageField[] = [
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

/**
 * Поля формы страницы: базовые фильтры плюс `multiselect` контрагентов.
 * Варианты приходят из того же справочника, что читает отчёт, — форма и
 * фильтры не расходятся.
 */
function buildDeadlinesFields(
  counterpartyOptions: readonly proposed_PageFieldOption[],
): readonly proposed_PageField[] {
  return [
    ...BASE_FIELDS,
    {
      name: 'counterpartyIds',
      label: 'Контрагенты',
      kind: 'multiselect',
      options: counterpartyOptions,
      hint: 'Необязательно: без отметок — все контрагенты.',
    },
  ];
}

const buildDeadlines: proposed_PageProvider = async (ctx) => {
  const fields = buildDeadlinesFields(await loadStrictCounterpartyOptions(ctx.data));
  const filters: Record<string, unknown> = { ...proposed_pageFormFilters(fields, ctx.params) };
  // Поле `date` даёт начало суток UTC. Отчёт сравнивает дату заключения с
  // границами периода и показывает даты в Europe/Moscow, поэтому границы
  // переводятся в ту же зону: «с» — начало суток, «по» — конец суток.
  if (typeof filters.startMs === 'number') filters.startMs = reportStartOfDay(filters.startMs);
  if (typeof filters.endMs === 'number') {
    filters.endMs = reportStartOfDay(filters.endMs + DAY_MS) - 1;
  }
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
        fields,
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
