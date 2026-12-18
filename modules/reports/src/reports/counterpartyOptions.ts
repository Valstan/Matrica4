import type { proposed_ReportDataPort, proposed_ReportEntity } from '@matrica4/contract';
import { UNKNOWN_ENTITY_LABEL, entityLabel, normalizeText } from './shared.js';

/** Подпись «контрагент не указан» — как в v3 (`buildCounterpartyOptions`). */
export const UNKNOWN_COUNTERPARTY_LABEL = '(не указан)';

export interface CounterpartyLookup {
  readonly attrsById: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  /** Подпись контрагента по id (id, которого нет в справочнике, → «(не указан)»). */
  nameOf(id: string): string;
  innOf(id: string): string;
}

/**
 * Справочник контрагентов из EAV-типов `counterparty` и `customer` (как v3).
 * Тип, не разрешённый портом, пропускается; если недоступны оба — ошибка порта.
 */
export async function loadCounterparties(data: proposed_ReportDataPort): Promise<CounterpartyLookup> {
  const settled = await Promise.allSettled([
    data.listEntities('counterparty'),
    data.listEntities('customer'),
  ]);
  const fulfilled = settled.filter(
    (result): result is PromiseFulfilledResult<readonly proposed_ReportEntity[]> =>
      result.status === 'fulfilled',
  );
  if (fulfilled.length === 0) {
    const first = settled[0];
    if (first && first.status === 'rejected') throw first.reason;
  }
  const attrsById = new Map<string, Readonly<Record<string, unknown>>>();
  const labels = new Map<string, string>();
  for (const result of fulfilled) {
    for (const entity of result.value) {
      const attrs = entity.attrs ?? {};
      attrsById.set(entity.id, attrs);
      const label = normalizeText(entityLabel(attrs), '');
      labels.set(entity.id, label || UNKNOWN_COUNTERPARTY_LABEL);
    }
  }
  return {
    attrsById,
    nameOf(id: string): string {
      if (!id) return UNKNOWN_COUNTERPARTY_LABEL;
      return normalizeText(labels.get(id), '') || UNKNOWN_COUNTERPARTY_LABEL;
    },
    innOf(id: string): string {
      if (!id) return '';
      return normalizeText(attrsById.get(id)?.inn, '');
    },
  };
}

export function normalizeEntityLabel(attrs: Readonly<Record<string, unknown>> | undefined): string {
  return entityLabel(attrs) || UNKNOWN_ENTITY_LABEL;
}
