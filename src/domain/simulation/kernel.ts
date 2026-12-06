/**
 * Low-level state primitives shared by the card, civilization and engine modules:
 * deterministic randomness, the time-ordered event queue, light-speed reports,
 * mission launches, reservations and card-zone moves.
 *
 * Every function mutates the working copy owned by the reducer (`Ctx.g`) and
 * appends facts to `Ctx.ev`; nothing here is reachable from outside a transition.
 */
import { commDelay, distance, flight, selectInterstellarPropulsion } from "../physics/physics.ts";
import {
  asCardInstanceId,
  asEventSeq,
  asYear,
  type CardInstance,
  type CardInstanceId,
  type CardKey,
  type CivilizationId,
  type DomainEvent,
  type EventSeq,
  type GameState,
  type HullId,
  type PolicyMode,
  type ScheduledEvent,
  type ScheduledEventKind,
  type SystemId,
  type TechId,
  type Year,
} from "../types.ts";
import { nextFloat } from "./rng.ts";

/** Working context of one transition: the mutable clone and the facts it produced. */
export interface Ctx {
  readonly g: GameState;
  readonly ev: DomainEvent[];
}

/** Stable processing order for simultaneous events (DESIGN.md §10). */
export const KIND_PRIORITY: Readonly<Record<ScheduledEventKind, number>> = {
  arrival: 0,
  tech: 1,
  order: 2,
  policy: 3,
  build: 4,
  transfer: 5,
  notice: 6,
};

/** Keys whose result report releases a system reservation and clears flight forecasts. */
export const MISSION_KEYS: readonly CardKey[] = ["shuttle", "scout", "colony", "probe", "habitat"];
/** Hulls that only survey; a faster ship may overtake them (後発先着). */
export const SURVEY_KEYS: readonly CardKey[] = ["shuttle", "scout"];

export function compareEvents(a: ScheduledEvent, b: ScheduledEvent): number {
  return a.at - b.at || KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind] || a.seq - b.seq;
}

export function random(g: GameState): number {
  const r = nextFloat(g.rng);
  g.rng = r.next;
  return r.value;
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

export function createCard(g: GameState, key: CardKey): CardInstance {
  return { id: asCardInstanceId(++g.serial), key };
}

export function union(a: readonly TechId[], b: readonly TechId[] = []): TechId[] {
  const out = [...a];
  for (const t of b) if (!out.includes(t)) out.push(t);
  return out;
}

export type EventInit = Omit<ScheduledEvent, "seq" | "at"> & { readonly at: number };

/** Inserts an event keeping the queue strictly sorted by (at, kindPriority, seq). */
export function schedule(g: GameState, init: EventInit): ScheduledEvent {
  if (!Number.isFinite(init.at) || init.at < g.year)
    throw Error("過去へのイベントは登録できません");
  const e: ScheduledEvent = { ...init, at: asYear(init.at), seq: asEventSeq(++g.serial) };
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

/** Events that still keep a ship, a habitat crew or a construction crew bound for a system. */
export function pendingMissions(g: GameState, to: SystemId): ScheduledEvent[] {
  return [...g.queue, ...g.waiting].filter(
    (e) =>
      e.to === to &&
      (e.kind === "arrival" || e.kind === "build" || (e.kind === "order" && e.key === "habitat")),
  );
}

export function reserve(g: GameState, to: SystemId): void {
  if (!g.reserved.includes(to)) g.reserved.push(to);
}

/**
 * Releases a reservation once no mission remains en route or under construction
 * and no mission report from that system is still travelling to the command post.
 */
export function release(g: GameState, id: SystemId): void {
  if (pendingMissions(g, id).length) return;
  if (g.queue.some((e) => e.kind === "notice" && e.from === id && MISSION_KEYS.includes(e.key)))
    return;
  g.reserved = g.reserved.filter((n) => n !== id);
}

export interface NoticeOptions {
  readonly card?: CardInstanceId;
  readonly observedIds?: readonly SystemId[];
  /** Flight forecast (arrival event seq) whose report this notice delivers. */
  readonly flight?: EventSeq;
}

/**
 * Sends the true local state of a system to the command post at light speed.
 * The command post itself updates its own knowledge immediately.
 */
export function notice(
  c: Ctx,
  id: SystemId,
  key: CardKey,
  opts: NoticeOptions = {},
): ScheduledEvent | null {
  const { g } = c;
  const s = g.stars[id]!;
  if (id === g.command) {
    s.known = structuredClone(s.site);
    s.received = g.year;
    for (const o of opts.observedIds ?? []) g.stars[o]!.known.observed = true;
    return null;
  }
  const home = g.stars[g.command]!;
  const e = schedule(g, {
    kind: "notice",
    at: g.year + commDelay(distance(s, home), s.site.tech),
    from: id,
    to: g.command,
    key,
    card: opts.card ?? asCardInstanceId(0),
    auto: false,
    parent: s.site.civ,
  });
  e.data = structuredClone(s.site);
  if (opts.observedIds?.length) e.observedIds = [...opts.observedIds];
  if (opts.flight !== undefined) {
    // The forecast always shows the true reception year of this report.
    const flight = opts.flight;
    g.flights = g.flights.map((f) => (f.id === flight ? { ...f, report: e.at } : f));
  }
  return e;
}

/** Light-speed message from a sender station (orders, policies, technology, transfers). */
export function messageAt(g: GameState, from: SystemId, to: SystemId): Year {
  const a = g.stars[from]!;
  const b = g.stars[to]!;
  return asYear(g.year + commDelay(distance(a, b), a.site.tech));
}

export interface LaunchOptions {
  readonly card: CardInstanceId;
  readonly auto: boolean;
  readonly policies?: readonly PolicyMode[];
}

/**
 * Launches a hull with the fastest compatible propulsion known at the origin.
 * Departure fixes speed, destination and arrival; later research never speeds it up.
 */
export function launch(
  c: Ctx,
  from: SystemId,
  to: SystemId,
  key: CardKey,
  hull: HullId,
  opts: LaunchOptions,
): ScheduledEvent {
  const { g } = c;
  const a = g.stars[from]!;
  const b = g.stars[to]!;
  const spec = selectInterstellarPropulsion(a.site.tech, hull);
  if (!spec) throw Error("恒星間推進の研究が必要");
  const d = distance(a, b);
  const f = flight(d, spec.beta);
  reserve(g, to);
  const e = schedule(g, {
    kind: "arrival",
    at: g.year + f.years,
    from,
    to,
    key,
    card: opts.card,
    auto: opts.auto,
    parent: a.site.civ,
    beta: spec.beta,
    ...(opts.policies ? { policies: [...opts.policies] } : {}),
  });
  e.cargoTech = [...a.site.tech];
  if (!opts.auto && from === g.command) {
    g.flights.push({
      id: e.seq,
      from,
      to,
      key,
      hull,
      propulsion: spec.id,
      beta: spec.beta,
      departure: g.year,
      arrival: e.at,
      report: forecastReport(g, e.at, to, e.cargoTech),
      properYears: f.proper,
    });
  }
  c.ev.push({
    kind: "mission_launched",
    year: g.year,
    from,
    to,
    key,
    beta: spec.beta,
    auto: opts.auto,
  });
  return e;
}

/** First possible reception year of the report sent on arrival (DESIGN.md §6.3). */
export function forecastReport(
  g: GameState,
  arrival: number,
  to: SystemId,
  cargoTech: readonly TechId[],
): Year {
  const b = g.stars[to]!;
  const senderTech = union(b.site.tech, cargoTech);
  if (to === g.command) return asYear(arrival);
  return asYear(arrival + commDelay(distance(b, g.stars[g.command]!), senderTech));
}

/** Moves a card from transit to the permanent zone (docked vessel or installed facility). */
export function dock(g: GameState, id: CardInstanceId): void {
  const i = g.transit.findIndex((x) => x.id === id);
  if (i >= 0) g.permanent.push(...g.transit.splice(i, 1));
}

/** Moves a card from transit to the retired zone (late or redundant vessel). */
export function retireTransit(c: Ctx, id: CardInstanceId): void {
  const { g } = c;
  const i = g.transit.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [card] = g.transit.splice(i, 1);
  g.retired.push(card!);
  c.ev.push({ kind: "card_retired", year: g.year, cardId: card!.id, key: card!.key });
}

export function civOf(g: GameState, id: SystemId): CivilizationId {
  return g.stars[id]!.site.civ;
}
