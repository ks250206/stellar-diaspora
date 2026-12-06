/**
 * Data-driven card rules (DESIGN.md §4): every check reads the typed `CardEffect`
 * of the catalogue entry instead of special-casing card names. Validation reads only
 * what the command post knows (`known`) plus its own outstanding orders.
 */
import { catalog } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { independent, MAX_SLOTS } from "../civilization/civilization.ts";
import { distance, flight, selectInterstellarPropulsion } from "../physics/physics.ts";
import { pendingMissions, shuffle, SURVEY_KEYS } from "../simulation/kernel.ts";
import type {
  CardEffect,
  CardInstance,
  CardKey,
  GameState,
  HullId,
  ScheduledEvent,
  Site,
  Star,
} from "../types.ts";

/** Always purchasable outside the market. */
export const BASIC_KEYS: readonly CardKey[] = ["industry", "science"];
/** Starter cards never drawn into the market. */
export const STARTER_KEYS: readonly CardKey[] = ["industry", "science", "shuttle"];
/** Progression path guaranteed in the market so that bad draws never soft-lock a run. */
export const PROGRESSION: readonly CardKey[] = ["fusion", "factory", "yard", "probe", "charter"];
export const MARKET_SIZE = 5;
export const BUY_LIMIT = 2;
export const ALL_KEYS = Object.keys(catalog) as CardKey[];

export const effectOf = (key: CardKey): CardEffect => catalog[key].effect;

export function hullOf(key: CardKey): HullId | null {
  const e = effectOf(key);
  return e.kind === "launch" ? e.hullId : null;
}

/** Whether a site satisfies the card's prerequisite (technology, factory or shipyard). */
export function unlocked(p: Site, key: CardKey): boolean {
  const n = catalog[key].needs;
  if (!n) return true;
  if (n === "yard") return p.yard;
  if (n === "factory") return p.factory;
  return p.tech.includes(n);
}

const ZONES = ["hand", "deck", "discard", "played", "permanent", "transit"] as const;

export function ownedCount(g: GameState, key: CardKey): number {
  let n = 0;
  for (const z of ZONES) for (const c of g[z]) if (c.key === key) n++;
  return n;
}

/** Owns an active instance (any zone except retired). */
export const hasCard = (g: GameState, key: CardKey): boolean => ownedCount(g, key) > 0;

function researchKnown(g: GameState, key: CardKey): boolean {
  const e = effectOf(key);
  return (
    e.kind === "unlock" && (hasCard(g, key) || g.stars[g.command]!.site.tech.includes(e.techId))
  );
}

export function buyReason(g: GameState, key: CardKey): string {
  if (g.done) return ja.errors.gameOver;
  if (!Object.hasOwn(catalog, key)) return ja.errors.unknownCommand;
  if (g.buys >= BUY_LIMIT) return ja.errors.buyLimit;
  if (!BASIC_KEYS.includes(key) && !g.market.includes(key)) return ja.errors.notInMarket;
  const p = g.stars[g.command]!.site;
  if (!unlocked(p, key)) return ja.errors.needsTech;
  if (researchKnown(g, key)) return ja.errors.alreadyOwned;
  const [ci, cs] = catalog[key].cost;
  if (ci > p.i || cs > p.s) return ja.errors.insufficientResources;
  return "";
}

/** Outstanding orders sent to a system, executed or still waiting for local materials. */
export function pendingOrders(g: GameState, to: number): ScheduledEvent[] {
  return [...g.queue, ...g.waiting].filter((e) => e.kind === "order" && e.to === to);
}

/**
 * Overtaking (後発先着): a faster ship may target a reserved system only when every
 * mission bound there is a slower survey ship that would arrive strictly later.
 */
export function overtakeAllowed(g: GameState, from: Star, to: Star, beta: number): boolean {
  const pending = pendingMissions(g, to.id);
  if (!pending.length) return false;
  const arrival = g.year + flight(distance(from, to), beta).years;
  return pending.every(
    (e) =>
      e.kind === "arrival" && SURVEY_KEYS.includes(e.key) && (e.beta ?? 1) < beta && e.at > arrival,
  );
}

function launchReason(g: GameState, home: Star, b: Star, effect: CardEffect & { kind: "launch" }) {
  const p = b.known;
  if (b.id === home.id) return effect.solarSurveyBonus ? "" : ja.errors.selectOtherStar;
  const spec = selectInterstellarPropulsion(home.site.tech, effect.hullId);
  if (!spec) return ja.errors.needsFusion;
  switch (effect.hullId) {
    case "colony": {
      // New settlement, or a resupply run (physical transport) to a same-lineage settlement.
      const resupply = p.hab && p.civ === home.site.civ;
      if (!p.survey || !b.habitable || (p.hab && !resupply))
        return ja.errors.needsHabitableSurveyed;
      return g.reserved.includes(b.id) ? ja.errors.alreadyReserved : "";
    }
    case "replicator":
      if (!home.site.yard || p.hab) return ja.errors.needsYardUnsettled;
      break;
    case "shuttle":
    case "scout":
      if (p.survey) return ja.errors.needsUnsurveyed;
      break;
  }
  if (g.reserved.includes(b.id) && !overtakeAllowed(g, home, b, spec.beta))
    return ja.errors.alreadyReserved;
  return "";
}

function installReason(
  g: GameState,
  home: Star,
  b: Star,
  key: CardKey,
  effect: CardEffect & { kind: "install" },
) {
  const p = b.known;
  const local = b.id === home.id;
  if (p.civ !== 0) return ja.errors.independentLocked;
  const orders = pendingOrders(g, b.id);
  if (effect.facilityId === "habitat") {
    if (local || p.hab) return ja.errors.alreadyHasHab;
    if (!p.survey) return ja.errors.needsSurveyed;
    if (g.reserved.includes(b.id) || orders.some((e) => e.key === "habitat"))
      return ja.errors.alreadyReserved;
    if (!selectInterstellarPropulsion(home.site.tech, "colony")) return ja.errors.needsFusion;
    return "";
  }
  if (effect.solarOnly && b.id !== 0) return ja.errors.solarOnly;
  if (!p.hab) return ja.errors.needsHabitat;
  const builds = orders.filter((e) => e.key !== "charter" && e.key !== "directive");
  if (p.slots + builds.length >= MAX_SLOTS) return ja.errors.slotsFull;
  if (effect.facilityId === "yard" && !p.factory) return ja.errors.needsFactory;
  if (effect.facilityId === "yard" && (p.yard || builds.some((e) => e.key === key)))
    return ja.errors.alreadyOwned;
  if (
    effect.facilityId === "archive" &&
    (p.research < 1 || p.archive || builds.some((e) => e.key === "archive"))
  )
    return ja.errors.needsResearchNoArchive;
  return "";
}

/** Validation for playing a hand card on a target system; "" when allowed. */
export function playReason(g: GameState, card: Pick<CardInstance, "key">, target: number): string {
  if (g.done) return ja.errors.gameOver;
  const home = g.stars[g.command]!;
  const b = Number.isInteger(target) ? g.stars[target] : undefined;
  if (!b) return ja.errors.selectTarget;
  const key = card.key;
  const effect = effectOf(key);
  const local = b.id === home.id;
  const p = b.known;
  switch (effect.kind) {
    case "gain":
      return "";
    case "unlock":
      return home.site.tech.includes(effect.techId) ? ja.errors.alreadyOwned : "";
    case "launch":
      return launchReason(g, home, b, effect);
    case "install":
      return installReason(g, home, b, key, effect);
    case "setPolicy": {
      const orders = [...g.queue, ...g.waiting].filter((e) => e.kind === "order" && e.key === key);
      if (effect.policyKind === "charter") {
        if (b.id === 0 || local || !independent(p) || p.civ !== 0 || g.lineages.length >= 3)
          return ja.errors.needsIndependentOffEarth;
        if (orders.some((e) => e.to === b.id)) return ja.errors.charterPending;
        if (g.lineages.length + orders.length >= 3) return ja.errors.charterPending;
        return "";
      }
      if (!p.hab) return ja.errors.needsHabitat;
      if (p.civ !== 0) return ja.errors.independentLocked;
      if (p.policyCapacity >= 2) return ja.errors.directiveAlreadyMax;
      if (orders.some((e) => e.to === b.id)) return ja.errors.directivePending;
      return "";
    }
    case "startProject": {
      if (p.civ !== 0) return ja.errors.independentLocked;
      if (!p.hab) return ja.errors.needsHabitat;
      const builds = pendingOrders(g, b.id).filter(
        (e) => e.key !== "charter" && e.key !== "directive",
      );
      if (!p.yard || p.project || p.swarm >= 1 || builds.some((e) => e.key === key))
        return ja.errors.needsYardNoProject;
      if (p.slots + builds.length >= MAX_SLOTS) return ja.errors.slotsFull;
      return "";
    }
  }
}

function progressionNeeded(g: GameState, key: CardKey): boolean {
  const home = g.stars[g.command]!.site;
  switch (key) {
    case "fusion":
      return !home.tech.includes("fusion") && !hasCard(g, key);
    case "factory":
      return !home.factory && !hasCard(g, key);
    case "yard":
      return !home.yard && !hasCard(g, key);
    case "probe":
      return !hasCard(g, key);
    case "charter": {
      const unplayed = ownedCount(g, key) - g.permanent.filter((c) => c.key === key).length;
      return g.lineages.length + unplayed < 3;
    }
    default:
      return false;
  }
}

/**
 * Turn-start rotation: the oldest unbought offer (slot 0) leaves the market and the rest
 * shift left, so offers keep cycling even when nothing is bought.
 */
export function rotateMarket(g: GameState): void {
  g.market = [...g.market.slice(1), null];
}

/**
 * Refills empty market slots from cards unlocked at the command post with a seeded
 * shuffle, keeping still-eligible offers and guaranteeing up to two progression cards.
 */
export function fillMarket(g: GameState): void {
  const home = g.stars[g.command]!.site;
  const eligible = ALL_KEYS.filter(
    (k) => !STARTER_KEYS.includes(k) && unlocked(home, k) && !researchKnown(g, k),
  );
  shuffle(g, eligible);
  const market: (CardKey | null)[] = Array.from({ length: MARKET_SIZE }, (_, i) => {
    const k = g.market[i] ?? null;
    return k && eligible.includes(k) ? k : null;
  });
  const needed = PROGRESSION.filter((k) => eligible.includes(k) && progressionNeeded(g, k)).slice(
    0,
    2,
  );
  for (const k of needed) {
    if (market.includes(k)) continue;
    let slot = market.indexOf(null);
    if (slot < 0) {
      for (let i = MARKET_SIZE - 1; i >= 0; i--)
        if (!needed.includes(market[i]!)) {
          slot = i;
          break;
        }
    }
    if (slot >= 0) market[slot] = k;
  }
  for (let i = 0; i < MARKET_SIZE; i++)
    if (!market[i]) market[i] = eligible.find((k) => !market.includes(k)) ?? null;
  g.market = market;
}
