import type { proposed_ReportEntity } from '@matrica4/contract';
import {
  STATUS_CODES,
  asNumber,
  isEavFlagSet,
  normalizeText,
  type StatusCode,
} from './shared.js';

/**
 * Помощники домена двигателей (перенос `contract.ts` / `reportEngineShippingState.ts` v3).
 *
 * Источник — EAV-карточка двигателя. Строгую таблицу `erp_engine_cards` v4 не
 * читает: в v3 это триггерное зеркало EAV, а не источник правды (заморозка E5
 * не сделана), и в ней нет `engine_phase`, `engine_reservation`, вложений и
 * легаси-дат. Подробности — в `docs/ROADMAP.md`.
 */

export type EngineStatusFlags = Partial<Record<StatusCode, boolean>>;

export function readStatusFlags(attrs: Readonly<Record<string, unknown>>): EngineStatusFlags {
  const flags: EngineStatusFlags = {};
  for (const code of STATUS_CODES) flags[code] = isEavFlagSet(attrs[code]);
  return flags;
}

/** Утильный двигатель: подтверждён утиль или отправлен на переработку (как v3). */
export function isScrapEngine(flags: EngineStatusFlags): boolean {
  return flags.status_scrap_confirmed === true || flags.status_rework_sent === true;
}

/**
 * Флаг отгрузки в `resolveEngineShippingState` v3 — строже `isEavFlagSet`:
 * `true`, `1` и строка `'true'`; строка `'1'` флагом не считается.
 */
export function isShippingFlagSet(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  return false;
}

/** Дата прихода: `arrival_date`, при пустой — `acceptance_at` (как v3). */
export function engineArrivalMs(attrs: Readonly<Record<string, unknown>>): number | null {
  return asNumber(attrs.arrival_date) ?? asNumber(attrs.acceptance_at);
}

/**
 * Дата отгрузки заказчику: дата отправки, затем дата приёмки, затем легаси
 * `shipping_date` (цепочка приоритета v3).
 */
export function engineShippingDateMs(attrs: Readonly<Record<string, unknown>>): number | null {
  return (
    asNumber(attrs.status_customer_sent_date) ??
    asNumber(attrs.status_customer_accepted_date) ??
    asNumber(attrs.shipping_date)
  );
}

export interface EngineFlowState {
  flags: EngineStatusFlags;
  arrivalMs: number | null;
  shippingDateMs: number | null;
  scrap: boolean;
  leftFactory: boolean;
  atFactory: boolean;
  shipped: boolean;
  scrapSent: boolean;
  scrapAtFactory: boolean;
  inRepair: boolean;
  repairActive: boolean;
}

/**
 * Состояние двигателя для отчёта о движении.
 *
 * Упрощение относительно v3: v3 дополнительно читает операции
 * (`repair_history_entry`, `engine_inventory`) и критерий утиля по деталям.
 * Порт v4 эти источники не видит, поэтому `stageShipped`, `hasScrapBranch` и
 * `criterionUtil` считаются не заданными: отгрузка и утиль определяются только
 * флагами и датами карточки.
 */
export function resolveEngineFlowState(
  attrs: Readonly<Record<string, unknown>>,
): EngineFlowState {
  const flags = readStatusFlags(attrs);
  const arrivalMs = engineArrivalMs(attrs);
  const shippingDateMs = engineShippingDateMs(attrs);
  const scrap = isScrapEngine(flags);
  const customerSent = isShippingFlagSet(attrs.status_customer_sent);
  const customerAccepted = isShippingFlagSet(attrs.status_customer_accepted);
  const baseLeftFactory = shippingDateMs != null || customerSent || customerAccepted;
  const leftFactory = baseLeftFactory || flags.status_rework_sent === true;
  const atFactory = !leftFactory;
  return {
    flags,
    arrivalMs,
    shippingDateMs,
    scrap,
    leftFactory,
    atFactory,
    shipped: !scrap && leftFactory,
    scrapSent: scrap && leftFactory,
    scrapAtFactory: scrap && atFactory,
    inRepair: atFactory && !scrap,
    repairActive: flags.status_repair_started === true,
  };
}

/**
 * Заказчик двигателя: сначала заказчик договора, при его отсутствии — карточка
 * двигателя (`counterparty_id` ?? `customer_id`), как `resolveEngineCustomer` v3.
 */
export function resolveEngineCustomerId(
  attrs: Readonly<Record<string, unknown>>,
  contractCustomerId: string,
): string {
  if (contractCustomerId) return contractCustomerId;
  return normalizeText(attrs.counterparty_id ?? attrs.customer_id, '');
}

/** Канонический токен раздела договора: `ДС N` — допсоглашение, всё прочее — основной. */
export function engineSectionToken(raw: unknown): { token: string; isAddon: boolean } {
  const value = normalizeText(raw, '').replace(/\s+/g, ' ');
  return { token: value, isAddon: /^ДС\s/i.test(value) };
}

/** Текст для поиска по номеру: номер, легаси-номер, внутренний номер и id. */
export function engineNumberHaystack(engine: proposed_ReportEntity): string {
  const attrs = engine.attrs ?? {};
  return [
    normalizeText(attrs.engine_number, ''),
    normalizeText(attrs.number, ''),
    normalizeText(attrs.engine_internal_number, ''),
    engine.id,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
