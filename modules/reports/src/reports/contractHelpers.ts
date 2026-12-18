import type { proposed_ReportEntity } from '@matrica4/contract';
import {
  STATUS_CODES,
  UNKNOWN_CONTRACT_LABEL,
  computeObjectProgress,
  entityLabel,
  isEavFlagSet,
  normalizeText,
  pickHumanText,
  type StatusCode,
} from './shared.js';

/** Человеческая подпись договора из EAV; UUID не показываем. */
export function contractLabelOf(attrs: Readonly<Record<string, unknown>> | undefined): string {
  return pickHumanText(entityLabel(attrs)) || UNKNOWN_CONTRACT_LABEL;
}

/** Средний прогресс двигателей по договору — по флагам статусов, как в v3. */
export function progressByContractId(
  engines: readonly proposed_ReportEntity[],
): Map<string, { count: number; sum: number }> {
  const out = new Map<string, { count: number; sum: number }>();
  for (const engine of engines) {
    const attrs = engine.attrs ?? {};
    const contractId = normalizeText(attrs.contract_id, '');
    if (!contractId) continue;
    const flags: Partial<Record<StatusCode, boolean>> = {};
    for (const code of STATUS_CODES) flags[code] = isEavFlagSet(attrs[code]);
    const progress = computeObjectProgress(flags);
    const current = out.get(contractId) ?? { count: 0, sum: 0 };
    current.count += 1;
    current.sum += progress;
    out.set(contractId, current);
  }
  return out;
}
