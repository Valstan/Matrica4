import type {
  ModuleManifest,
  proposed_PageBlock,
  proposed_PageField,
  proposed_PageFormBlock,
  proposed_PageLinksBlock,
  proposed_PageReportBlock,
  proposed_PageStatsBlock,
  proposed_PageTableBlock,
  proposed_PageView,
  proposed_ReportCellValue,
  proposed_ReportFilters,
  proposed_ReportResult,
} from '@matrica4/contract';
import { escapeHtml, renderDocument, renderReportResult, renderTable, type UiMenuGroup } from './html.js';

/**
 * Рендер декларативных страниц модулей (Ф1.5).
 *
 * Модуль не рисует интерфейс: он возвращает `proposed_PageView`, оболочка
 * рендерит его сама. Блок `report` ссылается на отчёт по ключу — исполняет
 * его оболочка (`collectPageReports`), модуль про отчёты ничего не знает.
 * Блок `form` объявляет поля ввода; оболочка рисует форму и отправляет её
 * `GET` на ту же страницу — записи нет, меняются только параметры адреса.
 */

export interface UiPageRenderOptions {
  /** Результаты отчётов, собранные `collectPageReports` для этой страницы. */
  reports: ReadonlyMap<string, proposed_ReportResult>;
  /** Ссылка на страницу по её глобальному ключу. */
  pageHref(pageKey: string): string;
  /** Параметры адреса страницы — ими предзаполняются поля формы. */
  params?: Readonly<Record<string, string>>;
  /** Адрес текущей страницы без параметров: `action` формы и кнопка «Сбросить». */
  formAction?: string;
}

/** Ключ результата отчёта для блока: один ключ отчёта + его фильтры. */
export function reportBlockKey(block: proposed_PageReportBlock): string {
  return `${block.reportKey}\u0000${JSON.stringify(block.filters ?? null)}`;
}

export type UiReportExecutor = (
  reportKey: string,
  filters?: proposed_ReportFilters,
) => Promise<proposed_ReportResult>;

/**
 * Исполняет все блоки `report` страницы через переданный исполнитель.
 * Ошибка исполнения не роняет страницу: в карте окажется `{ ok: false }`.
 */
export async function collectPageReports(
  view: proposed_PageView,
  execute: UiReportExecutor,
): Promise<Map<string, proposed_ReportResult>> {
  const collected = new Map<string, proposed_ReportResult>();
  for (const block of view.blocks) {
    if (block.kind !== 'report') continue;
    const key = reportBlockKey(block);
    if (collected.has(key)) continue;
    try {
      collected.set(key, await execute(block.reportKey, block.filters));
    } catch (err) {
      collected.set(key, { ok: false, error: `отчёт ${block.reportKey} не исполнен: ${String(err)}` });
    }
  }
  return collected;
}

function formatStatValue(value: proposed_ReportCellValue): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return value;
}

function blockTitle(title: string | undefined): string {
  return title ? `<h3>${escapeHtml(title)}</h3>` : '';
}

function renderStats(block: proposed_PageStatsBlock): string {
  const cards = block.items
    .map(
      (item) =>
        `<div class="stat"><span class="label">${escapeHtml(item.label)}</span><span class="value">${escapeHtml(
          formatStatValue(item.value),
        )}</span></div>`,
    )
    .join('\n');
  return `${blockTitle(block.title)}<div class="stats">\n${cards}\n</div>`;
}

function renderTableBlock(block: proposed_PageTableBlock): string {
  return `${blockTitle(block.title)}${renderTable(block.columns, block.rows)}`;
}

function renderLinks(block: proposed_PageLinksBlock, pageHref: (pageKey: string) => string): string {
  const items = block.items
    .map((item) => `<li><a href="${escapeHtml(pageHref(item.pageKey))}">${escapeHtml(item.title)}</a></li>`)
    .join('\n');
  return `${blockTitle(block.title)}<ul class="links">\n${items}\n</ul>`;
}

const FIELD_TRUE = ['1', 'true', 'on', 'yes'];

/** `id` поля: имя параметра может содержать только безопасные символы. */
function fieldId(name: string, blockIndex: number): string {
  return `field-${blockIndex}-${name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function renderFieldInput(
  field: proposed_PageField,
  params: Readonly<Record<string, string>>,
  id: string,
): string {
  // Значение обрезается так же, как при приведении к фильтру
  // (`proposed_pageFieldValue`): форма и фильтр не расходятся.
  const value = (params[field.name] ?? field.initial ?? '').trim();
  const common = `id="${escapeHtml(id)}" name="${escapeHtml(field.name)}"`;
  switch (field.kind) {
    case 'checkbox': {
      // Скрытое поле даёт «false», когда флажок не отмечен: форма без JS
      // не умеет отправлять пустое значение, а «не задано» и «выключено» —
      // разные вещи. При отмеченном флажке параметр приходит дважды,
      // и оболочка берёт последнее значение.
      const checked = FIELD_TRUE.includes(value.trim().toLowerCase());
      return `<input type="hidden" name="${escapeHtml(field.name)}" value="false">
<input type="checkbox" ${common} value="true"${checked ? ' checked' : ''}>`;
    }
    case 'number':
      return `<input type="number" ${common} value="${escapeHtml(value)}">`;
    case 'date':
      return `<input type="date" ${common} value="${escapeHtml(value)}">`;
    case 'select': {
      const empty =
        field.options?.some((option) => option.value === '') === true
          ? ''
          : '<option value="">— не задано —</option>';
      const options = (field.options ?? [])
        .map(
          (option) =>
            `<option value="${escapeHtml(option.value)}"${option.value === value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`,
        )
        .join('\n');
      return `<select ${common}>
${empty}
${options}
</select>`;
    }
    case 'text':
      return `<input type="text" ${common} value="${escapeHtml(value)}">`;
  }
}

function renderForm(block: proposed_PageFormBlock, options: UiPageRenderOptions, blockIndex: number): string {
  const params = options.params ?? {};
  const fields = block.fields
    .map((field) => {
      const id = fieldId(field.name, blockIndex);
      const hint = field.hint ? `\n<small class="hint">${escapeHtml(field.hint)}</small>` : '';
      return `<div class="field">
<label for="${escapeHtml(id)}">${escapeHtml(field.label)}</label>
${renderFieldInput(field, params, id)}${hint}
</div>`;
    })
    .join('\n');
  const action = options.formAction ? ` action="${escapeHtml(options.formAction)}"` : '';
  const reset = options.formAction
    ? `<a class="button ghost" href="${escapeHtml(options.formAction)}">${escapeHtml(block.resetLabel ?? 'Сбросить')}</a>`
    : '';
  return `${blockTitle(block.title)}<form class="page-form" method="get"${action}>
${fields}
  <div class="actions">
    <button type="submit">${escapeHtml(block.submitLabel ?? 'Построить')}</button>
    ${reset}
  </div>
</form>`;
}

function renderBlock(block: proposed_PageBlock, options: UiPageRenderOptions, blockIndex: number): string {
  switch (block.kind) {
    case 'text':
      return `<p class="text">${escapeHtml(block.text)}</p>`;
    case 'stats':
      return renderStats(block);
    case 'table':
      return renderTableBlock(block);
    case 'links':
      return renderLinks(block, options.pageHref);
    case 'form':
      return renderForm(block, options, blockIndex);
    case 'report': {
      const result = options.reports.get(reportBlockKey(block));
      if (!result) {
        return `<div class="error">Отчёт «${escapeHtml(block.reportKey)}» не был исполнен оболочкой.</div>`;
      }
      return renderReportResult(result, block.title);
    }
  }
}

/** Тело страницы: заголовок, подзаголовок и блоки. */
export function renderPageBody(view: proposed_PageView, options: UiPageRenderOptions): string {
  const subtitle = view.subtitle ? `<p class="subtitle">${escapeHtml(view.subtitle)}</p>` : '';
  const blocks = view.blocks
    .map((block, index) => `<div class="block">\n${renderBlock(block, options, index)}\n</div>`)
    .join('\n');
  return `<h2 class="report">${escapeHtml(view.title)}</h2>
${subtitle}
${blocks}`;
}

/** Полный документ страницы модуля. */
export function renderPageDocument(
  view: proposed_PageView,
  options: UiPageRenderOptions & { documentTitle: string; note?: string; groups: readonly UiMenuGroup[] },
): string {
  const section = `<section>\n${renderPageBody(view, options)}\n</section>`;
  return renderDocument({
    documentTitle: options.documentTitle,
    ...(options.note === undefined ? {} : { note: options.note }),
    groups: options.groups,
    body: section,
  });
}

export interface UiPageMenuOptions {
  manifests: readonly ModuleManifest[];
  pageHref(pageKey: string): string;
  activeKey?: string;
}

/**
 * Меню страниц по манифестам активных модулей: сначала пункты `contributes.menu`
 * (по `order`, затем по названию), затем страницы, на которые меню не ссылается.
 */
export function buildPageMenuGroups(options: UiPageMenuOptions): UiMenuGroup[] {
  const groups: UiMenuGroup[] = [];
  for (const manifest of options.manifests) {
    const pages = manifest.contributes?.pages ?? [];
    if (pages.length === 0) continue;
    const menu = [...(manifest.contributes?.menu ?? [])].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title, 'ru'),
    );
    const items = menu.map((item) => ({ title: item.title, pageId: item.pageId }));
    const covered = new Set(menu.map((item) => item.pageId));
    for (const page of pages) {
      if (!covered.has(page.id)) items.push({ title: page.title, pageId: page.id });
    }
    groups.push({
      title: manifest.title,
      items: items.map((item) => {
        const key = `${manifest.name}.${item.pageId}`;
        return {
          title: item.title,
          href: options.pageHref(key),
          ...(key === options.activeKey ? { active: true } : {}),
        };
      }),
    });
  }
  return groups;
}
