import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { proposed_ReportDataPort, proposed_ReportFilters } from '@matrica4/contract';
import type { Kernel } from '@matrica4/kernel';
import { collectPageReports } from '@matrica4/ui-shell';
import {
  buildNav,
  renderCsv,
  renderErrorPage,
  renderIndexPage,
  renderModulePage,
  renderReportPage,
} from './render.js';

/**
 * HTTP-оболочка локального стенда.
 *
 * Только чтение: исполняет страницы и отчёты активных модулей поверх
 * переданного порта данных и отдаёт результат страницей, JSON или CSV.
 * Никакой записи в базу, никакой авторизации — стенд поднимается на локальной
 * машине разработки.
 */

export interface DevServerOptions {
  kernel: Kernel;
  data: proposed_ReportDataPort;
}

type ParsedFilters =
  | { ok: true; filters: proposed_ReportFilters | undefined }
  | { ok: false; error: string };

export function parseFilters(raw: string | null): ParsedFilters {
  if (raw === null || raw.trim() === '') return { ok: true, filters: undefined };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: `filters: не JSON (${String(err)})` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'filters: ожидается JSON-объект' };
  }
  return { ok: true, filters: parsed as proposed_ReportFilters };
}

function send(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string,
  headOnly: boolean,
  extraHeaders: Record<string, string> = {},
): void {
  const buffer = Buffer.from(body, 'utf8');
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': String(buffer.byteLength),
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  if (headOnly) res.end();
  else res.end(buffer);
}

function safeFileName(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9_-]/g, '_') || 'report';
}

/**
 * Параметры адреса: одиночный параметр — строка, повторяющийся — массив
 * значений в порядке появления (`multiselect` отправляет отметки именно так).
 *
 * Объект создаётся без прототипа: параметр с именем `constructor`, `toString`
 * или `__proto__` — обычный строковый параметр, а не унаследованное свойство
 * `Object.prototype` (иначе повторяющийся `?constructor=1&constructor=2` ронял
 * оболочку, а модуль читал бы из параметров чужие функции).
 */
function queryParams(url: URL): Record<string, string | string[]> {
  const params = Object.create(null) as Record<string, string | string[]>;
  for (const [key, value] of url.searchParams) {
    const current = params[key];
    if (current === undefined) params[key] = value;
    else if (typeof current === 'string') params[key] = [current, value];
    else current.push(value);
  }
  return params;
}

async function handle(req: IncomingMessage, res: ServerResponse, options: DevServerOptions): Promise<void> {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    send(res, 405, 'text/plain; charset=utf-8', 'Метод не поддерживается: оболочка только читает.', false);
    return;
  }
  const headOnly = method === 'HEAD';
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = decodeURIComponent(url.pathname);
  const { kernel, data } = options;
  const descriptors = kernel.reports.list();
  const pageDescriptors = kernel.pages.list();
  const manifests = kernel.activeManifests();
  const nav = () => buildNav({ descriptors, manifests });

  if (path === '/') {
    send(res, 200, 'text/html; charset=utf-8', renderIndexPage(descriptors, manifests), headOnly);
    return;
  }

  if (path === '/api/health') {
    const modules = kernel.report();
    const body = {
      modules,
      reports: descriptors.length,
      pages: pageDescriptors.length,
      activeModules: modules.filter((module) => module.state === 'active').length,
    };
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(body, null, 2), headOnly);
    return;
  }

  if (path === '/api/reports') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(descriptors, null, 2), headOnly);
    return;
  }

  if (path === '/api/pages') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(pageDescriptors, null, 2), headOnly);
    return;
  }

  // ── Страницы модулей ──────────────────────────────────────────────────────
  const pageMatch = /^\/p\/(.+)$/.exec(path);
  const pageApiMatch = /^\/api\/pages\/(.+)$/.exec(path);
  const pageKey = pageMatch?.[1] ?? pageApiMatch?.[1];
  if (pageKey) {
    const descriptor = pageDescriptors.find((item) => item.key === pageKey);
    if (!descriptor) {
      const message = `Страница «${pageKey}» не зарегистрирована`;
      if (pageMatch) {
        send(res, 404, 'text/html; charset=utf-8', renderErrorPage(message, 404, nav()), headOnly);
      } else {
        send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: message }), headOnly);
      }
      return;
    }
    const result = await kernel.pages.execute(pageKey, { data, params: queryParams(url) });
    if (!result.ok) {
      if (pageMatch) {
        send(res, 500, 'text/html; charset=utf-8', renderErrorPage(result.error, 500, nav()), headOnly);
      } else {
        send(res, 500, 'application/json; charset=utf-8', JSON.stringify(result), headOnly);
      }
      return;
    }
    if (pageApiMatch) {
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify(result, null, 2), headOnly);
      return;
    }
    // Блоки `report` исполняет оболочка — модуль про отчёты не знает.
    const reports = await collectPageReports(result.view, (key, filters) =>
      kernel.reports.execute(key, data, filters),
    );
    send(
      res,
      200,
      'text/html; charset=utf-8',
      renderModulePage({
        descriptors,
        manifests,
        pageKey,
        view: result.view,
        reports,
        params: queryParams(url),
      }),
      headOnly,
    );
    return;
  }

  // ── Отчёты ────────────────────────────────────────────────────────────────
  const reportPageMatch = /^\/r\/(.+)$/.exec(path);
  const apiMatch = /^\/api\/reports\/(.+?)(\/csv)?$/.exec(path);

  const key = reportPageMatch?.[1] ?? apiMatch?.[1];
  if (!key) {
    send(res, 404, 'text/html; charset=utf-8', renderErrorPage('Страница не найдена', 404, nav()), headOnly);
    return;
  }

  const descriptor = descriptors.find((item) => item.key === key);
  if (!descriptor) {
    const message = `Отчёт «${key}» не зарегистрирован`;
    if (reportPageMatch) {
      send(res, 404, 'text/html; charset=utf-8', renderErrorPage(message, 404, nav()), headOnly);
    } else {
      send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: message }), headOnly);
    }
    return;
  }

  const filtersRaw = url.searchParams.get('filters');
  const parsed = parseFilters(filtersRaw);
  if (!parsed.ok) {
    if (reportPageMatch) {
      send(res, 400, 'text/html; charset=utf-8', renderErrorPage(parsed.error, 400, nav()), headOnly);
    } else {
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: parsed.error }), headOnly);
    }
    return;
  }

  const result = await kernel.reports.execute(key, data, parsed.filters);

  if (reportPageMatch) {
    send(
      res,
      result.ok ? 200 : 500,
      'text/html; charset=utf-8',
      renderReportPage({
        descriptors,
        manifests,
        descriptor,
        result,
        filtersText: filtersRaw ?? '',
      }),
      headOnly,
    );
    return;
  }

  if (apiMatch?.[2]) {
    if (!result.ok) {
      send(res, 500, 'application/json; charset=utf-8', JSON.stringify(result), headOnly);
      return;
    }
    send(res, 200, 'text/csv; charset=utf-8', `\uFEFF${renderCsv(result)}`, headOnly, {
      'content-disposition': `attachment; filename="${safeFileName(result.reportId)}.csv"`,
    });
    return;
  }

  send(res, result.ok ? 200 : 500, 'application/json; charset=utf-8', JSON.stringify(result, null, 2), headOnly);
}

export function createDevServer(options: DevServerOptions): Server {
  return createServer((req, res) => {
    handle(req, res, options).catch((err: unknown) => {
      const message = `Оболочка упала: ${String(err)}`;
      if (res.headersSent) {
        res.end();
        return;
      }
      send(res, 500, 'text/html; charset=utf-8', renderErrorPage(message, 500), false);
    });
  });
}
