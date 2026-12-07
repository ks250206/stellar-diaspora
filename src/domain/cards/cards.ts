/**
 * Card-zone rules and command validation (DESIGN.md §2, §4, §6.2). Every validator
 * returns "" when the command is allowed, otherwise a `ja.errors.*` reason. Validation
 * reads only what the command post knows plus its own outstanding expeditions.
 */
import { catalog } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { computeExpeditionSpec, flight, solDistance } from "../physics/physics.ts";
import type {
  CardDefinition,
  CardInstance,
  Expedition,
  GameState,
  ResearchProgress,
  ResearchTrack,
} from "../types.ts";

export const HAND_SIZE = 5;
/** Planting may never shrink the circulating deck below this many cards. */
export const MIN_DECK_FLOOR = 6;
export const BASE_SHIP_SLOTS = 3;
export const BASE_CONCURRENT_EXPEDITIONS = 2;
/** Years skipped by `advance` when no event is waiting before the deadline. */
export const IDLE_ADVANCE_YEARS = 25;
/** At most one card may be marked to stay for the next hand. */
export const MAX_HELD = 1;

export const RESEARCH_TRACKS: readonly ResearchTrack[] = ["propulsion", "hull", "comms"];
export const RESEARCH_MAX: Readonly<Record<ResearchTrack, number>> = {
  propulsion: 3,
  hull: 2,
  comms: 2,
};
/** Research points needed to leave each level (0→1, 1→2, 2→3). */
export const RESEARCH_THRESHOLDS: readonly number[] = [2, 4, 6];

/** Cards per ship: 3 / 4 / 5 by hull research. */
export function maxShipCards(research: Pick<ResearchProgress, "hull">): number {
  return BASE_SHIP_SLOTS + Math.max(0, Math.min(2, Math.floor(research.hull)));
}

/** Concurrent expeditions: 2 / 2 / 3 by hull research. */
export function maxConcurrentExpeditions(research: Pick<ResearchProgress, "hull">): number {
  return research.hull >= 2 ? BASE_CONCURRENT_EXPEDITIONS + 1 : BASE_CONCURRENT_EXPEDITIONS;
}

export function researchThreshold(level: number): number {
  return RESEARCH_THRESHOLDS[level] ?? Number.POSITIVE_INFINITY;
}

export function researchLevel(research: ResearchProgress, track: ResearchTrack): number {
  return track === "propulsion"
    ? research.propulsion
    : track === "hull"
      ? research.hull
      : research.comms;
}

/** Observation strength of a card: its scan bonus plus comms research (DESIGN.md §6.2). */
export function scanPower(def: Pick<CardDefinition, "scanBonus">, commsLevel: number): number {
  return def.scanBonus + commsLevel;
}

/** Scan levels gained by one observation: strong instruments jump straight to confirmation. */
export function scanGain(power: number): 1 | 2 {
  return power >= 4 ? 2 : 1;
}

export const defOf = (c: Pick<CardInstance, "key">): CardDefinition => catalog[c.key];

export function handCard(g: GameState, id: number): CardInstance | undefined {
  return g.hand.find((c) => c.id === id);
}

export function activeExpeditions(g: GameState): Expedition[] {
  return g.expeditions.filter((e) => !e.reported);
}

/** Commands that act on the hand wait until every received report and gift is settled. */
function blockingReason(g: GameState): string {
  if (g.done) return ja.errors.gameOver;
  if (g.pendingOutcomes.length) return ja.errors.pendingOutcome;
  if (g.pendingGifts.length) return ja.errors.pendingGift;
  return "";
}

/**
 * Whether a ship leaving now and arriving at `arrival` overtakes every active expedition
 * bound for `target` (後発先着, DESIGN.md §3): each must still be in flight, have left in
 * a strictly earlier year, and arrive strictly later. False when nothing is bound there.
 */
export function overtakesAll(g: GameState, target: number, arrival: number): boolean {
  const bound = activeExpeditions(g).filter((e) => e.to === target);
  return (
    bound.length > 0 &&
    bound.every((e) => !e.arrived && g.year > e.departure && arrival < e.arrival)
  );
}

/**
 * A target already bound by an active expedition accepts a second ship only when it
 * overtakes every ship still in flight there; ships launched in the same year never do.
 */
export function reservationReason(g: GameState, target: number, arrival: number): string {
  if (!activeExpeditions(g).some((e) => e.to === target)) return "";
  return overtakesAll(g, target, arrival) ? "" : ja.errors.alreadyReserved;
}

/** Arrival year of a ship built from `cards` launched now toward `target`. */
export function plannedArrival(
  g: GameState,
  cards: readonly CardInstance[],
  target: number,
): number {
  const spec = computeExpeditionSpec(cards.map(defOf), g.research);
  return g.year + flight(solDistance(g.stars[target]!), spec.beta).years;
}

export function launchReason(g: GameState, cardIds: readonly number[], target: number): string {
  const blocked = blockingReason(g);
  if (blocked) return blocked;
  if (!Number.isInteger(target) || !g.stars[target]) return ja.errors.selectTarget;
  if (target === 0) return ja.errors.selectOtherStar;
  if (!cardIds.length) return ja.errors.noCards;
  if (cardIds.length > maxShipCards(g.research)) return ja.errors.tooManyCards;
  if (new Set(cardIds).size !== cardIds.length) return ja.errors.duplicateCard;
  const cards: CardInstance[] = [];
  for (const id of cardIds) {
    const c = handCard(g, id);
    if (!c) return ja.errors.notInHand;
    cards.push(c);
  }
  if (activeExpeditions(g).length >= maxConcurrentExpeditions(g.research))
    return ja.errors.slotsFull;
  return reservationReason(g, target, plannedArrival(g, cards, target));
}

export function observeReason(g: GameState, cardId: number, target: number): string {
  const blocked = blockingReason(g);
  if (blocked) return blocked;
  const c = handCard(g, cardId);
  if (!c) return ja.errors.notInHand;
  if (defOf(c).scanBonus <= 0) return ja.errors.invalidChoice;
  if (!Number.isInteger(target) || !g.stars[target]) return ja.errors.selectTarget;
  if (target === 0) return ja.errors.selectOtherStar;
  if (g.stars[target]!.scanLevel >= 2) return ja.errors.fullyObserved;
  return "";
}

export function researchReason(g: GameState, cardId: number, track: string): string {
  const blocked = blockingReason(g);
  if (blocked) return blocked;
  const c = handCard(g, cardId);
  if (!c) return ja.errors.notInHand;
  if (!RESEARCH_TRACKS.includes(track as ResearchTrack)) return ja.errors.invalidTrack;
  if (defOf(c).researchBonus <= 0) return ja.errors.invalidChoice;
  const t = track as ResearchTrack;
  if (researchLevel(g.research, t) >= RESEARCH_MAX[t]) return ja.errors.maxResearch;
  return "";
}

export function holdReason(g: GameState, cardId: number): string {
  const blocked = blockingReason(g);
  if (blocked) return blocked;
  return handCard(g, cardId) ? "" : ja.errors.notInHand;
}

export function resolveOutcomeReason(
  g: GameState,
  outcomeId: number,
  rewardIndex: number,
  plantCardId?: number,
): string {
  if (g.done) return ja.errors.gameOver;
  const o = g.pendingOutcomes.find((x) => x.id === outcomeId);
  if (!o) return ja.errors.invalidOutcome;
  if (!Number.isInteger(rewardIndex) || rewardIndex < 0 || rewardIndex >= o.rewardOptions.length)
    return ja.errors.invalidChoice;
  if (plantCardId === undefined) return "";
  if (!o.canPlant) return ja.errors.cannotPlant;
  if (!o.plantableCards.some((c) => c.id === plantCardId)) return ja.errors.invalidPlant;
  if (!g.transit.some((c) => c.id === plantCardId)) return ja.errors.invalidPlant;
  // The reward joins the deck in the same step, but the floor protects what remains today.
  const remaining = g.hand.length + g.deck.length + g.discard.length + g.transit.length - 1;
  if (remaining < MIN_DECK_FLOOR) return ja.errors.deckFloor;
  return "";
}

export function ackGiftReason(g: GameState, giftId: number): string {
  if (g.done) return ja.errors.gameOver;
  return g.pendingGifts.some((x) => x.id === giftId) ? "" : ja.errors.invalidGift;
}

export function advanceReason(g: GameState): string {
  return blockingReason(g);
}
