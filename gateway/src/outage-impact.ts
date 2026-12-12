import type { Movement } from './audit.ts';
import type { RawJournal } from './mydoc/api.ts';

/** The whole visit must be moved, even if only one service requires the machine. */
export function visitValue(j: RawJournal): number | null {
  const active = j.details.filter((d) => d.detail_status !== 0);
  if (!active.length || active.some((d) => d.cost == null || !Number.isFinite(Number(d.cost)) || Number(d.cost) < 0)) return null;
  return active.reduce((sum, d) => sum + Number(d.cost), 0);
}

export function exposure(amounts: (number | null)[]) {
  return {
    atRisk: amounts.reduce<number>((sum, n) => sum + (n ?? 0), 0),
    unpriced: amounts.filter((n) => n === null).length,
  };
}

/** Replay the clinic's append-only events. Only count an original visit once per incident.
 * A later cancellation removes the credit, and a more expensive slot cannot inflate it. */
export function outageImpact(outageId: number, events: Movement[]) {
  const snapshot = events.find((e) => e.action === 'outage_announced' && e.details.outageId === outageId);
  if (!snapshot || !Array.isArray(snapshot.details.prices)) return null;
  const prices = new Map<number, number | null>(snapshot.details.prices);
  const retained = new Map<number, { original: number | null; current: number | null }>();
  for (const { id, action, details } of events) {
    if (id <= snapshot.id || typeof details.appointmentId !== 'number') continue;
    const source = details.appointmentId;
    if (action === 'appointment_cancelled') {
      retained.delete(source);
    } else if (action === 'appointment_moved') {
      const previous = retained.get(source);
      if (!previous && !(prices.has(source) && Array.isArray(details.outageIds) && details.outageIds.includes(outageId))) continue;
      const original = previous ? previous.original : prices.get(source)!;
      const current = typeof details.amount === 'number' && details.amount >= 0 ? details.amount : null;
      retained.delete(source);
      retained.set(Number(details.replacementId ?? source), { original, current });
    }
  }
  let saved = 0;
  let unpricedMoves = 0;
  for (const { original, current } of retained.values()) {
    if (original == null || current == null) unpricedMoves++;
    else saved += Math.min(original, current);
  }
  return { ...exposure([...prices.values()]), moved: retained.size, saved, unpricedMoves };
}
