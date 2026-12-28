import type {
  ModuleManifest,
  proposed_ReportCellValue,
  proposed_ReportColumn,
  proposed_ReportDescriptor,
  proposed_ReportResult,
  proposed_ReportSuccess,
  proposed_PageView,
  proposed_PageParams,
} from '@matrica4/contract';
import {
  buildPageMenuGroups,
  escapeHtml,
  formatCell,
  renderDocument,
  renderPageBody,
  renderReportResult,
  type UiMenuGroup,
} from '@matrica4/ui-shell';
import { FILTER_HINTS } from './filterHints.js';

/**
 * Рендер оболочки стенда: HTML-страницы и CSV.
 *
 * Документ, меню и блоки страниц рисует `@matrica4/ui-shell` (чистые строки,
 * без Node-зависимостей); здесь — только сборка навигации стенда и CSV.
 */

const PAGE_TITLE = 'Матрица 4 — оболочка разработки';
const DEV_NOTE =
  'Локальный стенд разработки. Это не релиз и не деплой: клиентские релизы парка делаются из MatricaRMZ.';

export { escapeHtml, formatCell };

function csvValue(value: proposed_ReportCellValue | undefined, column: proposed_ReportColumn): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') {
    if (column.kind === 'date' || column.kind === 'datetime') return formatCell(value, column);
    return String(value);
  }
  return value;
}

function csvCell(value: string): string {
  return /[";\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** CSV в формате v3: разделитель `;`, заголовки — подписи колонок. */
export function renderCsv(result: proposed_ReportSuccess): string {
  const lines: string[] = [];
  lines.push(result.columns.map((column) => csvCell(column.label)).join(';'));
  for (const row of result.rows) {
    lines.push(
      result.columns.map((column) => csvCell(csvValue(row[column.key], column))).join(';'),
    );
  }
  return lines.join('\r\n');
}

function pageHref(key: string): string {
  return `/p/${encodeURIComponent(key)}`;
}

function reportHref(key: string): string {
  return `/r/${encodeURIComponent(key)}`;
}

export interface NavArgs {
  descriptors: readonly proposed_ReportDescriptor[];
  manifests: readonly ModuleManifest[];
  /** Ключ активной страницы (`<module>.<pageId>`). */
  activePage?: string;
  /** Ключ активного отчёта. */
  activeReport?: string;
}

/** Меню стенда: страницы модулей + список отчётов. */
export function buildNav(args: NavArgs): UiMenuGroup[] {
  const pageGroups = buildPageMenuGroups({
    manifests: args.manifests,
    pageHref,
    ...(args.activePage === undefined ? {} : { activeKey: args.activePage }),
  });
  const reportGroup: UiMenuGroup = {
    title: `Отчёты (${args.descriptors.length})`,
    items: args.descriptors.map((descriptor) => ({
      title: descriptor.title,
      href: reportHref(descriptor.key),
      ...(descriptor.key === args.activeReport ? { active: true } : {}),
    })),
  };
  return [...pageGroups, reportGroup];
}

function document(body: string, groups: readonly UiMenuGroup[]): string {
  return renderDocument({ documentTitle: PAGE_TITLE, note: DEV_NOTE, groups, body });
}

function hintsBlock(key: string): string {
  const hint = FILTER_HINTS[key];
  if (!hint || hint.keys.length === 0) return '';
  const rows = hint.keys
    .map((item) => `<div><code>${escapeHtml(item.key)}</code> — ${escapeHtml(item.values)}</div>`)
    .join('\n');
  return `<div class="hints">Фильтры отчёта (JSON):\n${rows}\n</div>`;
}

export function renderIndexPage(
  descriptors: readonly proposed_ReportDescriptor[],
  manifests: readonly ModuleManifest[],
): string {
  const body = `<section>
  <h2 class="report">Выберите страницу или отчёт</h2>
  <p class="subtitle">Слева — страницы и отчёты активных модулей. Данные берутся из локальной базы стенда (демо-сид, выдуманные данные).</p>
  <p class="empty">API: <code>GET /api/pages</code>, <code>GET /api/pages/&lt;ключ&gt;</code>, <code>GET /api/reports</code>, <code>GET /api/reports/&lt;ключ&gt;?filters=&lt;JSON&gt;</code>, <code>GET /api/reports/&lt;ключ&gt;/csv</code>, <code>GET /api/health</code>.</p>
</section>`;
  return document(body, buildNav({ descriptors, manifests }));
}

export interface ReportPageArgs {
  descriptors: readonly proposed_ReportDescriptor[];
  manifests: readonly ModuleManifest[];
  descriptor: proposed_ReportDescriptor;
  result: proposed_ReportResult;
  filtersText: string;
}

export function renderReportPage(args: ReportPageArgs): string {
  const { descriptors, manifests, descriptor, result, filtersText } = args;
  const key = descriptor.key;
  const filtersQuery = filtersText.trim() ? `?filters=${encodeURIComponent(filtersText)}` : '';
  const apiUrl = `/api/reports/${encodeURIComponent(key)}${filtersQuery}`;
  const csvUrl = `/api/reports/${encodeURIComponent(key)}/csv${filtersQuery}`;

  const content = renderReportResult(result);

  const body = `<section>
<form class="filters" method="get" action="${reportHref(key)}">
  <label for="filters">Фильтры (JSON)</label>
  <textarea id="filters" name="filters" spellcheck="false">${escapeHtml(filtersText)}</textarea>
  <div class="actions">
    <button type="submit">Построить</button>
    <a class="button ghost" href="${escapeHtml(csvUrl)}">CSV</a>
    <a class="button ghost" href="${escapeHtml(apiUrl)}">JSON</a>
    <button type="button" class="button ghost" onclick="window.print()">Печать</button>
  </div>
  ${hintsBlock(key)}
</form>
${content}
</section>`;
  return document(body, buildNav({ descriptors, manifests, activeReport: key }));
}

export interface ModulePageArgs {
  descriptors: readonly proposed_ReportDescriptor[];
  manifests: readonly ModuleManifest[];
  pageKey: string;
  view: proposed_PageView;
  reports: ReadonlyMap<string, proposed_ReportResult>;
  /** Параметры адреса страницы — ими предзаполняются поля формы. */
  params: proposed_PageParams;
}

export function renderModulePage(args: ModulePageArgs): string {
  const body = `<section>
${renderPageBody(args.view, {
  reports: args.reports,
  pageHref,
  params: args.params,
  formAction: pageHref(args.pageKey),
})}
</section>`;
  return document(body, buildNav({ descriptors: args.descriptors, manifests: args.manifests, activePage: args.pageKey }));
}

export function renderErrorPage(message: string, status: number, groups: readonly UiMenuGroup[] = []): string {
  const body = `<section>
  <div class="error">${escapeHtml(message)} (HTTP ${status})</div>
  <p class="empty"><a href="/">К списку страниц и отчётов</a></p>
</section>`;
  return document(body, groups);
}
