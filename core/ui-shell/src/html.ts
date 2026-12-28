import type {
  proposed_ReportCellValue,
  proposed_ReportColumn,
  proposed_ReportResult,
  proposed_ReportRow,
  proposed_ReportSuccess,
} from '@matrica4/contract';

/**
 * HTML-рендер оболочки интерфейса (Ф1.5).
 *
 * Чистые строки: никакой файловой системы, драйверов и Node-API — оболочку
 * можно поднять в браузере, в Electron и в серверном процессе. Всё, что сюда
 * приходит, — данные контракта (`proposed_ReportResult`, `proposed_PageView`).
 */

export interface UiMenuItem {
  title: string;
  href: string;
  active?: boolean;
}

export interface UiMenuGroup {
  title: string;
  items: readonly UiMenuItem[];
}

export interface UiDocumentOptions {
  documentTitle: string;
  /** Подпись под заголовком (на стенде — «это не релиз»). */
  note?: string;
  groups: readonly UiMenuGroup[];
  /** Готовое тело `<main>`: секции с контентом. */
  body: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(value: number, withTime: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return withTime
    ? date.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })
    : date.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });
}

/** Значение ячейки для человека: даты — по kind колонки, числа — с разрядами. */
export function formatCell(
  value: proposed_ReportCellValue | undefined,
  column: proposed_ReportColumn,
): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') {
    if (column.kind === 'date') return formatDate(value, false);
    if (column.kind === 'datetime') return formatDate(value, true);
    return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  }
  return value;
}

function formatNumber(value: number): string {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

/** Таблица с закреплённой шапкой; пустые строки не рисуются вовсе. */
export function renderTable(
  columns: readonly proposed_ReportColumn[],
  rows: readonly proposed_ReportRow[],
): string {
  if (rows.length === 0) return '<div class="empty">Нет строк.</div>';
  const head = columns
    .map((column) => `<th class="${column.align === 'right' ? 'right' : ''}">${escapeHtml(column.label)}</th>`)
    .join('');
  const body = rows
    .map(
      (row) =>
        `<tr>${columns
          .map(
            (column) =>
              `<td class="${column.align === 'right' ? 'right' : ''}">${escapeHtml(
                formatCell(row[column.key], column),
              )}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('\n');
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>
${body}
</tbody></table></div>`;
}

/** Итоги отчёта — «чипы» под таблицей. */
export function renderTotals(result: proposed_ReportSuccess): string {
  const entries = Object.entries(result.totals ?? {});
  if (entries.length === 0) return '';
  const chips = entries
    .map(([key, value]) => `<span class="total">${escapeHtml(key)}: <b>${escapeHtml(formatNumber(value))}</b></span>`)
    .join('\n');
  return `<div class="totals">\n${chips}\n</div>`;
}

/** Сноски под таблицей (методика расчёта, оговорки). */
function renderFooterNotes(result: proposed_ReportSuccess): string {
  const notes = result.footerNotes ?? [];
  if (notes.length === 0) return '';
  const items = notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('\n');
  return `<ul class="notes">\n${items}\n</ul>`;
}

/** Результат отчёта: заголовок, подзаголовок, таблица, итоги — либо ошибка. */
export function renderReportResult(result: proposed_ReportResult, titleOverride?: string): string {
  if (!result.ok) {
    return `<div class="error">Отчёт не построен: ${escapeHtml(result.error)}</div>`;
  }
  const title = titleOverride ?? result.title;
  const subtitle = result.subtitle ? `<p class="subtitle">${escapeHtml(result.subtitle)}</p>` : '';
  return `<h2 class="report">${escapeHtml(title)}</h2>
${subtitle}
${renderTable(result.columns, result.rows)}
${renderTotals(result)}
${renderFooterNotes(result)}`;
}

function renderNav(groups: readonly UiMenuGroup[]): string {
  const rendered = groups
    .filter((group) => group.items.length > 0)
    .map((group) => {
      const items = group.items
        .map(
          (item) =>
            `<a href="${escapeHtml(item.href)}"${item.active ? ' class="active"' : ''}>${escapeHtml(item.title)}</a>`,
        )
        .join('\n');
      return `<h2>${escapeHtml(group.title)}</h2>\n${items}`;
    })
    .join('\n');
  return `<nav>\n${rendered}\n</nav>`;
}

const STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: #1c2430; background: #f5f6f8; }
  header { padding: 12px 20px; background: #1f2d3d; color: #fff; }
  header h1 { margin: 0; font-size: 17px; font-weight: 600; }
  header p { margin: 4px 0 0; font-size: 12px; color: #c8d3e0; }
  main { display: grid; grid-template-columns: 280px 1fr; gap: 16px; padding: 16px 20px 40px; align-items: start; }
  nav { background: #fff; border: 1px solid #dde2e9; border-radius: 6px; padding: 8px; }
  nav h2 { margin: 4px 8px 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #6b7787; }
  nav h2:not(:first-child) { margin-top: 14px; }
  nav a { display: block; padding: 6px 8px; border-radius: 4px; color: #1c2430; text-decoration: none; }
  nav a:hover { background: #eef2f7; }
  nav a.active { background: #e3ecf8; font-weight: 600; }
  section { background: #fff; border: 1px solid #dde2e9; border-radius: 6px; padding: 16px; min-width: 0; }
  h2.report { margin: 0 0 4px; font-size: 18px; }
  p.subtitle { margin: 0 0 12px; color: #6b7787; }
  form.filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
  form.page-form { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
  .field { display: flex; flex-direction: column; gap: 4px; max-width: 340px; }
  .field label { font-size: 12px; color: #4a5567; }
  .field input, .field select { font: inherit; padding: 6px 8px; border: 1px solid #c9d1dc; border-radius: 4px; background: #fff; color: inherit; }
  .field input[type="checkbox"] { width: 18px; height: 18px; padding: 0; align-self: flex-start; }
  .field small.hint { font-size: 12px; color: #6b7787; }
  .field fieldset { margin: 0; padding: 8px 10px; border: 1px solid #c9d1dc; border-radius: 4px; }
  .field legend { padding: 0 4px; font-size: 12px; color: #4a5567; }
  .field .option { display: flex; align-items: center; gap: 6px; padding: 2px 0; }
  .field .option label { font-size: 14px; color: inherit; }
  .field fieldset p.empty { padding: 4px 0; }
  textarea { width: 100%; min-height: 74px; font: 12px/1.4 ui-monospace, Consolas, monospace; padding: 8px; border: 1px solid #c9d1dc; border-radius: 4px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, .button { font: inherit; padding: 6px 12px; border-radius: 4px; border: 1px solid #2f6fb7; background: #2f6fb7; color: #fff; cursor: pointer; text-decoration: none; }
  .button.ghost { background: #fff; color: #2f6fb7; }
  .hints { margin: 8px 0 0; padding: 8px 10px; background: #f7f9fc; border: 1px dashed #c9d1dc; border-radius: 4px; font-size: 12px; color: #4a5567; }
  .hints code { font-family: ui-monospace, Consolas, monospace; }
  .table-wrap { overflow: auto; max-height: 70vh; border: 1px solid #dde2e9; border-radius: 4px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 6px 10px; border-bottom: 1px solid #e6eaf0; text-align: left; vertical-align: top; }
  th { position: sticky; top: 0; background: #f0f3f8; font-weight: 600; white-space: nowrap; }
  td.right, th.right { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:hover { background: #f7f9fc; }
  .totals { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .total { padding: 6px 10px; background: #f0f3f8; border-radius: 4px; font-size: 12px; }
  .total b { font-variant-numeric: tabular-nums; }
  ul.notes { margin: 10px 0 0; padding-left: 18px; color: #4a5567; font-size: 12px; }
  .error { padding: 12px; background: #fdecec; border: 1px solid #f0b4b4; border-radius: 4px; color: #8c1f1f; }
  .empty { padding: 16px; color: #6b7787; }
  .block { margin-bottom: 20px; }
  .block:last-child { margin-bottom: 0; }
  .block > h3 { margin: 0 0 8px; font-size: 14px; color: #4a5567; }
  .block p.text { margin: 0 0 8px; white-space: pre-line; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; }
  .stat { min-width: 140px; padding: 10px 12px; background: #f0f3f8; border-radius: 6px; }
  .stat .label { display: block; font-size: 12px; color: #6b7787; }
  .stat .value { display: block; font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  ul.links { margin: 0; padding-left: 18px; }
  ul.links a { color: #2f6fb7; }
  @media print {
    body { background: #fff; }
    header, nav, form.filters, form.page-form, .actions, .hints { display: none; }
    main { display: block; padding: 0; }
    section { border: none; padding: 0; }
    .table-wrap { max-height: none; overflow: visible; border: none; }
    th { position: static; }
  }
`;

/** Полный HTML-документ оболочки: шапка, меню слева, тело справа. */
export function renderDocument(options: UiDocumentOptions): string {
  const note = options.note ? `<p>${escapeHtml(options.note)}</p>` : '';
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.documentTitle)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <h1>${escapeHtml(options.documentTitle)}</h1>
  ${note}
</header>
<main>
${renderNav(options.groups)}
${options.body}
</main>
</body>
</html>`;
}
