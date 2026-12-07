/**
 * Headless strategy bots for balance simulation (DESIGN.md §11). Bots only issue public
 * commands and read what the command post knows (scan hypotheses, received reports and
 * signals, their own expeditions) — never the hidden star truth or colonies whose news
 * is still in transit.
 */
import { catalog } from "../src/content/catalog.ts";
import {
  activeExpeditions,
  commDelay,
  computeExpeditionSpec,
  defOf,
  distance,
  evaluateMatch,
  flight,
  isKnownSettled,
  knownSettledOffEarth,
  launchReason,
  maxConcurrentExpeditions,
  maxShipCards,
  MIN_DECK_FLOOR,
  nextFloat,
  newGame,
  PHENOMENON_REWARDS,
  RESEARCH_MAX,
  RESEARCH_TRACKS,
  reduceTransition,
  seedRng,
  solDistance,
  topHypothesis,
  type CardDefinition,
  type CardInstance,
  type CardKey,
  type CardTag,
  type Cmd,
  type DomainEvent,
  type GameState,
  type PendingOutcome,
  type ResearchTrack,
  type RngState,
  type Star,
  type VictoryRoute,
} from "../src/domain/game.ts";

/** Bots that pursue one victory route each. */
export type RouteStrategy = "diaspora" | "replicator" | "megastructure" | "transcendence";
/**
 * Bots that differ only in the opening tradeoff of DESIGN.md §11: confirm targets by
 * observation before launching, or launch at once on estimates and accept partials.
 */
export type OpeningStrategy = "observe_first" | "early_launch";
export type Strategy = RouteStrategy | OpeningStrategy | "random";
export const ROUTE_STRATEGIES: readonly RouteStrategy[] = [
  "diaspora",
  "replicator",
  "megastructure",
  "transcendence",
];
export const OPENING_STRATEGIES: readonly OpeningStrategy[] = ["observe_first", "early_launch"];
export const STRATEGIES: readonly Strategy[] = [
  ...ROUTE_STRATEGIES,
  ...OPENING_STRATEGIES,
  "random",
];
/** Route each intentional strategy is designed to win. */
export const INTENDED: Readonly<Record<RouteStrategy, VictoryRoute>> = {
  diaspora: "diaspora",
  replicator: "replicator",
  megastructure: "megastructure",
  transcendence: "transcendence",
};

export interface SimResult {
  readonly seed: number;
  readonly strategy: Strategy;
  readonly g: GameState;
  readonly events: readonly DomainEvent[];
  readonly firstLaunch: number | null;
  readonly firstReport: number | null;
  readonly firstPlant: number | null;
  readonly firstEvolved: number | null;
  readonly launches: number;
  readonly successes: number;
  readonly partials: number;
  readonly plants: number;
  readonly observations: number;
  /** Observations made before the first launch (the opening tradeoff). */
  readonly openingObservations: number;
}

// ---------------------------------------------------------------------------
// Bot plumbing
// ---------------------------------------------------------------------------

class Bot {
  g: GameState;
  readonly events: DomainEvent[] = [];
  rng: RngState;
  constructor(seed: number, strategy: Strategy) {
    this.g = newGame(seed);
    let h = seed >>> 0;
    for (const ch of strategy) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    this.rng = seedRng(h);
  }
  /** Applies a command; returns false (state unchanged) when the reducer refuses it. */
  try(cmd: Cmd): boolean {
    const t = reduceTransition(this.g, cmd);
    if (!t.ok) return false;
    this.g = t.state;
    this.events.push(...t.events);
    return true;
  }
  must(cmd: Cmd): void {
    const t = reduceTransition(this.g, cmd);
    if (!t.ok) throw Error(cmd.kind + ": " + t.reason);
    this.g = t.state;
    this.events.push(...t.events);
  }
  rand(): number {
    const r = nextFloat(this.rng);
    this.rng = r.next;
    return r.value;
  }
  pick<T>(xs: readonly T[]): T | undefined {
    return xs.length ? xs[Math.floor(this.rand() * xs.length)] : undefined;
  }
  /** Unbiased seeded Fisher–Yates shuffle (a copy; the input is left untouched). */
  shuffle<T>(xs: readonly T[]): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  }
}

function subsets<T>(items: readonly T[], max: number): T[][] {
  const out: T[][] = [];
  const n = items.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const s: T[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) s.push(items[i]!);
    if (s.length <= max) out.push(s);
  }
  return out;
}

/** Rough worth of a card in future ships (capabilities, flexibility, speed, shielding). */
function cardValue(def: CardDefinition): number {
  return (
    def.stats.industry +
    def.stats.science +
    def.stats.habitat +
    def.flex * 1.5 +
    def.speedBonus * 12 +
    def.hazardShield * 0.6
  );
}

const reserved = (g: GameState, id: number) => activeExpeditions(g).some((e) => e.to === id);
const freeSlots = (g: GameState) =>
  maxConcurrentExpeditions(g.research) - activeExpeditions(g).length;
const circulating = (g: GameState) =>
  g.hand.length + g.deck.length + g.discard.length + g.transit.length;

interface LaunchPlan {
  readonly target: number;
  readonly ids: number[];
  readonly chance: number;
  readonly reportYear: number;
  readonly score: number;
}

/**
 * Best ship for one target from the current hand using the player-visible estimate.
 * `must` lists tags the ship has to carry (to plant at a settled host).
 */
function bestShip(
  g: GameState,
  star: Star,
  opts: {
    must?: readonly CardTag[];
    avoid?: readonly CardKey[];
    avoidTags?: readonly CardTag[];
    mustKey?: CardKey;
  } = {},
): LaunchPlan | null {
  const max = maxShipCards(g.research);
  const d = solDistance(star);
  let best: LaunchPlan | null = null;
  const hand = g.hand.filter(
    (c) => !opts.avoid?.includes(c.key) && !tagsOf(c.key).some((t) => opts.avoidTags?.includes(t)),
  );
  for (const set of subsets(hand, max)) {
    const defs = set.map(defOf);
    if (opts.must?.length && !opts.must.some((t) => defs.some((x) => x.tags.includes(t)))) continue;
    if (opts.mustKey && !set.some((c) => c.key === opts.mustKey)) continue;
    const spec = computeExpeditionSpec(defs, g.research);
    const m = evaluateMatch(spec, star);
    const reportYear = g.year + flight(d, spec.beta).years + commDelay(d, g.research.comms);
    if (reportYear > g.deadlineYear) continue;
    const cost = defs.reduce((a, x) => a + cardValue(x), 0);
    const score = m.chance * 100 - (reportYear - g.year) * 0.12 - cost * 0.3;
    if (!best || score > best.score)
      best = { target: star.id, ids: set.map((c) => c.id), chance: m.chance, reportYear, score };
  }
  return best;
}

function launchIfLegal(bot: Bot, plan: LaunchPlan | null): boolean {
  if (!plan) return false;
  if (launchReason(bot.g, plan.ids, plan.target)) return false;
  return bot.try({ kind: "launch", cardIds: plan.ids, target: plan.target });
}

/** Spend a scan card on the best unconfirmed candidate; true when an observation was made. */
function observeOne(bot: Bot, candidates: readonly Star[], keep: readonly number[] = []): boolean {
  const g = bot.g;
  const scanner = g.hand
    .filter((c) => defOf(c).scanBonus > 0 && !keep.includes(c.id))
    .sort((a, b) => defOf(b).scanBonus - defOf(a).scanBonus)[0];
  const target = candidates.find((s) => s.scanLevel < 2 && !isKnownSettled(s));
  if (!scanner || !target) return false;
  return bot.try({ kind: "observe", cardId: scanner.id, target: target.id });
}

function researchWith(
  bot: Bot,
  order: readonly ResearchTrack[],
  keep: readonly number[] = [],
): void {
  for (const c of bot.g.hand) {
    if (keep.includes(c.id) || defOf(c).researchBonus <= 0) continue;
    const track = order.find((t) => {
      const lvl =
        t === "propulsion"
          ? bot.g.research.propulsion
          : t === "hull"
            ? bot.g.research.hull
            : bot.g.research.comms;
      return lvl < RESEARCH_MAX[t];
    });
    if (track) bot.try({ kind: "research", cardId: c.id, track });
  }
}

function holdBest(
  bot: Bot,
  prefer: (c: CardInstance) => number = (c) => cardValue(defOf(c)),
): void {
  const best = [...bot.g.hand].sort((a, b) => prefer(b) - prefer(a))[0];
  if (best && !bot.g.heldIds.includes(best.id)) bot.try({ kind: "hold", cardId: best.id });
}

/** Candidates near Sol not known to be settled and not reserved by an own expedition. */
function openTargets(g: GameState, limit = 12): Star[] {
  return g.stars
    .filter((s) => s.id !== 0 && !isKnownSettled(s) && !reserved(g, s.id))
    .sort((a, b) => solDistance(a) - solDistance(b) || a.id - b.id)
    .slice(0, limit);
}

function choosePlant(
  g: GameState,
  o: PendingOutcome,
  score: (key: CardKey) => number,
): number | undefined {
  if (!o.canPlant || circulating(g) - 1 < MIN_DECK_FLOOR) return undefined;
  const ranked = [...o.plantableCards]
    .map((c) => ({ c, s: score(c.key) }))
    .filter((x) => x.s > -Infinity)
    .sort((a, b) => b.s - a.s);
  return ranked[0]?.c.id;
}

function chooseReward(o: PendingOutcome, score: (key: CardKey) => number): number {
  let best = 0;
  for (let i = 1; i < o.rewardOptions.length; i++)
    if (score(o.rewardOptions[i]!) > score(o.rewardOptions[best]!)) best = i;
  return best;
}

const tagsOf = (key: CardKey) => catalog[key].tags;

// ---------------------------------------------------------------------------
// Strategies
// ---------------------------------------------------------------------------

interface Planner {
  resolve(bot: Bot, o: PendingOutcome): void;
  cycle(bot: Bot): void;
}

/** Common settle-and-spread loop used by diaspora and as the opening of other plans. */
function settleLaunches(
  bot: Bot,
  limitSlots: number,
  minChance: number,
  filter: (s: Star) => boolean = () => true,
  opts: Parameters<typeof bestShip>[2] = {},
): void {
  for (let i = 0; i < limitSlots && freeSlots(bot.g) > 0; i++) {
    const targets = openTargets(bot.g).filter(filter);
    const plans = targets
      .map((s) => bestShip(bot.g, s, opts))
      .filter((p): p is LaunchPlan => p !== null)
      .sort((a, b) => b.score - a.score);
    const plan = plans[0];
    if (!plan) return;
    if (plan.chance < minChance) {
      const star = bot.g.stars[plan.target]!;
      if (star.scanLevel < 2 && observeOne(bot, [star], plan.ids)) {
        i--;
        continue;
      }
      if (plan.chance < minChance * 0.75) return;
    }
    if (!launchIfLegal(bot, plan)) return;
  }
}

const diaspora: Planner = {
  resolve(bot, o) {
    const g = bot.g;
    const archetypes = new Set(knownSettledOffEarth(g).map((s) => s.archetype));
    const plant = choosePlant(g, o, (key) => {
      const def = catalog[key];
      return (archetypes.has(def.seedTrait) ? 0 : 10) - cardValue(def);
    });
    const reward = chooseReward(o, (k) => cardValue(catalog[k]));
    bot.must(
      plant === undefined
        ? { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward }
        : { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward, plantCardId: plant },
    );
  },
  cycle(bot) {
    settleLaunches(bot, 3, 0.7);
    observeOne(bot, openTargets(bot.g, 6));
    researchWith(bot, ["hull", "propulsion", "comms"]);
    holdBest(bot);
  },
};

/** The bot's chosen host for a single-star combo (first civilization it founded). */
function host(g: GameState): Star | undefined {
  const civ = g.civilizations[0];
  return civ ? g.stars[civ.home] : undefined;
}

/** Revisit the host with a card that adds one of `needed` tags. */
function revisitHost(bot: Bot, needed: readonly CardTag[]): boolean {
  const h = host(bot.g);
  if (!h || !needed.length || reserved(bot.g, h.id) || freeSlots(bot.g) <= 0) return false;
  const plan = bestShip(bot.g, h, { must: needed });
  return launchIfLegal(bot, plan);
}

function missingTags(star: Star | undefined, groups: readonly (readonly CardTag[])[]): CardTag[] {
  const have = star?.tags ?? [];
  return groups.filter((grp) => !grp.some((t) => have.includes(t))).flat();
}

function plantForTags(
  bot: Bot,
  o: PendingOutcome,
  needed: readonly CardTag[],
  fallback: boolean,
  protect: readonly CardTag[] = [],
): void {
  const g = bot.g;
  const plant = choosePlant(g, o, (key) => {
    const tags = tagsOf(key);
    const hits = tags.filter((t) => needed.includes(t)).length;
    if (!hits && !fallback) return -Infinity;
    // Never give away the last card a combo elsewhere still depends on.
    if (!hits && tags.some((t) => protect.includes(t))) return -Infinity;
    return hits * 10 - cardValue(catalog[key]) * 0.5;
  });
  const wanted = [...needed, ...protect];
  const reward = chooseReward(
    o,
    (k) => tagsOf(k).filter((t) => wanted.includes(t)).length * 5 + cardValue(catalog[k]),
  );
  bot.must(
    plant === undefined
      ? { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward }
      : { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward, plantCardId: plant },
  );
}

/** Phenomena whose reward pools carry each tag a combo may still be missing. */
function phenomenaFor(tags: readonly CardTag[]): string[] {
  const out = new Set<string>();
  for (const [ph, keys] of Object.entries(PHENOMENON_REWARDS))
    if (keys.some((k) => tagsOf(k).some((t) => tags.includes(t)))) out.add(ph);
  return [...out];
}

/** Explore systems likely to reward the missing tags, while Earth owns none of them. */
function exploreFor(bot: Bot, need: readonly CardTag[]): void {
  const lacking = need.filter((t) => !owns(bot.g, [t]));
  if (!lacking.length) return;
  const phs = phenomenaFor(lacking);
  settleLaunches(bot, 1, 0.6, (s) => {
    const ph = topHypothesis(s)?.phenomenon;
    return ph !== undefined && phs.includes(ph);
  });
}

/** Whether Earth still owns (outside planted) a card with each of the `tags`. */
function owns(g: GameState, tags: readonly CardTag[]): boolean {
  const pool = [...g.hand, ...g.deck, ...g.discard, ...g.transit];
  return tags.every((t) => pool.some((c) => tagsOf(c.key).includes(t)));
}

const REPLICATOR_GROUPS: readonly (readonly CardTag[])[] = [["ai"], ["automation"], ["propulsion"]];

const REPLICATOR_TAGS: readonly CardTag[] = ["ai", "automation", "propulsion"];

const replicator: Planner = {
  resolve(bot, o) {
    const g = bot.g;
    const h = host(g);
    if (!h) return plantForTags(bot, o, REPLICATOR_TAGS, true);
    const need = missingTags(h, REPLICATOR_GROUPS);
    if (o.starId === h.id) return plantForTags(bot, o, need, false);
    // A second lineage widens the network, but never a third (that would be a diaspora).
    plantForTags(bot, o, [], g.civilizations.length < 2, need);
  },
  cycle(bot) {
    const h = host(bot.g);
    if (!h) settleLaunches(bot, 2, 0.65);
    else {
      const need = missingTags(h, REPLICATOR_GROUPS);
      revisitHost(bot, need);
      exploreFor(bot, need);
      if (bot.g.civilizations.length < 2)
        settleLaunches(bot, 1, 0.7, () => true, { avoidTags: need });
    }
    observeOne(bot, openTargets(bot.g, 5));
    researchWith(bot, ["propulsion", "hull", "comms"]);
    const want = missingTags(host(bot.g), REPLICATOR_GROUPS);
    holdBest(
      bot,
      (c) => tagsOf(c.key).filter((t) => want.includes(t)).length * 10 + cardValue(defOf(c)),
    );
  },
};

/** O'Neill cylinder → ringworld, plus a Dyson swarm, all on one host (DESIGN.md §6.1). */
const MEGA_GROUPS: readonly (readonly CardTag[])[] = [
  ["gravity"],
  ["habitat_tech"],
  ["automation"],
  ["materials"],
  ["mining"],
  ["solar"],
];
const megastructure: Planner = {
  resolve(bot, o) {
    const h = host(bot.g);
    if (!h) return plantForTags(bot, o, MEGA_GROUPS.flat(), true);
    if (o.starId === h.id) return plantForTags(bot, o, missingTags(h, MEGA_GROUPS), false);
    plantForTags(bot, o, [], false, missingTags(h, MEGA_GROUPS));
  },
  cycle(bot) {
    const h = host(bot.g);
    if (!h) settleLaunches(bot, 2, 0.65);
    else {
      const need = missingTags(h, MEGA_GROUPS);
      revisitHost(bot, need);
      exploreFor(bot, need);
    }
    observeOne(bot, openTargets(bot.g, 5));
    researchWith(bot, ["propulsion", "hull", "comms"]);
    const want = missingTags(host(bot.g), MEGA_GROUPS);
    holdBest(
      bot,
      (c) => tagsOf(c.key).filter((t) => want.includes(t)).length * 10 + cardValue(defOf(c)),
    );
  },
};

const COMM_TAGS: readonly CardTag[] = ["comm", "quantum"];

/** Optics on two civilizations, a comm/quantum link, and enough plantings to evolve. */
const transcendence: Planner = {
  resolve(bot, o) {
    const g = bot.g;
    const settled = knownSettledOffEarth(g);
    const opticsStars = settled.filter((s) => s.tags.includes("optics")).length;
    const linked = settled.some((s) => COMM_TAGS.some((t) => s.tags.includes(t)));
    const star = g.stars[o.starId]!;
    const known = isKnownSettled(star);
    if (!known && settled.length >= 3) return plantForTags(bot, o, [], false);
    const want: CardTag[] = [];
    if (opticsStars < 2 && !star.tags.includes("optics")) want.push("optics");
    if (!linked) want.push(...COMM_TAGS);
    plantForTags(bot, o, want, g.planted.length < 4 || !known);
  },
  cycle(bot) {
    const g = bot.g;
    const settled = knownSettledOffEarth(g);
    const opticsStars = settled.filter((s) => s.tags.includes("optics"));
    const linked = settled.some((s) => COMM_TAGS.some((t) => s.tags.includes(t)));
    if (settled.length < 2) settleLaunches(bot, 2, 0.65, () => true, { must: ["optics"] });
    for (const s of settled) {
      if (freeSlots(bot.g) <= 0) break;
      if (reserved(bot.g, s.id)) continue;
      const need: CardTag[] = [];
      if (opticsStars.length < 2 && !s.tags.includes("optics")) need.push("optics");
      if (!linked) need.push(...COMM_TAGS);
      if (bot.g.planted.length < 4) need.push("mind", "ai", "habitat_tech", "automation");
      if (need.length) launchIfLegal(bot, bestShip(bot.g, s, { must: need }));
    }
    if (settled.length < 3 && freeSlots(bot.g) > 0) settleLaunches(bot, 1, 0.7);
    observeOne(bot, openTargets(bot.g, 5));
    researchWith(bot, ["comms", "propulsion", "hull"]);
    holdBest(bot, (c) => {
      const t = tagsOf(c.key);
      return (
        (t.includes("optics") ? 6 : 0) +
        (COMM_TAGS.some((x) => t.includes(x)) && !linked ? 12 : 0) +
        cardValue(defOf(c))
      );
    });
  },
};

/** Uniformly random legal play: random targets, random ships, random plants. */
const random: Planner = {
  resolve(bot, o) {
    const reward = Math.floor(bot.rand() * o.rewardOptions.length);
    const plant = o.canPlant && bot.rand() < 0.5 ? bot.pick(o.plantableCards)?.id : undefined;
    if (
      plant !== undefined &&
      bot.try({ kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward, plantCardId: plant })
    )
      return;
    bot.must({ kind: "resolveOutcome", outcomeId: o.id, rewardIndex: reward });
  },
  cycle(bot) {
    for (const c of bot.g.hand) {
      if (!bot.g.hand.some((x) => x.id === c.id)) continue;
      const roll = bot.rand();
      if (roll < 0.15) {
        const target = 1 + Math.floor(bot.rand() * (bot.g.stars.length - 1));
        bot.try({ kind: "observe", cardId: c.id, target });
      } else if (roll < 0.3) {
        bot.try({ kind: "research", cardId: c.id, track: bot.pick(RESEARCH_TRACKS)! });
      } else if (roll < 0.4) bot.try({ kind: "hold", cardId: c.id });
    }
    for (let i = 0; i < 2; i++) {
      const hand = bot.g.hand;
      if (!hand.length) break;
      const n = 1 + Math.floor(bot.rand() * Math.min(hand.length, maxShipCards(bot.g.research)));
      const ids = bot
        .shuffle(hand)
        .slice(0, n)
        .map((c) => c.id);
      const target = 1 + Math.floor(bot.rand() * (bot.g.stars.length - 1));
      bot.try({ kind: "launch", cardIds: ids, target });
    }
  },
};

/**
 * Observation first: spend scan cards until nearby targets are confirmed, and launch only
 * ships that are certain against a confirmed requirement. Later first launch, few partials.
 */
const observeFirst: Planner = {
  resolve: diaspora.resolve,
  cycle(bot) {
    for (let i = 0; i < 2; i++) if (!observeOne(bot, openTargets(bot.g, 4))) break;
    for (let i = 0; i < 3 && freeSlots(bot.g) > 0; i++) {
      const plans = openTargets(bot.g)
        .filter((s) => s.scanLevel >= 2)
        .map((s) => bestShip(bot.g, s))
        .filter((p): p is LaunchPlan => p !== null && p.chance >= 0.9)
        .sort((a, b) => b.score - a.score);
      if (!launchIfLegal(bot, plans[0] ?? null)) break;
    }
    researchWith(bot, ["hull", "propulsion", "comms"]);
    holdBest(bot);
  },
};

/**
 * Early launch: never observe; fill every free slot at once on the hypothesis estimate,
 * accepting risky ships and partial outcomes in exchange for an early first report.
 */
const earlyLaunch: Planner = {
  resolve: diaspora.resolve,
  cycle(bot) {
    for (let i = 0; i < 3 && freeSlots(bot.g) > 0; i++) {
      const plans = openTargets(bot.g)
        .map((s) => bestShip(bot.g, s))
        .filter((p): p is LaunchPlan => p !== null && p.chance >= 0.35)
        .sort((a, b) => b.score - a.score);
      if (!launchIfLegal(bot, plans[0] ?? null)) break;
    }
    researchWith(bot, ["hull", "propulsion", "comms"]);
    holdBest(bot);
  },
};

const PLANNERS: Readonly<Record<Strategy, Planner>> = {
  diaspora,
  replicator,
  megastructure,
  transcendence,
  observe_first: observeFirst,
  early_launch: earlyLaunch,
  random,
};

function openingObservations(ev: readonly DomainEvent[]): number {
  const first = ev.findIndex((e) => e.kind === "expedition_launched");
  return ev.slice(0, first < 0 ? ev.length : first).filter((e) => e.kind === "star_observed")
    .length;
}

/** Plays one full voyage; `maxSteps` bounds runaway loops in tests. */
export function simulate(seed: number, strategy: Strategy, maxSteps = 4000): SimResult {
  const bot = new Bot(seed, strategy);
  const planner = PLANNERS[strategy];
  let steps = 0;
  while (!bot.g.done && steps++ < maxSteps) {
    const o = bot.g.pendingOutcomes[0];
    if (o) {
      planner.resolve(bot, o);
      continue;
    }
    const gift = bot.g.pendingGifts[0];
    if (gift) {
      bot.must({
        kind: "ackGift",
        giftId: gift.id,
        accept: strategy === "random" ? bot.rand() < 0.5 : true,
      });
      continue;
    }
    planner.cycle(bot);
    bot.must({ kind: "advance" });
  }
  const ev = bot.events;
  const first = (k: DomainEvent["kind"]) => {
    const e = ev.find((x) => x.kind === k);
    return e && "year" in e ? Math.floor(e.year) : null;
  };
  return {
    seed,
    strategy,
    g: bot.g,
    events: ev,
    firstLaunch: first("expedition_launched"),
    firstReport: first("report_received"),
    firstPlant: first("civilization_seeded"),
    firstEvolved: first("evolution_received"),
    launches: ev.filter((e) => e.kind === "expedition_launched").length,
    successes: ev.filter((e) => e.kind === "report_received" && e.outcome === "success").length,
    partials: ev.filter((e) => e.kind === "report_received" && e.outcome === "partial").length,
    plants: bot.g.planted.length,
    observations: ev.filter((e) => e.kind === "star_observed").length,
    openingObservations: openingObservations(ev),
  };
}

export function summarize(r: SimResult) {
  const g = r.g;
  return {
    won: g.won,
    route: g.victoryRoute,
    year: Math.floor(g.year),
    cycles: g.cycle,
    launches: r.launches,
    successes: r.successes,
    partials: r.partials,
    plants: r.plants,
    observations: r.observations,
    civs: g.civilizations.length,
    selfSustaining: g.stars.filter((s) => s.id !== 0 && s.selfSustaining).length,
    megas: g.megastructures.map((m) => m.id + (m.completed ? "✓" : ":" + m.progress)).join(","),
    evolved: g.evolvedReceived,
    autonomous: g.stars.filter((s) => s.autoSeeded).length,
    overtakes: g.overtakes,
    research: [g.research.propulsion, g.research.hull, g.research.comms].join("/"),
    farthest: Math.round(
      Math.max(
        0,
        ...g.expeditions.filter((e) => e.arrived).map((e) => distance(g.stars[0]!, g.stars[e.to]!)),
      ),
    ),
  };
}
