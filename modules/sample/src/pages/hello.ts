import type { proposed_PageProvider, proposed_PageView } from '@matrica4/contract';

/**
 * Страница-образец (Ф1.5): минимальный провайдер декларативной страницы.
 *
 * Ядро грузит этот файл как `PageContribution.entry` и требует default-экспорт
 * функции-провайдера. Параметры запроса приходят в `ctx.params` — оболочка
 * отдаёт их странице как есть, разбор — дело модуля.
 */

const DEFAULT_NAME = 'Матрица 4';

export function renderHello(name = DEFAULT_NAME): string {
  return `Привет от модуля-образца: ${name}`;
}

const buildHello: proposed_PageProvider = (ctx) => {
  // Параметр может прийти несколько раз (форма с одинаковыми именами полей):
  // поле, объявленное не как `multiselect`, берёт последнее значение.
  const raw = ctx.params.name;
  const list = typeof raw === 'string' ? [raw] : raw;
  const last = list && list.length > 0 ? list[list.length - 1] : undefined;
  const name = (last ?? '').trim() || DEFAULT_NAME;
  const view: proposed_PageView = {
    title: 'Страница-образец',
    subtitle: 'Минимальный вклад модуля в оболочку',
    blocks: [
      { kind: 'text', text: renderHello(name) },
      {
        kind: 'text',
        text: 'Параметр адреса: /p/sample.sample-page?name=Завод',
      },
      {
        kind: 'stats',
        title: 'Что здесь проверяется',
        items: [
          { label: 'Провайдер', value: 'default-экспорт' },
          { label: 'Параметры', value: 'ctx.params' },
        ],
      },
    ],
  };
  return view;
};

export default buildHello;
