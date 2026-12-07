/**
 * Low-level state primitives shared by the card, civilization and engine modules:
 * seeded randomness, the time-ordered event queue and card-zone moves.
 *
 * Every function mutates the working copy owned by the reducer (`Ctx.g`) and appends
 * facts to `Ctx.ev`; nothing here is reachable from outside a transition.
 */
import { ja } from "../../content/ja.ts";
import {
  asCardInstanceId,
  asEventSeq,
  asYear,
  type CardInstance,
  type CardInstanceId,
  type CardKey,
  type DomainEvent,
  type GameState,
  type ScheduledEvent,
  type ScheduledEventKind,
} from "../types.ts";
import { knownSettledCount } from "../knowledge.ts";
import { nextFloat } from "./rng.ts";

/** Working context of one transition: the mutable clone and the facts it produced. */
export interface Ctx {
  readonly g: GameState;
  readonly ev: DomainEvent[];
}

/**
 * Stable processing order for simultaneous events (DESIGN.md §10): true events at the
 * stars first (arrivals, replicator landings, construction), then receptions on Earth
 * (news of local events, evolved transmissions, expedition reports).
 */
export const KIND_PRIORITY: Readonly<Record<ScheduledEventKind, number>> = {
  arrival: 0,
  auto_seed: 1,
  mega_step: 2,
  intel: 3,
  evolution: 4,
  report: 5,
};

/** Events that stop an `advance` because the player must decide something. */
export const DECISION_KINDS: readonly ScheduledEventKind[] = ["report", "evolution"];

/** Light-speed receptions on Earth; every other kind is a true local event at a star. */
export const RECEPTION_KINDS: readonly ScheduledEventKind[] = ["intel", "evolution", "report"];

export function compareEvents(a: ScheduledEvent, b: ScheduledEvent): number {
  return a.at - b.at || KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind] || a.seq - b.seq;
}

export function random(g: GameState): number {
  const r = nextFloat(g.rng);
  g.rng = r.next;
  return r.value;
}

/** Integer in [lo, hi] inclusive. */
export function randInt(g: GameState, lo: number, hi: number): number {
  return lo + Math.floor(random(g) * (hi - lo + 1));
}

/** Seeded Fisher–Yates shuffle that advances the game RNG. */
export function shuffle<T>(g: GameState, a: T[]): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random(g) * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
}

export function log(g: GameState, text: string, trueEvent?: boolean): void {
  g.history.push(trueEvent ? { year: g.year, text, trueEvent } : { year: g.year, text });
}

export function nextSeq(g: GameState): number {
  return ++g.serial;
}

export function createCard(g: GameState, key: CardKey): CardInstance {
  return { id: asCardInstanceId(nextSeq(g)), key };
}

export type EventInit = Omit<ScheduledEvent, "seq" | "at"> & { readonly at: number };

/**
 * Inserts an event keeping the queue strictly sorted by (at, kindPriority, seq).
 * Scheduling into the past is rejected (DESIGN.md §10).
 */
export function schedule(g: GameState, init: EventInit): ScheduledEvent {
  if (!Number.isFinite(init.at) || init.at < g.year) throw Error(ja.errors.pastEvent);
  const e: ScheduledEvent = { ...init, at: asYear(init.at), seq: asEventSeq(nextSeq(g)) };
  let lo = 0;
  let hi = g.queue.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compareEvents(g.queue[mid]!, e) <= 0) lo = mid + 1;
    else hi = mid;
  }
  g.queue.splice(lo, 0, e);
  return e;
}

/** Removes and returns a card from a zone, or null when absent. */
export function take(zone: CardInstance[], id: CardInstanceId | number): CardInstance | null {
  const i = zone.findIndex((c) => c.id === id);
  if (i < 0) return null;
  return zone.splice(i, 1)[0]!;
}

/** Draws from the deck until the hand holds `size` cards, reshuffling the discard pile. */
export function drawTo(g: GameState, size: number): void {
  while (g.hand.length < size) {
    if (!g.deck.length) {
      if (!g.discard.length) return;
      g.deck = g.discard;
      g.discard = [];
      shuffle(g, g.deck);
    }
    g.hand.push(g.deck.shift()!);
  }
}

/** All Earth-owned cards that still cycle through the deck (planted cards excluded). */
export function circulating(g: GameState): number {
  return g.hand.length + g.deck.length + g.discard.length + g.transit.length;
}

/**
 * Samples the Earth-known settled count for the growth chart. A sample in the same year
 * is overwritten, so a colony planted or reported right before the end is always shown.
 */
export function recordGrowth(g: GameState): void {
  const point = { year: g.year, count: knownSettledCount(g) };
  const last = g.growth.at(-1);
  if (last && last.year === g.year) g.growth[g.growth.length - 1] = point;
  else g.growth.push(point);
}

/** Year rounded for display in Japanese log lines. */
export function yearText(y: number): string {
  return "西暦" + Math.floor(y) + "年";
}
