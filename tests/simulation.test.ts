import { describe, expect, it } from "vitest";
import { catalog, MEGASTRUCTURE_RECIPES, STARTER_DECK } from "../src/content/catalog.ts";
import { ja } from "../src/content/ja.ts";
import {
  selectChronicle,
  selectExpeditionPreview,
  selectFeaturedTargets,
  selectMegastructures,
  selectStarView,
  selectSummary,
  selectVisibleMegastructures,
} from "../src/application/selectors.ts";
import {
  asCardInstanceId,
  asCivId,
  asSystemId,
  asYear,
  AUTO_SEED_CAP,
  BETA_MAX,
  BETA_MIN,
  buildHypotheses,
  checkVictory,
  cmdShapeReason,
  commDelay,
  compareEvents,
  computeExpeditionSpec,
  DEADLINE_YEAR,
  distance,
  evaluateMatch,
  flight,
  HAND_SIZE,
  isKnownSettled,
  kardashevIndex,
  knownSettledCount,
  maxConcurrentExpeditions,
  maxShipCards,
  MEGA_STEPS,
  MIN_DECK_FLOOR,
  newGame,
  nextUint32,
  PHENOMENA,
  plannedAdvanceYear,
  PROPULSION_BETA,
  reduce,
  reduceTransition,
  researchThreshold,
  routeProgress,
  seedRng,
  solDistance,
  START_YEAR,
  tierOf,
  type CardInstance,
  type CardKey,
  type Cmd,
  type DomainEvent,
  type GameState,
  type MegastructureId,
  type MegastructureRecord,
  type RngState,
  type ScheduledEventKind,
  type StarTruth,
  type Stats,
} from "../src/domain/game.ts";
import { plantCardOnStar } from "../src/domain/civilization/civilization.ts";
import { schedule } from "../src/domain/simulation/kernel.ts";
import {
  decode,
  decodeWithReport,
  encode,
  encodeForSave,
  MAX_COMMANDS,
  MAX_SAVE_BYTES,
  SAVE_ERRORS,
  stateHash,
} from "../src/persistence/save.ts";
import { INTENDED, OPENING_STRATEGIES, ROUTE_STRATEGIES, simulate, STRATEGIES } from "./bot.ts";

// ---------------------------------------------------------------------------
// Helpers: tests build scenarios by editing a fresh state, then drive it only
// through the public reducer (or a documented domain primitive).
// ---------------------------------------------------------------------------

function give(g: GameState, key: CardKey): CardInstance {
  const c = { id: asCardInstanceId(++g.serial), key };
  g.hand.push(c);
  return c;
}

function step(g: GameState, cmd: Cmd): { g: GameState; events: readonly DomainEvent[] } {
  const t = reduceTransition(g, cmd);
  if (!t.ok) throw Error(cmd.kind + ": " + t.reason);
  return { g: t.state, events: t.events };
}

function setTruth(g: GameState, id: number, patch: Partial<StarTruth>): void {
  const s = g.stars[id]!;
  (s as { truth: StarTruth }).truth = { ...s.truth, ...patch };
}

const ZERO: Stats = { industry: 0, science: 0, habitat: 0 };

/** Advances (auto-accepting gifts) until `done(g)`; outcomes are resolved by `resolve`. */
function until(
  g: GameState,
  done: (g: GameState) => boolean,
  opts: {
    events?: DomainEvent[];
    limit?: number;
    resolve?: (g: GameState) => Cmd;
  } = {},
): GameState {
  const events = opts.events ?? [];
  for (let i = 0; i < (opts.limit ?? 400) && !done(g) && !g.done; i++) {
    let cmd: Cmd;
    const o = g.pendingOutcomes[0];
    const gift = g.pendingGifts[0];
    if (o)
      cmd = opts.resolve
        ? opts.resolve(g)
        : { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: 0 };
    else if (gift) cmd = { kind: "ackGift", giftId: gift.id, accept: true };
    else cmd = { kind: "advance" };
    const t = step(g, cmd);
    events.push(...t.events);
    g = t.g;
  }
  expect(done(g)).toBe(true);
  return g;
}

/** Puts a card in transit and plants it, exactly as a resolved outcome does. */
function plantDirect(g: GameState, starId: number, key: CardKey): DomainEvent[] {
  const card = { id: asCardInstanceId(++g.serial), key };
  g.transit.push(card);
  const ev: DomainEvent[] = [];
  plantCardOnStar({ g, ev }, asSystemId(starId), card);
  return ev;
}

const zones = (g: GameState) => [...g.hand, ...g.deck, ...g.discard, ...g.transit, ...g.planted];

/** Collects invariant violations (one assertion per transition keeps tests fast). */
function invariantViolations(g: GameState): string[] {
  const bad: string[] = [];
  const cards = zones(g);
  if (new Set(cards.map((c) => c.id)).size !== cards.length) bad.push("card in two zones");
  if (g.heldIds.length > 1) bad.push("more than one held card");
  if (!g.heldIds.every((id) => g.hand.some((c) => c.id === id))) bad.push("held card not in hand");
  const open = new Set(
    g.expeditions
      .filter((e) => !e.reported || g.pendingOutcomes.some((o) => o.expeditionId === e.id))
      .flatMap((e) => e.cards.map((c) => c.id)),
  );
  if (!g.transit.every((c) => open.has(c.id))) bad.push("transit card without open expedition");
  if (g.planted.length !== g.stars.reduce((a, s) => a + s.plantedCards.length, 0))
    bad.push("planted zone does not match stars");
  for (const s of g.stars) {
    const sum = s.hypotheses.reduce((a, h) => a + h.probability, 0);
    if (s.id !== 0 && sum !== 100) bad.push("hypotheses do not sum to 100 at " + s.id);
    if (s.civId !== null && !g.civilizations.some((c) => c.id === s.civId)) bad.push("unknown civ");
  }
  g.queue.forEach((e, i) => {
    if (e.at < g.year) bad.push("event in the past");
    if (i && compareEvents(g.queue[i - 1]!, e) >= 0) bad.push("queue out of order");
  });
  for (const e of g.expeditions) {
    if (!(e.beta >= BETA_MIN && e.beta <= BETA_MAX && e.beta < 1)) bad.push("beta out of range");
    if (e.report < e.arrival + solDistance(g.stars[e.to]!)) bad.push("report faster than light");
  }
  for (const m of g.megastructures) {
    if (m.progress < 0 || m.progress > 1) bad.push("progress out of range");
    if (m.completed && m.progress !== 1) bad.push("completed below 100%");
    if (m.knownProgress !== null && m.knownProgress > m.progress)
      bad.push("Earth knows the future");
  }
  for (const e of g.queue)
    if (
      (e.kind === "intel" || e.kind === "evolution") &&
      (e.sentYear === undefined || e.at - e.sentYear < solDistance(g.stars[e.starId]!) - 1e-9)
    )
      bad.push("transmission faster than light");
  for (const s of g.stars)
    if (isKnownSettled(s) && !g.civilizations.some((c) => c.id === s.civId))
      bad.push("known colony without civilization");
  const megaKeys = g.megastructures.map((m) => m.id + "@" + m.starId);
  if (new Set(megaKeys).size !== megaKeys.length) bad.push("duplicate megastructure");
  if (!g.civilizations.every((c) => c.parent < c.id)) bad.push("lineage cycle");
  const seeds = g.queue.filter((e) => e.kind === "auto_seed").map((e) => e.starId);
  if (new Set(seeds).size !== seeds.length) bad.push("duplicate auto-seed target");
  for (const c of g.civilizations) if (c.autonomyCount > AUTO_SEED_CAP) bad.push("auto-seed cap");
  return bad;
}

function assertRefusalsImmutable(g: GameState): void {
  const before = structuredClone(g);
  const bad: unknown[] = [
    { kind: "launch", cardIds: [], target: 1 },
    { kind: "launch", cardIds: [999_999], target: 1 },
    { kind: "launch", cardIds: [g.hand[0]?.id ?? 0], target: 0 },
    { kind: "launch", cardIds: [g.hand[0]?.id ?? 0], target: 999 },
    { kind: "observe", cardId: 999_999, target: 1 },
    { kind: "research", cardId: g.hand[0]?.id ?? 0, track: "warp" },
    { kind: "hold", cardId: -1 },
    { kind: "resolveOutcome", outcomeId: 1, rewardIndex: 0 },
    { kind: "ackGift", giftId: 1, accept: true },
    { kind: "bogus" },
    null,
    "advance",
  ];
  for (const cmd of bad) expect(reduceTransition(g, cmd as Cmd).ok).toBe(false);
  expect(g).toEqual(before);
}

// ---------------------------------------------------------------------------

describe("1. deterministic randomness and galaxy", () => {
  it("matches the xoshiro128** reference vector", () => {
    let s: RngState = [1, 2, 3, 4];
    const out: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = nextUint32(s);
      out.push(r.value);
      s = r.next;
    }
    expect(out).toEqual([11520, 0, 5927040, 70819200, 2031721883, 1637235492]);
  });

  it("seeds deterministically and generates a fixed-core 56-star galaxy", () => {
    expect(seedRng(2050)).toEqual(seedRng(2050));
    expect(seedRng(1)).not.toEqual(seedRng(2));
    expect(newGame(7)).toEqual(newGame(7));
    const a = newGame(7);
    const b = newGame(8);
    expect(a.stars).toHaveLength(56);
    expect(a.stars[0]!.xyz).toEqual([0, 0, 0]);
    expect(a.stars.slice(0, 11).map((s) => [s.en, s.xyz, s.type])).toEqual(
      b.stars.slice(0, 11).map((s) => [s.en, s.xyz, s.type]),
    );
    expect(a.stars.slice(11).map((s) => s.xyz)).not.toEqual(b.stars.slice(11).map((s) => s.xyz));
    expect(distance(a.stars[0]!, a.stars[1]!)).toBeCloseTo(4.37, 1);
    for (const s of a.stars.slice(11)) {
      const d = solDistance(s);
      expect(d).toBeGreaterThanOrEqual(5.4);
      expect(d).toBeLessThanOrEqual(45.1);
    }
    expect(a.version).toBe(3);
    expect(a.scenarioId).toBe("stellar-diaspora-2");
    expect(a.ruleset).toBe("hard-sf");
    expect(a.rng).toHaveLength(4);
  });

  it("assigns every star a hidden truth scaled gently by distance", () => {
    for (const seed of [2050, 42, 17, 3]) {
      const g = newGame(seed);
      const sol = g.stars[0]!;
      expect([sol.status, sol.selfSustaining, sol.scanLevel]).toEqual(["settled", true, 2]);
      for (const s of g.stars.slice(1)) {
        const t = s.truth;
        const tier = tierOf(solDistance(s));
        const total = t.req.industry + t.req.science + t.req.habitat;
        expect(total).toBeGreaterThanOrEqual([5, 7, 9, 11, 13, 15][tier]!);
        expect(total).toBeLessThanOrEqual([5, 7, 9, 11, 13, 15][tier]! + 1);
        if (tier === 0) expect(t.hazard).toBe("none");
        expect(t.hazardLevel).toBe(t.hazard === "none" ? 0 : t.hazardLevel);
        expect(t.hazardLevel).toBeLessThanOrEqual(3);
        expect(t.rewardPool.length).toBeGreaterThanOrEqual(3);
        for (const k of t.rewardPool) expect(catalog[k].origin).toBe("reward");
        expect(s.scanLevel).toBe(0);
        expect(s.hypotheses).toHaveLength(3);
        expect(s.hypotheses.reduce((a, h) => a + h.probability, 0)).toBe(100);
        expect(s.hypotheses.some((h) => h.phenomenon === t.phenomenon)).toBe(true);
        expect(s.status).toBe("unexplored");
      }
    }
  });

  it("narrows hypotheses to 100% as scan level rises", () => {
    const g = newGame(2050);
    const s = g.stars[3]!;
    const l1 = buildHypotheses(s.truth, 1, g.rng, s.hypotheses);
    expect(l1.hypotheses.map((h) => h.probability)).toEqual([75, 25]);
    expect(l1.hypotheses.some((h) => h.phenomenon === s.truth.phenomenon)).toBe(true);
    // Narrowing keeps one earlier decoy instead of inventing a new one.
    const before = s.hypotheses.map((h) => h.phenomenon);
    expect(l1.hypotheses.every((h) => before.includes(h.phenomenon))).toBe(true);
    const l2 = buildHypotheses(s.truth, 2, l1.rng, l1.hypotheses);
    expect(l2.hypotheses).toEqual([
      { phenomenon: s.truth.phenomenon, label: expect.any(String), probability: 100 },
    ]);
  });

  it("features three distinct nearby unsettled targets", () => {
    for (const seed of [2050, 42, 17]) {
      const g = newGame(seed);
      expect(g.featuredTargets).toHaveLength(3);
      expect(new Set(g.featuredTargets).size).toBe(3);
      for (const id of g.featuredTargets) {
        expect(id).not.toBe(0);
        expect(g.stars[id]!.civId).toBeNull();
        expect(solDistance(g.stars[id]!)).toBeLessThan(13);
      }
    }
  });
});

describe("2. card zones, hand and commands", () => {
  it("starts with the 10-card starter deck and a 5-card hand", () => {
    const g = newGame(2050);
    expect([...g.hand, ...g.deck].map((c) => c.key).sort()).toEqual([...STARTER_DECK].sort());
    expect(g.hand).toHaveLength(HAND_SIZE);
    expect(g.deck).toHaveLength(5);
    expect([g.discard.length, g.transit.length, g.planted.length, g.heldIds.length]).toEqual([
      0, 0, 0, 0,
    ]);
    expect([g.cycle, g.year, g.deadlineYear]).toEqual([1, START_YEAR, DEADLINE_YEAR]);
    expect(STARTER_DECK.filter((k) => k === "orbital_factory")).toHaveLength(2);
  });

  it("validates launches: cards, slots, duplicates and targets", () => {
    const g = newGame(2050);
    const h = g.hand.map((c) => c.id);
    const reason = (ids: number[], target: number) => {
      const t = reduceTransition(g, { kind: "launch", cardIds: ids, target });
      return t.ok ? "" : t.reason;
    };
    expect(reason([], 1)).toBe(ja.errors.noCards);
    expect(reason(h.slice(0, 4), 1)).toBe(ja.errors.tooManyCards);
    expect(reason([h[0]!, h[0]!], 1)).toBe(ja.errors.duplicateCard);
    expect(reason([424242], 1)).toBe(ja.errors.notInHand);
    expect(reason([h[0]!], 0)).toBe(ja.errors.selectOtherStar);
    expect(reason([h[0]!], 999)).toBe(ja.errors.selectTarget);
    expect(reason([h[0]!], 1)).toBe("");
    let s = reduce(g, { kind: "launch", cardIds: [h[0]!], target: 1 });
    s = reduce(s, { kind: "launch", cardIds: [h[1]!], target: 2 });
    const third = reduceTransition(s, { kind: "launch", cardIds: [h[2]!], target: 3 });
    expect(third.ok ? "" : third.reason).toBe(ja.errors.slotsFull);
    expect(maxShipCards({ hull: 0 })).toBe(3);
    expect(maxShipCards({ hull: 2 })).toBe(5);
    expect([0, 1, 2].map((hull) => maxConcurrentExpeditions({ hull }))).toEqual([2, 2, 3]);
  });

  it("holds at most one card through the hand refresh and discards the rest", () => {
    let g = newGame(42);
    const [a, b] = g.hand;
    g = reduce(g, { kind: "hold", cardId: a!.id });
    expect(g.heldIds).toEqual([a!.id]);
    g = reduce(g, { kind: "hold", cardId: b!.id });
    expect(g.heldIds).toEqual([b!.id]);
    g = reduce(g, { kind: "hold", cardId: b!.id });
    expect(g.heldIds).toEqual([]);
    g = reduce(g, { kind: "hold", cardId: b!.id });
    const others = g.hand.filter((c) => c.id !== b!.id).map((c) => c.id);
    g = reduce(g, { kind: "advance" });
    expect(g.hand.map((c) => c.id)).toContain(b!.id);
    expect(g.hand).toHaveLength(HAND_SIZE);
    expect(g.heldIds).toEqual([]);
    for (const id of others) expect(g.hand.some((c) => c.id === id)).toBe(false);
    expect(g.cycle).toBe(2);
    expect(g.year).toBe(START_YEAR + 25);
  });

  it("advances research by card research bonus with rising thresholds", () => {
    const g = newGame(2050);
    const a = give(g, "deep_telescope");
    const b = give(g, "survey_optics");
    const c = give(g, "laser_comm");
    const d = give(g, "orbital_factory");
    expect(researchThreshold(0)).toBe(2);
    expect(researchThreshold(1)).toBe(4);
    let s = reduce(g, { kind: "research", cardId: a.id, track: "propulsion" });
    expect([s.research.propulsion, s.research.propulsionXp]).toEqual([1, 0]);
    s = reduce(s, { kind: "research", cardId: b.id, track: "propulsion" });
    s = reduce(s, { kind: "research", cardId: c.id, track: "propulsion" });
    expect([s.research.propulsion, s.research.propulsionXp]).toEqual([1, 3]);
    expect(s.discard.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    const noBonus = reduceTransition(s, { kind: "research", cardId: d.id, track: "hull" });
    expect(noBonus.ok).toBe(false);
    const maxed = structuredClone(s);
    maxed.research.hull = 2;
    const e = give(maxed, "deep_telescope");
    const t = reduceTransition(maxed, { kind: "research", cardId: e.id, track: "hull" });
    expect(t.ok ? "" : t.reason).toBe(ja.errors.maxResearch);
  });

  it("refuses malformed or illegal commands without mutating the state", () => {
    const g = newGame(2050);
    assertRefusalsImmutable(g);
    const before = structuredClone(g);
    expect(reduceTransition(g, { kind: "advance" }).ok).toBe(true);
    expect(g).toEqual(before);
    expect(cmdShapeReason({ kind: "launch", cardIds: "1", target: 1 }, 56)).not.toBe("");
    expect(cmdShapeReason({ kind: "launch", cardIds: [1.5], target: 1 }, 56)).not.toBe("");
    expect(cmdShapeReason({ kind: "launch", cardIds: [1], target: 56 }, 56)).not.toBe("");
    expect(cmdShapeReason({ kind: "ackGift", giftId: 1, accept: "yes" }, 56)).not.toBe("");
    expect(
      cmdShapeReason(
        { kind: "resolveOutcome", outcomeId: 1, rewardIndex: 0, plantCardId: "x" },
        56,
      ),
    ).not.toBe("");
    expect(cmdShapeReason({ kind: "research", cardId: 1, track: "propulsion" }, 56)).toBe("");
    expect(cmdShapeReason({ kind: "advance" }, 56)).toBe("");
  });

  it("keeps exclusive card-zone ownership and every invariant across 10 seeded runs", () => {
    for (let seed = 1; seed <= 10; seed++)
      for (const strategy of STRATEGIES) {
        const r = simulate(seed, strategy);
        let g = newGame(seed);
        const total = new Set<number>();
        for (const cmd of r.g.commands) {
          g = reduce(g, cmd);
          const bad = invariantViolations(g);
          if (bad.length) throw Error(seed + "/" + strategy + ": " + bad.join(", "));
          for (const c of zones(g)) total.add(c.id);
        }
        // Replay from the command log reproduces the bot's final state exactly.
        expect(g).toEqual(r.g);
        expect(zones(g)).toHaveLength(total.size);
      }
  });
});

describe("3. ship builder physics", () => {
  it("computes constant-cruise relativistic flight with a strict light-speed ceiling", () => {
    expect(flight(10, 0.1).years).toBeCloseTo(100);
    expect(flight(10, 0.6).proper).toBeCloseTo((10 / 0.6) * 0.8);
    for (const beta of [0, -0.1, 1, 1.2, Number.NaN])
      expect(() => flight(10, beta)).toThrow(ja.errors.invalidFlight);
    // DESIGN.md §6.3 example: 2050 at 0.10c and 2070 at 0.20c to 10 ly.
    expect(2050 + flight(10, 0.1).years).toBeCloseTo(2150);
    expect(2070 + flight(10, 0.2).years).toBeCloseTo(2120);
    expect(2120 + commDelay(10, 2)).toBeGreaterThanOrEqual(2130);
  });

  it("adds Earth processing overhead to light-speed reports by comms level", () => {
    expect([0, 1, 2].map((l) => commDelay(10, l))).toEqual([12, 10.5, 10.1]);
    for (const l of [0, 1, 2]) expect(commDelay(4.37, l)).toBeGreaterThanOrEqual(4.37);
  });

  it("trades mass for speed and scales with propulsion research", () => {
    const defs = (...keys: CardKey[]) => keys.map((k) => catalog[k]);
    // DESIGN.md §2 example: factory + life support + optics vs. swapping optics for fusion.
    const a = computeExpeditionSpec(defs("orbital_factory", "life_support", "survey_optics"), {
      propulsion: 0,
    });
    const b = computeExpeditionSpec(defs("orbital_factory", "life_support", "fusion_thruster"), {
      propulsion: 0,
    });
    expect([a.stats, a.mass]).toEqual([{ industry: 2, science: 2, habitat: 2 }, 5]);
    expect([b.stats, b.mass]).toEqual([{ industry: 3, science: 0, habitat: 2 }, 5]);
    expect(b.beta).toBeGreaterThan(a.beta);
    const light = computeExpeditionSpec(defs("survey_optics"), { propulsion: 0 });
    const heavy = computeExpeditionSpec(defs("cryo_ark", "autonomous_foundry", "asteroid_miner"), {
      propulsion: 0,
    });
    expect(light.beta).toBe(0.1);
    expect(heavy.beta).toBeLessThan(light.beta);
    expect(heavy.beta).toBe(BETA_MIN);
    for (let p = 0; p < 4; p++)
      expect(computeExpeditionSpec(defs("survey_optics"), { propulsion: p }).beta).toBe(
        PROPULSION_BETA[p],
      );
    const fast = computeExpeditionSpec(
      defs(
        "evolved_tachyon_math",
        "antimatter_drive",
        "laser_sail",
        "evolved_self_seed",
        "fusion_thruster",
      ),
      { propulsion: 3 },
    );
    expect(fast.beta).toBe(BETA_MAX);
    expect(fast.beta).toBeLessThan(1);
  });

  it("allocates flex optimally and separates estimates from confirmed requirements", () => {
    const g = newGame(2050);
    const s = g.stars[1]!;
    setTruth(g, 1, {
      req: { industry: 2, science: 1, habitat: 2 },
      hazard: "none",
      hazardLevel: 0,
    });
    const spec = { stats: { industry: 2, science: 0, habitat: 1 }, flex: 2, hazardShield: 0 };
    s.scanLevel = 2;
    const exact = evaluateMatch(spec, s);
    expect([exact.rawDeficit, exact.effectiveDeficit, exact.chance, exact.status]).toEqual([
      2,
      0,
      1,
      "ready",
    ]);
    const short = evaluateMatch({ ...spec, flex: 0 }, s);
    expect([short.effectiveDeficit, short.chance, short.status]).toEqual([2, 0.5, "risky"]);
    setTruth(g, 1, { hazard: "flare", hazardLevel: 2 });
    const hazard = evaluateMatch(spec, s);
    expect([hazard.hazardDeficit, hazard.chance]).toEqual([2, 0.6]);
    // Unobserved stars are never "ready": the requirement is only estimated.
    s.scanLevel = 0;
    const est = evaluateMatch(
      { stats: { industry: 9, science: 9, habitat: 9 }, flex: 0, hazardShield: 3 },
      s,
    );
    expect([est.confirmed, est.status]).toEqual([false, "risky"]);
    expect(est.chance).toBe(1);
  });
});

describe("4. observation, risky launches and partial outcomes", () => {
  it("refines scan level 0 → 1 → 2 and strong instruments jump straight to confirmation", () => {
    let g = newGame(2050);
    const a = give(g, "survey_optics");
    const b = give(g, "survey_optics");
    g = reduce(g, { kind: "observe", cardId: a.id, target: 4 });
    expect(g.stars[4]!.scanLevel).toBe(1);
    expect(g.stars[4]!.hypotheses).toHaveLength(2);
    g = reduce(g, { kind: "observe", cardId: b.id, target: 4 });
    expect(g.stars[4]!.scanLevel).toBe(2);
    expect(g.stars[4]!.hypotheses[0]!.phenomenon).toBe(g.stars[4]!.truth.phenomenon);
    const c = give(g, "survey_optics");
    const done = reduceTransition(g, { kind: "observe", cardId: c.id, target: 4 });
    expect(done.ok ? "" : done.reason).toBe(ja.errors.fullyObserved);
    const life = give(g, "life_support");
    expect(reduceTransition(g, { kind: "observe", cardId: life.id, target: 5 }).ok).toBe(false);
    g.research.comms = 1;
    const tele = give(g, "deep_telescope");
    g = reduce(g, { kind: "observe", cardId: tele.id, target: 5 });
    expect(g.stars[5]!.scanLevel).toBe(2);
  });

  it("returns partial outcomes with intel and light salvage from risky launches", () => {
    let partials = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let g = newGame(seed);
      setTruth(g, 3, {
        req: { industry: 9, science: 9, habitat: 9 },
        hazard: "debris",
        hazardLevel: 3,
      });
      const card = give(g, "construction_bots");
      g = reduce(g, { kind: "launch", cardIds: [card.id], target: 3 });
      expect(g.expeditions[0]!.risky).toBe(true);
      g = until(g, (x) => x.pendingOutcomes.length > 0);
      const o = g.pendingOutcomes[0]!;
      expect(g.stars[3]!.scanLevel).toBe(2);
      expect(g.stars[3]!.status).toBe("surveyed");
      if (o.outcome !== "partial") continue;
      partials++;
      expect(o.canPlant).toBe(false);
      expect(o.rewardOptions).toHaveLength(2);
      for (const k of o.rewardOptions) expect(catalog[k].mass).toBeLessThanOrEqual(2);
      const refused = reduceTransition(g, {
        kind: "resolveOutcome",
        outcomeId: o.id,
        rewardIndex: 0,
        plantCardId: card.id,
      });
      expect(refused.ok ? "" : refused.reason).toBe(ja.errors.cannotPlant);
      g = reduce(g, { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: 1 });
      expect(g.discard.map((c) => c.id)).toContain(card.id);
      expect(g.transit).toHaveLength(0);
    }
    expect(partials).toBeGreaterThan(3);
  });
});

describe("5. planting, independent civilizations and evolved transmissions", () => {
  function settledRun(seed = 2050) {
    let g = newGame(seed);
    setTruth(g, 1, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const ship = [give(g, "seed_ai"), give(g, "survey_optics")];
    g = reduce(g, { kind: "launch", cardIds: ship.map((c) => c.id), target: 1 });
    const exp = g.expeditions[0]!;
    const events: DomainEvent[] = [];
    g = until(g, (x) => x.pendingOutcomes.length > 0, { events });
    return { g, exp, ship, events };
  }

  it("plants a card to found an independent civilization and schedules evolution", () => {
    const { g: start, exp, ship } = settledRun();
    const o = start.pendingOutcomes[0]!;
    expect(o.outcome).toBe("success");
    expect(o.canPlant).toBe(true);
    expect(o.rewardOptions).toHaveLength(3);
    expect(o.plantableCards.map((c) => c.id)).toEqual(ship.map((c) => c.id));
    expect(start.year).toBeCloseTo(exp.report);
    expect(exp.report - exp.arrival).toBeGreaterThanOrEqual(solDistance(start.stars[1]!));
    const { g, events } = step(start, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: ship[0]!.id,
    });
    const star = g.stars[1]!;
    expect(g.planted.map((c) => c.id)).toEqual([ship[0]!.id]);
    expect(g.discard.map((c) => c.id)).toContain(ship[1]!.id);
    expect(g.transit).toHaveLength(0);
    expect([star.status, star.selfSustaining, star.archetype]).toEqual(["settled", true, "ai"]);
    expect(star.plantedCards).toEqual(["seed_ai"]);
    expect(star.tags).toEqual(["ai", "mind"]);
    expect(g.civilizations).toEqual([
      expect.objectContaining({ id: 1, parent: 0, home: 1, archetype: "ai", seedCard: "seed_ai" }),
    ]);
    expect(events.map((e) => e.kind)).toEqual(["civilization_seeded", "outcome_resolved"]);
    const evo = g.queue.find((e) => e.kind === "evolution")!;
    expect(catalog.seed_ai.evolvesTo).toContain(evo.cardKey);
    expect(evo.at - g.year).toBeGreaterThanOrEqual(170 + solDistance(star));
  });

  it("receives the evolved blueprint centuries later at light speed", () => {
    const { g: start, ship } = settledRun();
    const o = start.pendingOutcomes[0]!;
    let g = reduce(start, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: ship[0]!.id,
    });
    const planted = g.year;
    g = until(g, (x) => x.pendingGifts.length > 0, { limit: 60 });
    const gift = g.pendingGifts[0]!;
    expect(catalog.seed_ai.evolvesTo).toContain(gift.cardKey);
    expect(gift.receivedYear - planted).toBeGreaterThan(170);
    expect(gift.receivedYear - gift.sentYear).toBeGreaterThanOrEqual(
      solDistance(g.stars[1]!) - 1e-9,
    );
    expect([g.stars[1]!.status, g.evolvedReceived, g.civilizations[0]!.evolvedSent]).toEqual([
      "evolved",
      1,
      1,
    ]);
    expect(reduceTransition(g, { kind: "advance" }).ok).toBe(false);
    const accepted = reduce(g, { kind: "ackGift", giftId: gift.id, accept: true });
    expect(accepted.discard.at(-1)!.key).toBe(gift.cardKey);
    const declined = reduce(g, { kind: "ackGift", giftId: gift.id, accept: false });
    expect(zones(declined)).toHaveLength(zones(g).length);
    expect(declined.evolvedReceived).toBe(1);
  });

  it("protects the deck floor but still resolves the report", () => {
    const { g } = settledRun();
    const o = g.pendingOutcomes[0]!;
    const thin = structuredClone(g);
    thin.deck = [];
    thin.discard = [];
    thin.hand = thin.hand.slice(0, MIN_DECK_FLOOR - thin.transit.length);
    const refused = reduceTransition(thin, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: o.plantableCards[0]!.id,
    });
    expect(refused.ok ? "" : refused.reason).toBe(ja.errors.deckFloor);
    const ok = reduce(thin, { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: 2 });
    expect(ok.pendingOutcomes).toHaveLength(0);
    expect(ok.planted).toHaveLength(0);
    expect(
      reduceTransition(g, { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: 3 }).ok,
    ).toBe(false);
    expect(
      reduceTransition(g, {
        kind: "resolveOutcome",
        outcomeId: o.id,
        rewardIndex: 0,
        plantCardId: 424242,
      }).ok,
    ).toBe(false);
  });

  it("welcomes follow-up ships at settled stars to plant more tags", () => {
    const { g: start, ship } = settledRun();
    const o = start.pendingOutcomes[0]!;
    let g = reduce(start, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: ship[0]!.id,
    });
    setTruth(g, 1, {
      req: { industry: 9, science: 9, habitat: 9 },
      hazardLevel: 3,
      hazard: "flare",
    });
    const bots = give(g, "construction_bots");
    const preview = selectExpeditionPreview(g, [bots.id], 1);
    expect([preview.revisit, preview.successChance, preview.matchStatus]).toEqual([
      true,
      100,
      "ready",
    ]);
    g = reduce(g, { kind: "launch", cardIds: [bots.id], target: 1 });
    g = until(g, (x) => x.pendingOutcomes.length > 0);
    const again = g.pendingOutcomes[0]!;
    expect([again.outcome, again.canPlant, again.rewardOptions.length]).toEqual([
      "success",
      true,
      2,
    ]);
    g = reduce(g, {
      kind: "resolveOutcome",
      outcomeId: again.id,
      rewardIndex: 0,
      plantCardId: bots.id,
    });
    expect(g.stars[1]!.tags).toEqual(["ai", "mind", "automation"]);
    expect(g.civilizations).toHaveLength(1);
  });
});

describe("6. tag-based megastructures", () => {
  function settle(g: GameState, id: number, ...keys: CardKey[]): void {
    for (const k of keys) plantDirect(g, id, k);
  }
  const records = (g: GameState, id: MegastructureId) =>
    g.megastructures.filter((m) => m.id === id);

  it("starts an O'Neill cylinder from tags (with alternative tags) and builds it in steps", () => {
    const g = newGame(2050);
    settle(g, 1, "centrifuge_ring");
    expect(g.megastructures).toHaveLength(0);
    const ev = plantDirect(g, 1, "construction_bots");
    expect(ev.map((e) => e.kind)).toContain("megastructure_started");
    expect(records(g, "oneill")).toEqual([
      expect.objectContaining({ starId: 1, progress: 0, completed: false }),
    ]);
    // Mining satisfies the same OR-group as automation.
    const h = newGame(2050);
    settle(h, 2, "centrifuge_ring", "asteroid_miner");
    expect(records(h, "oneill")).toHaveLength(1);
    // A different star never combines tags with star 1.
    const k = newGame(2050);
    settle(k, 1, "centrifuge_ring");
    settle(k, 2, "construction_bots");
    expect(k.megastructures).toHaveLength(0);
    const done = until(g, (x) => records(x, "oneill")[0]!.completed, { limit: 40 });
    expect(records(done, "oneill")[0]!.progress).toBe(1);
  });

  it("tiers ringworld on a completed O'Neill cylinder at the same star", () => {
    let g = newGame(2050);
    settle(g, 1, "centrifuge_ring", "orbital_factory");
    expect(g.megastructures.map((m) => m.id)).toEqual(["oneill"]);
    expect(selectMegastructures(g, 1).find((m) => m.id === "ringworld")!.requiresMegaMet).toBe(
      false,
    );
    const events: DomainEvent[] = [];
    g = until(g, (x) => records(x, "ringworld").length > 0, { events, limit: 40 });
    const completed = events.find((e) => e.kind === "megastructure_completed")!;
    const started = events.find((e) => e.kind === "megastructure_started")!;
    expect([
      completed.kind === "megastructure_completed" && completed.megaId,
      started.kind === "megastructure_started" && started.megaId,
    ]).toEqual(["oneill", "ringworld"]);
  });

  it("captures starlight in Dyson swarm stages and tiers the Matrioshka brain on it", () => {
    let g = newGame(2050);
    settle(g, 1, "asteroid_miner", "construction_bots", "solar_collector", "quantum_core");
    expect(g.megastructures.map((m) => m.id)).toEqual(["dyson_swarm"]);
    const seen: number[] = [];
    for (let i = 0; i < 40 && !records(g, "dyson_swarm")[0]!.completed; i++) {
      g = until(g, (x) => !x.pendingGifts.length && !x.pendingOutcomes.length);
      g = step(g, { kind: "advance" }).g;
      const p = records(g, "dyson_swarm")[0]!.progress;
      if (seen.at(-1) !== p) seen.push(p);
    }
    expect(seen.filter((p) => p > 0)).toEqual(MEGA_STEPS.dyson_swarm.map((s) => s.progress));
    expect(records(g, "matrioshka")).toHaveLength(1);
  });

  it("checks the interferometer across the settled network with two optics systems", () => {
    const g = newGame(2050);
    settle(g, 1, "survey_optics");
    settle(g, 2, "laser_comm");
    // laser_comm carries optics too: two optics systems plus a comm link.
    expect(records(g, "interferometer")).toEqual([expect.objectContaining({ starId: 1 })]);
    const h = newGame(2050);
    settle(h, 1, "survey_optics", "relay_buoy");
    expect(records(h, "interferometer")).toHaveLength(0);
    settle(h, 3, "deep_telescope");
    expect(records(h, "interferometer")).toHaveLength(1);
    expect(selectMegastructures(h).find((m) => m.id === "interferometer")!.qualifyingStars).toBe(2);
  });

  it("sends bounded replicator ships to empty systems after the network completes", () => {
    let g = newGame(2050);
    settle(g, 1, "seed_ai", "construction_bots", "fusion_thruster");
    expect(records(g, "replicator_net")).toHaveLength(1);
    const events: DomainEvent[] = [];
    g = until(g, (x) => x.civilizations[0]!.autonomyCount >= 3 || x.done, { events, limit: 80 });
    const seeded = events.filter((e) => e.kind === "auto_seeded");
    expect(seeded.length).toBeGreaterThanOrEqual(3);
    const targets = seeded.map((e) => (e.kind === "auto_seeded" ? e.toStar : -1));
    expect(new Set(targets).size).toBe(targets.length);
    // Earth marks the colonies settled only once their light-speed signals arrive.
    g = until(g, (x) => targets.every((id) => isKnownSettled(x.stars[id]!)) || x.done, {
      events,
      limit: 40,
    });
    for (const id of targets) {
      const s = g.stars[id]!;
      expect([isKnownSettled(s), s.selfSustaining, s.civId, s.autoSeeded]).toEqual([
        true,
        true,
        1,
        true,
      ]);
      expect(id).not.toBe(0);
    }
    expect(g.civilizations[0]!.autonomyCount).toBeLessThanOrEqual(AUTO_SEED_CAP);
    expect(invariantViolations(g)).toEqual([]);
  });

  it("lists all six recipes with status for the codex", () => {
    const g = newGame(2050);
    settle(g, 1, "centrifuge_ring", "construction_bots");
    const view = selectMegastructures(g, 1);
    expect(view.map((m) => m.id)).toEqual(MEGASTRUCTURE_RECIPES.map((r) => r.id));
    expect(view.find((m) => m.id === "oneill")!.status).toBe("in-progress");
    expect(view.find((m) => m.id === "dyson_swarm")!.status).toBe("locked");
    expect(view.find((m) => m.id === "oneill")!.groups.every((x) => x.satisfied)).toBe(true);
  });
});

describe("7. time, causality and overtaking", () => {
  it("keeps the queue ordered by (year, kind priority, seq) and rejects past events", () => {
    const g = newGame(2050);
    const order: ScheduledEventKind[] = [
      "report",
      "evolution",
      "arrival",
      "mega_step",
      "auto_seed",
    ];
    for (const kind of order) schedule(g, { kind, at: 2100, starId: asSystemId(1) });
    schedule(g, { kind: "arrival", at: 2099, starId: asSystemId(2) });
    expect(g.queue.map((e) => e.kind)).toEqual([
      "arrival",
      "arrival",
      "auto_seed",
      "mega_step",
      "evolution",
      "report",
    ]);
    expect(() => schedule(g, { kind: "arrival", at: 2049, starId: asSystemId(1) })).toThrow(
      ja.errors.pastEvent,
    );
  });

  it("jumps straight to the next report when every slot is busy, else at most 25 years", () => {
    let g = newGame(2050);
    const a = give(g, "fusion_thruster");
    const b = give(g, "laser_sail");
    g = reduce(g, { kind: "launch", cardIds: [a.id], target: 1 });
    const t1 = step(g, { kind: "advance" });
    expect(t1.g.year).toBe(2075);
    g = reduce(g, { kind: "launch", cardIds: [b.id], target: 2 });
    const first = Math.min(...g.expeditions.map((e) => e.report));
    const t2 = step(g, { kind: "advance" });
    expect(t2.g.year).toBeCloseTo(first);
    const kinds = t2.events.map((e) => e.kind);
    expect(kinds.at(-1)).toBe("time_jumped");
    expect(kinds.filter((k) => k === "report_received")).toHaveLength(1);
    expect(kinds.indexOf("expedition_arrived")).toBeLessThan(kinds.indexOf("report_received"));
    expect(t2.g.pendingOutcomes).toHaveLength(1);
  });

  it("ends in defeat at 3250 CE and never pre-empts later reports", () => {
    const g = newGame(2050);
    g.year = asYear(3240);
    const late = give(g, "survey_optics");
    let s = reduce(g, { kind: "launch", cardIds: [late.id], target: 5 });
    expect(selectSummary(s).yearsRemaining).toBe(10);
    const t = step(s, { kind: "advance" });
    s = t.g;
    expect([s.year, s.done, s.won, s.victoryRoute]).toEqual([3250, true, false, null]);
    expect(t.events.at(-1)).toEqual({ kind: "game_ended", year: 3250, won: false, route: null });
    expect(s.pendingOutcomes).toHaveLength(0);
    expect(s.expeditions[0]!.reported).toBe(false);
    const after = reduceTransition(s, { kind: "advance" });
    expect(after.ok ? "" : after.reason).toBe(ja.errors.gameOver);
  });

  it("processes a transmission arriving exactly at the deadline before ending", () => {
    const g = newGame(2050);
    plantDirect(g, 1, "seed_ai");
    g.queue = g.queue.map((e) =>
      e.kind === "evolution" ? { ...e, at: asYear(DEADLINE_YEAR) } : e,
    );
    g.year = asYear(3240);
    let s = reduce(g, { kind: "advance" });
    expect([s.year, s.done, s.pendingGifts.length]).toEqual([3250, false, 1]);
    s = reduce(s, { kind: "ackGift", giftId: s.pendingGifts[0]!.id, accept: true });
    expect([s.done, s.won]).toEqual([true, false]);
    const h = newGame(2050);
    plantDirect(h, 1, "seed_ai");
    h.queue = h.queue.map((e) =>
      e.kind === "evolution" ? { ...e, at: asYear(DEADLINE_YEAR + 0.5) } : e,
    );
    h.year = asYear(3240);
    const end = reduce(h, { kind: "advance" });
    expect([end.done, end.pendingGifts.length, end.evolvedReceived]).toEqual([true, 0, 0]);
  });

  it("lets a later, faster ship overtake a slower one in flight (後発先着)", () => {
    let g = newGame(2050);
    setTruth(g, 3, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const slow = [give(g, "cryo_ark"), give(g, "autonomous_foundry"), give(g, "hazard_shield")];
    g = reduce(g, { kind: "launch", cardIds: slow.map((c) => c.id), target: 3 });
    const a = g.expeditions[0]!;
    expect(a.beta).toBe(BETA_MIN);
    g = reduce(g, { kind: "advance" });
    const lagging = give(g, "life_support");
    const blocked = reduceTransition(g, {
      kind: "launch",
      cardIds: [lagging.id, give(g, "cryo_ark").id],
      target: 3,
    });
    expect(blocked.ok ? "" : blocked.reason).toBe(ja.errors.alreadyReserved);
    const fast = [give(g, "antimatter_drive"), give(g, "laser_sail")];
    const preview = selectExpeditionPreview(
      g,
      fast.map((c) => c.id),
      3,
    );
    expect([preview.overtakes, preview.launchReason]).toEqual([true, ""]);
    g = reduce(g, { kind: "launch", cardIds: fast.map((c) => c.id), target: 3 });
    const b = g.expeditions[1]!;
    expect(b.departure).toBeGreaterThan(a.departure);
    expect(b.arrival).toBeLessThan(a.arrival);
    const events: DomainEvent[] = [];
    g = until(g, (x) => x.expeditions.every((e) => e.reported) && !x.pendingOutcomes.length, {
      events,
      limit: 40,
    });
    const over = events.filter((e) => e.kind === "overtake_arrived");
    expect(over).toEqual([
      { kind: "overtake_arrived", year: b.arrival, expeditionId: b.id, starId: 3, beta: b.beta },
    ]);
    const [ea, eb] = [g.expeditions[0]!, g.expeditions[1]!];
    expect([eb.overtook, eb.succeeded, ea.overtook, ea.succeeded]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(g.overtakes).toBe(1);
    expect(invariantViolations(g)).toEqual([]);
    expect(g.transit).toHaveLength(0);
  });
});

describe("8. victory routes and Kardashev indicator", () => {
  function offEarth(g: GameState, ids: number[], civs: number[], archetypes: ("ai" | "colony")[]) {
    ids.forEach((id, i) => {
      const s = g.stars[id]!;
      s.civId = asCivId(civs[i]!);
      s.archetype = archetypes[i]!;
      s.status = "settled";
      s.selfSustaining = true;
    });
    for (const c of new Set(civs))
      g.civilizations.push({
        id: asCivId(c),
        parent: asCivId(0),
        home: asSystemId(ids[civs.indexOf(c)]!),
        archetype: archetypes[civs.indexOf(c)]!,
        foundedYear: asYear(2100),
        seedCard: "seed_ai",
        evolvedSent: 0,
        autonomyCount: 0,
      });
  }

  it("shares one progress model between the UI and the victory check (Sol excluded)", () => {
    const g = newGame(2050);
    expect(routeProgress(g).map((r) => r.route)).toEqual([
      "diaspora",
      "replicator",
      "megastructure",
      "transcendence",
    ]);
    expect(checkVictory(g)).toBeNull();
    offEarth(g, [1, 2, 3], [1, 2, 3], ["ai", "colony", "ai"]);
    expect(checkVictory(g)).toBeNull();
    offEarth(g, [4], [3], ["ai"]);
    expect(checkVictory(g)).toBe("diaspora");
    const one = newGame(2050);
    offEarth(one, [1, 2, 3, 4, 5, 6], [1, 1, 1, 1, 1, 1], ["ai", "ai", "ai", "ai", "ai", "ai"]);
    expect(checkVictory(one)).toBeNull();
    one.megastructures.push({
      id: "replicator_net",
      starId: asSystemId(1),
      progress: 1,
      completed: true,
      startedYear: asYear(2200),
      knownProgress: 1,
    });
    // Six systems are not enough: the network must also have opened some on its own.
    expect(checkVictory(one)).toBeNull();
    for (const id of [4, 5]) one.stars[id]!.autoSeeded = true;
    expect(checkVictory(one)).toBeNull();
    one.stars[6]!.autoSeeded = true;
    expect(checkVictory(one)).toBe("replicator");
    const diaspora = routeProgress(one).find((r) => r.route === "diaspora")!;
    expect(diaspora.metrics.find((m) => m.key === "civilizations")).toEqual(
      expect.objectContaining({ current: 1, target: 3, met: false }),
    );
  });

  it("requires a stellar-scale structure (or a half-built swarm) for the megastructure route", () => {
    const g = newGame(2050);
    offEarth(g, [1], [1], ["ai"]);
    const rec = (id: MegastructureId, progress: number) => ({
      id,
      starId: asSystemId(1),
      progress,
      completed: progress === 1,
      startedYear: asYear(2200),
      knownProgress: progress,
    });
    g.megastructures = [rec("oneill", 1), rec("replicator_net", 1)];
    // Two completed structures, but neither is stellar-scale (and one system is not a network).
    expect(checkVictory(g)).toBeNull();
    g.megastructures = [rec("oneill", 1), rec("interferometer", 1)];
    expect(checkVictory(g)).toBeNull();
    g.megastructures = [rec("oneill", 1), rec("ringworld", 1)];
    expect(checkVictory(g)).toBe("megastructure");
    g.megastructures = [rec("oneill", 1), rec("dyson_swarm", 0.5)];
    expect(checkVictory(g)).toBe("megastructure");
    g.megastructures = [rec("oneill", 1), rec("dyson_swarm", 0.1)];
    expect(checkVictory(g)).toBeNull();
    g.megastructures = [rec("interferometer", 1)];
    g.evolvedReceived = 2;
    expect(checkVictory(g)).toBeNull();
    g.evolvedReceived = 3;
    expect(checkVictory(g)).toBe("transcendence");
  });

  it("wins every intended route with its own strategy while random play fails", () => {
    for (const seed of [2050, 42, 17])
      for (const strategy of [...ROUTE_STRATEGIES, "random" as const]) {
        const r = simulate(seed, strategy);
        if (strategy === "random") {
          expect(r.g.won).toBe(false);
          continue;
        }
        // A winning state always reads 100% on its route (metrics are the win rule).
        const won = routeProgress(r.g).find((x) => x.route === r.g.victoryRoute)!;
        expect([won.complete, won.ratio]).toEqual([true, 1]);
        expect([seed, strategy, r.g.won, r.g.victoryRoute]).toEqual([
          seed,
          strategy,
          true,
          INTENDED[strategy],
        ]);
        expect(r.g.year).toBeLessThan(DEADLINE_YEAR);
        expect(r.g.cycle).toBeGreaterThanOrEqual(6);
        expect(r.g.cycle).toBeLessThanOrEqual(40);
        expect(r.events.at(-1)).toEqual({
          kind: "game_ended",
          year: r.g.year,
          won: true,
          route: INTENDED[strategy],
        });
      }
  });

  it("computes the Kardashev index from usable power without double counting starlight", () => {
    expect(kardashevIndex([], [])).toBeNull();
    const g = newGame(2050);
    expect(kardashevIndex(g.stars, [])).toBeCloseTo((Math.log10(2e13) - 6) / 10);
    expect(selectSummary(g).kardashev).toBeCloseTo(0.73, 2);
    const swarm = { id: "dyson_swarm" as const, starId: asSystemId(1), progress: 0.5 };
    const brain = { id: "matrioshka" as const, starId: asSystemId(1), progress: 1 };
    const k1 = kardashevIndex(g.stars, [swarm])!;
    const k2 = kardashevIndex(g.stars, [swarm, brain])!;
    expect(k1).toBeGreaterThan(1.9);
    expect(k2).toBeCloseTo(kardashevIndex(g.stars, [brain])!);
    expect(kardashevIndex(g.stars.slice(1), [{ ...swarm, progress: 0 }])).toBeNull();
  });
});

describe("9. save v3 and selectors", () => {
  it("round-trips through encode/decode by replaying the command log", () => {
    const r = simulate(42, "megastructure");
    const raw = encode(r.g);
    const file = JSON.parse(raw);
    expect([file.version, file.scenarioId, file.ruleset, file.seed]).toEqual([
      3,
      "stellar-diaspora-2",
      "hard-sf",
      42,
    ]);
    expect(file.snapshot).toEqual({
      cycle: r.g.cycle,
      year: r.g.year,
      rng: r.g.rng,
      hash: stateHash(r.g),
    });
    const report = decodeWithReport(raw);
    expect(report.state).toEqual(r.g);
    expect(report.commands).toBe(r.g.commands.length);
    const mid = reduce(reduce(newGame(9), { kind: "hold", cardId: newGame(9).hand[0]!.id }), {
      kind: "advance",
    });
    expect(decode(encode(mid))).toEqual(mid);
  });

  it("rejects tampering, oversize, legacy, foreign and malformed saves", () => {
    const r = simulate(17, "diaspora");
    const file = JSON.parse(encode(r.g));
    const bad = (patch: (f: typeof file) => unknown) => () =>
      decode(JSON.stringify(patch(structuredClone(file))));
    expect(bad((f) => ({ ...f, snapshot: { ...f.snapshot, hash: "00000000" } }))).toThrow(
      SAVE_ERRORS.mismatch,
    );
    expect(
      bad((f) => ({ ...f, snapshot: { ...f.snapshot, cycle: f.snapshot.cycle + 1 } })),
    ).toThrow(SAVE_ERRORS.mismatch);
    expect(bad((f) => ({ ...f, commands: f.commands.slice(0, -1) }))).toThrow(SAVE_ERRORS.mismatch);
    expect(
      bad((f) => ({
        ...f,
        commands: [{ kind: "launch", cardIds: [999999], target: 1 }, ...f.commands],
      })),
    ).toThrow(SAVE_ERRORS.invalidCommand);
    expect(bad((f) => ({ ...f, commands: [{ kind: "eval", code: "1" }] }))).toThrow(
      SAVE_ERRORS.invalidCommand,
    );
    expect(bad((f) => ({ ...f, version: 2 }))).toThrow(SAVE_ERRORS.legacy);
    expect(bad((f) => ({ version: 1, commands: f.commands, seed: 1 }))).toThrow(SAVE_ERRORS.legacy);
    expect(bad(() => ({ version: 0, log: [] }))).toThrow(SAVE_ERRORS.legacy);
    expect(bad((f) => ({ ...f, scenarioId: "earthless-humanity" }))).toThrow(SAVE_ERRORS.scenario);
    expect(bad((f) => ({ ...f, seed: -1 }))).toThrow(SAVE_ERRORS.corrupt);
    expect(bad((f) => ({ ...f, snapshot: { ...f.snapshot, rng: [1, 2, 3] } }))).toThrow(
      SAVE_ERRORS.corrupt,
    );
    expect(bad(() => [1, 2, 3])).toThrow(SAVE_ERRORS.corrupt);
    expect(() => decode("{not json")).toThrow(SAVE_ERRORS.corrupt);
    expect(() => decode("x".repeat(MAX_SAVE_BYTES + 1))).toThrow(SAVE_ERRORS.tooLarge);
    expect(() =>
      decode(JSON.stringify({ ...file, pad: "あ".repeat(MAX_SAVE_BYTES / 3 + 10) })),
    ).toThrow(SAVE_ERRORS.tooLarge);
    const polluted = JSON.stringify({ ...file }).replace(
      '"version":3',
      '"__proto__":{"polluted":true},"version":3',
    );
    expect(decode(polluted)).toEqual(r.g);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("projects the summary, featured targets and star knowledge without leaking truth", () => {
    let g = newGame(2050);
    const sum = selectSummary(g);
    expect(sum).toEqual(
      expect.objectContaining({
        year: 2050,
        deadlineYear: 3250,
        yearsRemaining: 1200,
        cycle: 1,
        activeExpeditions: 0,
        maxExpeditions: 2,
        maxShipCards: 3,
        settledOffEarth: 0,
        civilizationsCount: 0,
        evolvedReceived: 0,
        nextEvent: null,
      }),
    );
    expect(sum.routeProgress).toHaveLength(4);
    const featured = selectFeaturedTargets(g);
    expect(featured.map((f) => f.id)).toEqual(g.featuredTargets);
    for (const f of featured) {
      expect(f.hypotheses.reduce((a, h) => a + h.probability, 0)).toBe(100);
      expect([f.reqConfirmed, f.hazard, f.reachable, f.activeExpedition]).toEqual([
        false,
        null,
        true,
        null,
      ]);
    }
    const view = selectStarView(g, 3)!;
    expect([view.truth, view.hazard, view.rewardPool, view.habitable]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(view.commDelay).toBeCloseTo(solDistance(g.stars[3]!) + 2);
    expect(selectStarView(g, 999)).toBeNull();

    const ids = g.hand.slice(0, 2).map((c) => c.id);
    const preview = selectExpeditionPreview(g, ids, 3);
    g = reduce(g, { kind: "launch", cardIds: ids, target: 3 });
    const exp = g.expeditions[0]!;
    expect([preview.beta, preview.arrivalYear, preview.reportYear, preview.properYears]).toEqual([
      exp.beta,
      exp.arrival,
      exp.report,
      exp.properYears,
    ]);
    expect(preview.launchReason).toBe("");
    expect(preview.successChance).toBeGreaterThanOrEqual(0);
    expect(preview.successChance).toBeLessThanOrEqual(100);
    expect(preview.matchStatus).not.toBe("ready");
    expect(selectExpeditionPreview(g, [], null).launchReason).toBe(ja.errors.selectTarget);
    expect(selectStarView(g, 3)!.expeditions).toHaveLength(1);
    expect(selectSummary(g).nextEvent).toEqual(
      expect.objectContaining({ kind: "arrival", starId: 3 }),
    );
    const late = structuredClone(g);
    late.year = asYear(3200);
    expect(selectExpeditionPreview(late, [late.hand[0]!.id], 40).pastDeadline).toBe(true);
  });

  it("filters true-time events from the chronicle until the voyage ends", () => {
    const r = simulate(2050, "transcendence");
    const done = selectChronicle(r.g);
    expect(done.history.some((h) => h.trueEvent)).toBe(true);
    expect(done.civilizations.length).toBe(r.g.civilizations.length);
    expect(done.farthestLy).toBeGreaterThan(4);
    let g = newGame(2050);
    g = reduce(g, { kind: "launch", cardIds: [g.hand[0]!.id], target: 1 });
    g = until(g, (x) => x.expeditions[0]!.arrived);
    const playing = selectChronicle(g);
    expect(g.history.some((h) => h.trueEvent)).toBe(true);
    expect(playing.history.some((h) => h.trueEvent)).toBe(false);
    expect(playing.growth[0]).toEqual({ year: 2050, count: 1 });
    expect(selectStarView(r.g, 1)!.truth).not.toBeNull();
  });
});

describe("10. review regressions: causality, decisions and integrity", () => {
  /** Interferometer complete and known on Earth: transcendence then needs only evolved cards. */
  function observatory(g: GameState): void {
    g.megastructures.push({
      id: "interferometer",
      starId: asSystemId(1),
      progress: 1,
      completed: true,
      startedYear: asYear(2100),
      completedYear: asYear(2200),
      knownProgress: 1,
    });
  }
  const retime = (g: GameState, kind: ScheduledEventKind, at: number) => {
    g.queue = g.queue.map((e) => (e.kind === kind ? { ...e, at: asYear(at) } : e));
  };

  it("resolves every reception due at the deadline before ending, so the second can win", () => {
    const g = newGame(2050);
    observatory(g);
    g.evolvedReceived = 1;
    plantDirect(g, 1, "seed_ai");
    plantDirect(g, 2, "seed_ai");
    retime(g, "evolution", DEADLINE_YEAR);
    g.year = asYear(DEADLINE_YEAR - 10);
    let s = reduce(g, { kind: "advance" });
    // Both transmissions arrive at 3250 CE and are presented together in one beat.
    expect([s.year, s.done, s.pendingGifts.length, s.evolvedReceived]).toEqual([
      DEADLINE_YEAR,
      false,
      2,
      3,
    ]);
    expect(s.cycle).toBe(g.cycle + 1);
    s = reduce(s, { kind: "ackGift", giftId: s.pendingGifts[0]!.id, accept: true });
    expect(s.done).toBe(false);
    const t = step(s, { kind: "ackGift", giftId: s.pendingGifts[0]!.id, accept: false });
    expect([t.g.done, t.g.won, t.g.victoryRoute]).toEqual([true, true, "transcendence"]);
    expect(t.events.at(-1)).toEqual({
      kind: "game_ended",
      year: DEADLINE_YEAR,
      won: true,
      route: "transcendence",
    });
  });

  it("never splits same-timestamp decisions into extra zero-time hand refreshes", () => {
    let g = newGame(2050);
    plantDirect(g, 1, "seed_ai");
    plantDirect(g, 2, "fusion_thruster");
    retime(g, "evolution", 2100);
    const cycle = g.cycle;
    g = reduce(g, { kind: "advance" });
    g = reduce(g, { kind: "advance" });
    expect([g.year, g.pendingGifts.length, g.cycle]).toEqual([2100, 2, cycle + 2]);
    g = reduce(g, { kind: "ackGift", giftId: g.pendingGifts[0]!.id, accept: true });
    g = reduce(g, { kind: "ackGift", giftId: g.pendingGifts[0]!.id, accept: true });
    const next = reduce(g, { kind: "advance" });
    expect(next.year).toBeGreaterThan(2100);
  });

  it("lets the player acknowledge a winning transmission before the voyage ends", () => {
    const g = newGame(2050);
    observatory(g);
    g.evolvedReceived = 2;
    plantDirect(g, 1, "seed_ai");
    let s = until(g, (x) => x.pendingGifts.length > 0);
    expect([s.done, checkVictory(s)]).toEqual([false, "transcendence"]);
    const gift = s.pendingGifts[0]!;
    const t = reduceTransition(s, { kind: "ackGift", giftId: gift.id, accept: true });
    expect(t.ok).toBe(true);
    s = t.ok ? t.state : s;
    expect([s.done, s.won, s.victoryRoute, s.pendingGifts.length]).toEqual([
      true,
      true,
      "transcendence",
      0,
    ]);
    expect(s.discard.at(-1)!.key).toBe(gift.cardKey);
  });

  it("delays a replicator landing at distance d until its light-speed signal reaches Earth", () => {
    let g = newGame(2050);
    plantDirect(g, 1, "seed_ai");
    const target = g.stars.find((s) => s.id > 1 && solDistance(s) > 10)!;
    const d = solDistance(target);
    const landing = 2100;
    schedule(g, {
      kind: "auto_seed",
      at: landing,
      starId: target.id,
      fromStar: asSystemId(1),
      civId: asCivId(1),
    });
    expect(selectSummary(g).nextEvent).toBeNull();
    const visible = (x: GameState) =>
      selectChronicle(x).history.filter((h) => h.text.includes(target.name));
    g = reduce(g, { kind: "advance" });
    g = reduce(g, { kind: "advance" });
    // True local fact at 2100 CE, but Earth has heard nothing yet.
    expect([g.year, g.stars[target.id]!.civId, g.stars[target.id]!.autoSeeded]).toEqual([
      landing,
      1,
      true,
    ]);
    expect(g.history.some((h) => h.trueEvent && h.text.includes(target.name))).toBe(true);
    expect(visible(g)).toEqual([]);
    const hidden = selectStarView(g, target.id)!;
    expect([hidden.status, hidden.civilization, hidden.tags, hidden.selfSustaining]).toEqual([
      "unexplored",
      null,
      [],
      false,
    ]);
    expect([hidden.scanLevel, hidden.lastReceived]).toEqual([0, 2050]);
    expect(selectSummary(g).settledOffEarth).toBe(1);
    expect(selectChronicle(g).civilizations[0]!.autonomyCount).toBe(0);
    expect(selectChronicle(g).civilizations[0]!.systems.map((x) => x.id)).toEqual([1]);
    expect(selectSummary(g).nextEvent).toBeNull();
    // The signal arrives landing + commDelay later and stops the clock there.
    const t = step(g, { kind: "advance" });
    g = t.g;
    expect(g.year).toBeCloseTo(landing + commDelay(d, g.research.comms));
    expect(t.events.map((e) => e.kind)).toContain("intel_received");
    const known = selectStarView(g, target.id)!;
    expect([known.status, known.scanLevel, known.selfSustaining, known.autoSeeded]).toEqual([
      "settled",
      2,
      true,
      true,
    ]);
    expect(known.lastReceived).toBe(g.year);
    expect(known.civilization!.autonomyCount).toBe(1);
    expect(visible(g)).toHaveLength(1);
    expect(visible(g)[0]!.text).toContain("現地2100年");
    expect(selectSummary(g).settledOffEarth).toBe(2);
    expect(g.growth.at(-1)).toEqual({ year: g.year, count: 3 });
  });

  it("reports construction steps to Earth only after the one-way light delay", () => {
    let g = newGame(2050);
    plantDirect(g, 1, "centrifuge_ring");
    plantDirect(g, 1, "construction_bots");
    const rec = () => g.megastructures.find((m) => m.id === "oneill")!;
    // Groundbreaking was decided on Earth (planting), so it is known at once.
    expect([rec().progress, rec().knownProgress]).toEqual([0, 0]);
    retime(g, "mega_step", g.year + 20);
    g = reduce(g, { kind: "advance" });
    expect([g.year, rec().progress, rec().knownProgress]).toEqual([2075, 0.5, 0]);
    const mid = selectMegastructures(g, 1).find((m) => m.id === "oneill")!;
    expect([mid.status, mid.records[0]!.progress]).toEqual(["in-progress", 0]);
    expect(selectStarView(g, 1)!.megastructures[0]!.progress).toBe(0);
    expect(selectVisibleMegastructures(g).map((m) => [m.id, m.progress])).toEqual([["oneill", 0]]);
    expect(selectChronicle(g).history.some((h) => h.text.includes("50%"))).toBe(false);
    g = reduce(g, { kind: "advance" });
    expect(g.year).toBeCloseTo(2070 + commDelay(solDistance(g.stars[1]!), 0));
    expect(rec().knownProgress).toBe(0.5);
    expect(selectMegastructures(g, 1).find((m) => m.id === "oneill")!.records[0]!.progress).toBe(
      0.5,
    );
    expect(selectChronicle(g).history.at(-1)!.text).toContain("50%");
  });

  it("counts overtakes on Earth only once the overtaking ship's report is received", () => {
    let g = newGame(2050);
    g.research.hull = 2; // a free slot keeps every jump at most 25 years
    const far = g.stars.find((s) => s.id > 10 && solDistance(s) > 26 && solDistance(s) < 40)!;
    setTruth(g, far.id, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const slow = [give(g, "cryo_ark"), give(g, "autonomous_foundry"), give(g, "hazard_shield")];
    g = reduce(g, { kind: "launch", cardIds: slow.map((c) => c.id), target: far.id });
    g = reduce(g, { kind: "advance" });
    const fast = [give(g, "antimatter_drive"), give(g, "laser_sail")];
    g = reduce(g, { kind: "launch", cardIds: fast.map((c) => c.id), target: far.id });
    const b = () => g.expeditions[1]!;
    for (let i = 0; i < 80 && !b().arrived; i++) g = reduce(g, { kind: "advance" });
    expect([b().arrived, b().reported, b().overtook, g.overtakes]).toEqual([true, false, true, 1]);
    expect([selectChronicle(g).overtakes, selectSummary(g).overtakes]).toEqual([0, 0]);
    expect(selectChronicle(g).activeExpeditions.every((e) => !e.overtook)).toBe(true);
    g = until(g, (x) => x.expeditions[1]!.reported);
    expect([selectChronicle(g).overtakes, selectSummary(g).overtakes]).toEqual([1, 1]);
  });

  it("projects identical star views for identical knowledge whatever the hidden truth", () => {
    let g = newGame(2050);
    const optics = give(g, "survey_optics");
    g = reduce(g, { kind: "observe", cardId: optics.id, target: 4 });
    const h = structuredClone(g);
    for (const id of [3, 4]) {
      const t = g.stars[id]!.truth;
      setTruth(h, id, {
        phenomenon: PHENOMENA.find((p) => p !== t.phenomenon)!,
        hazard: t.hazard === "flare" ? "debris" : "flare",
        hazardLevel: 3 - t.hazardLevel,
        req: { industry: 9, science: 0, habitat: 7 },
        richness: 4 - t.richness,
        habitable: !t.habitable,
        rewardPool: ["nanoforge", "archive_vault", "quantum_core"],
      });
    }
    // A replicator colony whose signal has not arrived is part of the hidden truth too.
    Object.assign(h.stars[3]!, {
      civId: asCivId(1),
      archetype: "ai",
      selfSustaining: true,
      autoSeeded: true,
      tags: ["automation"],
    });
    for (const id of [3, 4]) {
      expect(selectStarView(h, id)).toEqual(selectStarView(g, id));
      expect(selectStarView(h, id)).not.toHaveProperty("star");
    }
    expect(selectFeaturedTargets(h)).toEqual(selectFeaturedTargets(g));
    const ids = g.hand.slice(0, 2).map((c) => c.id);
    expect(selectExpeditionPreview(h, ids, 3)).toEqual(selectExpeditionPreview(g, ids, 3));
  });

  it("never counts a same-year launch as overtaking and salvages any overtaken ship", () => {
    const g = newGame(2050);
    setTruth(g, 3, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const slow = [give(g, "cryo_ark"), give(g, "autonomous_foundry"), give(g, "hazard_shield")];
    const s = reduce(g, { kind: "launch", cardIds: slow.map((c) => c.id), target: 3 });
    const fast = [give(s, "antimatter_drive"), give(s, "laser_sail")];
    const same = reduceTransition(s, {
      kind: "launch",
      cardIds: fast.map((c) => c.id),
      target: 3,
    });
    expect(same.ok ? "" : same.reason).toBe(ja.errors.alreadyReserved);
    expect(
      selectExpeditionPreview(
        s,
        fast.map((c) => c.id),
        3,
      ).overtakes,
    ).toBe(false);
    // Overtaken ships salvage whether or not Earth planted from the faster ship's report.
    for (const plant of [false, true]) {
      let x = reduce(s, { kind: "advance" });
      const later = [give(x, "antimatter_drive"), give(x, "laser_sail")];
      x = reduce(x, { kind: "launch", cardIds: later.map((c) => c.id), target: 3 });
      x = until(x, (y) => y.pendingOutcomes.length > 0);
      const o = x.pendingOutcomes[0]!;
      expect([o.expeditionId, o.outcome, x.expeditions[0]!.overtaken]).toEqual([
        x.expeditions[1]!.id,
        "success",
        true,
      ]);
      x = reduce(
        x,
        plant
          ? {
              kind: "resolveOutcome",
              outcomeId: o.id,
              rewardIndex: 0,
              plantCardId: o.plantableCards[0]!.id,
            }
          : { kind: "resolveOutcome", outcomeId: o.id, rewardIndex: 0 },
      );
      expect(x.stars[3]!.civId !== null).toBe(plant);
      x = until(x, (y) => y.pendingOutcomes.length > 0);
      const salvage = x.pendingOutcomes[0]!;
      expect([salvage.expeditionId, salvage.outcome, salvage.canPlant]).toEqual([
        x.expeditions[0]!.id,
        "partial",
        false,
      ]);
    }
  });

  it("shows 100% exactly when a route is won and requires autonomy for the replicator route", () => {
    const g = newGame(2050);
    const rec = (id: MegastructureId, progress: number, known = progress): MegastructureRecord => ({
      id,
      starId: asSystemId(1),
      progress,
      completed: progress === 1,
      startedYear: asYear(2200),
      knownProgress: known,
    });
    const mega = () => routeProgress(g).find((r) => r.route === "megastructure")!;
    g.megastructures = [rec("oneill", 1), rec("dyson_swarm", 0.5)];
    expect([checkVictory(g), mega().complete, mega().ratio]).toEqual(["megastructure", true, 1]);
    expect(mega().metrics.map((m) => [m.current, m.met])).toEqual([
      [2, true],
      [1, true],
    ]);
    g.megastructures = [rec("oneill", 1), rec("dyson_swarm", 0.1)];
    expect([checkVictory(g), mega().ratio < 1]).toEqual([null, true]);
    // Truth alone does not win: Earth must have received the completion signals.
    g.megastructures = [rec("oneill", 1, 0.5), rec("ringworld", 1, 0.5)];
    expect([checkVictory(g), mega().ratio < 1]).toEqual([null, true]);
    g.megastructures = [rec("oneill", 1), rec("ringworld", 1)];
    expect([checkVictory(g), mega().ratio]).toEqual(["megastructure", 1]);
  });

  it("keeps the displayed scan probabilities calibrated and never certain by elimination", () => {
    const N = 6000;
    let top0 = 0;
    let top1 = 0;
    const survivors = new Map<string, number>();
    // Pattern: level-0 ranks of the 75% and 25% options → [times 25% option was true, total].
    const pattern = new Map<string, [number, number]>();
    for (let i = 0; i < N; i++) {
      const truth = { phenomenon: PHENOMENA[i % PHENOMENA.length]! };
      const l0 = buildHypotheses(truth, 0, seedRng(i + 1));
      const l1 = buildHypotheses(truth, 1, l0.rng, l0.hypotheses);
      const rank0 = l0.hypotheses.map((h) => h.phenomenon);
      if (rank0[0] === truth.phenomenon) top0++;
      if (l1.hypotheses[0]!.phenomenon === truth.phenomenon) top1++;
      const decoys = rank0.filter((p) => p !== truth.phenomenon);
      const kept = l1.hypotheses.find((h) => h.phenomenon !== truth.phenomenon)!.phenomenon;
      expect(decoys).toContain(kept);
      const keyDecoy = decoys.indexOf(kept) === 0 ? "first" : "second";
      survivors.set(keyDecoy, (survivors.get(keyDecoy) ?? 0) + 1);
      const key = l1.hypotheses.map((h) => rank0.indexOf(h.phenomenon)).join(">");
      const [hit, total] = pattern.get(key) ?? [0, 0];
      pattern.set(key, [
        hit + (l1.hypotheses[1]!.phenomenon === truth.phenomenon ? 1 : 0),
        total + 1,
      ]);
    }
    expect(top0 / N).toBeCloseTo(0.5, 1);
    expect(top1 / N).toBeCloseTo(0.75, 1);
    expect(Math.abs(top1 / N - 0.75)).toBeLessThan(0.025);
    // Either earlier decoy survives about half the time.
    expect(Math.abs(survivors.get("first")! / N - 0.5)).toBeLessThan(0.03);
    // No combination of what was shown lets the player deduce the 25% option for certain.
    expect(pattern.size).toBe(6);
    for (const [hit, total] of pattern.values()) {
      expect(total).toBeGreaterThan(200);
      expect(hit / total).toBeGreaterThan(0.05);
      expect(hit / total).toBeLessThan(0.95);
    }
  });

  it("keeps the confirmed requirement in the inspector after settlement", () => {
    let g = newGame(2050);
    setTruth(g, 1, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const ship = [give(g, "seed_ai"), give(g, "survey_optics")];
    g = reduce(g, { kind: "launch", cardIds: ship.map((c) => c.id), target: 1 });
    g = until(g, (x) => x.pendingOutcomes.length > 0);
    const o = g.pendingOutcomes[0]!;
    g = reduce(g, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: ship[0]!.id,
    });
    setTruth(g, 1, { req: { industry: 2, science: 3, habitat: 1 } });
    const view = selectStarView(g, 1)!;
    expect([view.status, view.estimatedReq, view.reqConfirmed, view.reqRange]).toEqual([
      "settled",
      { industry: 2, science: 3, habitat: 1 },
      true,
      null,
    ]);
    // Follow-up ships still get the revisit shortcut in the builder.
    const preview = selectExpeditionPreview(g, [g.hand[0]!.id], 1);
    expect([preview.revisit, preview.successChance]).toEqual([true, 100]);
    // Unconfirmed systems expose bounds that always contain the true requirement.
    for (const s of newGame(42).stars.slice(1)) {
      const r = selectStarView(newGame(42), s.id)!.reqRange!;
      for (const k of ["industry", "science", "habitat"] as const) {
        expect(s.truth.req[k]).toBeGreaterThanOrEqual(r.min[k]);
        expect(s.truth.req[k]).toBeLessThanOrEqual(r.max[k]);
      }
    }
  });

  it("stores the exact send year of an evolved transmission and logs both years", () => {
    let g = newGame(2050);
    plantDirect(g, 1, "seed_ai");
    const evo = g.queue.find((e) => e.kind === "evolution")!;
    expect(evo.sentYear).toBeDefined();
    expect(evo.at - evo.sentYear!).toBeCloseTo(commDelay(solDistance(g.stars[1]!), 0));
    expect(evo.sentYear! - g.year).toBeGreaterThanOrEqual(170);
    g = until(g, (x) => x.pendingGifts.length > 0);
    const gift = g.pendingGifts[0]!;
    expect([gift.sentYear, gift.receivedYear]).toEqual([evo.sentYear, evo.at]);
    for (const accept of [true, false]) {
      const s = reduce(g, { kind: "ackGift", giftId: gift.id, accept });
      const line = selectChronicle(s).history.at(-1)!.text;
      expect(line).toContain("送信" + Math.floor(gift.sentYear) + "年");
      expect(line).toContain("受信" + Math.floor(gift.receivedYear) + "年");
    }
  });

  it("folds hold toggles in the command log and hashes the history", () => {
    let g = newGame(2050);
    const [a, b, c] = g.hand;
    for (let i = 0; i < 50; i++) g = reduce(g, { kind: "hold", cardId: a!.id });
    expect([g.commands, g.heldIds]).toEqual([[], []]);
    g = reduce(g, { kind: "hold", cardId: a!.id });
    g = reduce(g, { kind: "hold", cardId: b!.id });
    g = reduce(g, { kind: "hold", cardId: a!.id });
    expect([g.commands, g.heldIds]).toEqual([[{ kind: "hold", cardId: a!.id }], [a!.id]]);
    // A run that releases a card held before the run folds into one releasing hold.
    g = reduce(g, { kind: "launch", cardIds: [c!.id], target: 1 });
    g = reduce(g, { kind: "hold", cardId: b!.id });
    g = reduce(g, { kind: "hold", cardId: b!.id });
    expect(g.heldIds).toEqual([]);
    expect(g.commands.at(-1)).toEqual({ kind: "hold", cardId: a!.id });
    let replay = newGame(2050);
    for (const cmd of g.commands) replay = reduce(replay, cmd);
    expect(replay).toEqual(g);
    expect(decode(encode(g))).toEqual(g);
    // The hash covers the log itself, and replay must reproduce the stored log exactly.
    expect(stateHash({ ...g, commands: [...g.commands, { kind: "advance" }] })).not.toBe(
      stateHash(g),
    );
    const file = JSON.parse(encode(g));
    file.commands.push({ kind: "hold", cardId: b!.id }, { kind: "hold", cardId: b!.id });
    expect(() => decode(JSON.stringify(file))).toThrow(SAVE_ERRORS.mismatch);
  });

  it("refuses to produce a save that loading would reject", () => {
    const g = newGame(2050);
    expect(encodeForSave(g)).toBe(encode(g));
    const long = structuredClone(g);
    long.commands = Array.from({ length: MAX_COMMANDS + 1 }, () => ({ kind: "advance" as const }));
    expect(() => encodeForSave(long)).toThrow(SAVE_ERRORS.tooManyCommands);
    const big = structuredClone(g);
    big.commands = Array.from({ length: 5000 }, () => ({
      kind: "launch" as const,
      cardIds: [1e9, 1e9 + 1, 1e9 + 2, 1e9 + 3, 1e9 + 4, 1e9 + 5, 1e9 + 6, 1e9 + 7],
      target: 40,
    }));
    expect(encode(big).length).toBeGreaterThan(MAX_SAVE_BYTES);
    expect(() => encodeForSave(big)).toThrow(SAVE_ERRORS.tooLarge);
  });

  it("describes one host per megastructure card in the codex", () => {
    const g = newGame(2050);
    plantDirect(g, 1, "centrifuge_ring");
    plantDirect(g, 1, "construction_bots");
    plantDirect(g, 2, "solar_collector");
    const oneill = g.megastructures.find((m) => m.id === "oneill")!;
    Object.assign(oneill, {
      progress: 1,
      completed: true,
      completedYear: asYear(2160),
      knownProgress: 1,
    });
    for (const sel of [undefined, 1, 2]) {
      const v = selectMegastructures(g, sel).find((m) => m.id === "oneill")!;
      expect([v.status, v.focusStar?.id, v.records[0]!.starId]).toEqual(["completed", 1, 1]);
      expect(v.groups.every((x) => x.satisfied)).toBe(true);
    }
    // A locked tiered recipe on the selected star checks that star's own prerequisite.
    const ring2 = selectMegastructures(g, 2).find((m) => m.id === "ringworld")!;
    expect([ring2.status, ring2.focusStar?.id, ring2.requiresMegaMet]).toEqual([
      "locked",
      2,
      false,
    ]);
    const ring1 = selectMegastructures(g, 1).find((m) => m.id === "ringworld")!;
    expect([ring1.focusStar?.id, ring1.requiresMegaMet]).toEqual([1, true]);
    // A record Earth has not heard of is not shown at all.
    g.megastructures.push({
      id: "dyson_swarm",
      starId: asSystemId(2),
      progress: 0.1,
      completed: false,
      startedYear: asYear(2100),
      knownProgress: null,
    });
    const swarm = selectMegastructures(g, 2).find((m) => m.id === "dyson_swarm")!;
    expect([swarm.status, swarm.records]).toEqual(["locked", []]);
    const net = selectMegastructures(g).find((m) => m.id === "interferometer")!;
    expect([net.networkWide, net.focusStar]).toEqual([true, null]);
  });

  it("samples growth when a colony is founded and plans the next stop exactly", () => {
    let g = newGame(2050);
    expect(selectSummary(g).nextPlanYear).toBe(2075);
    setTruth(g, 1, { req: ZERO, hazard: "none", hazardLevel: 0 });
    const ship = [give(g, "seed_ai"), give(g, "survey_optics")];
    g = reduce(g, { kind: "launch", cardIds: ship.map((c) => c.id), target: 1 });
    g = until(g, (x) => x.pendingOutcomes.length > 0);
    const o = g.pendingOutcomes[0]!;
    g = reduce(g, {
      kind: "resolveOutcome",
      outcomeId: o.id,
      rewardIndex: 0,
      plantCardId: ship[0]!.id,
    });
    expect(g.growth.at(-1)).toEqual({ year: g.year, count: 2 });
    // Every win shows its final Earth-known colony count on the chart.
    for (const strategy of ROUTE_STRATEGIES) {
      const r = simulate(2050, strategy);
      expect(r.g.growth.at(-1)).toEqual({ year: r.g.year, count: knownSettledCount(r.g) });
    }
    // The planned stop is exact unless an unannounced transmission interrupts it.
    const r = simulate(42, "replicator");
    let x = newGame(42);
    let checked = 0;
    for (const cmd of r.g.commands) {
      if (cmd.kind === "advance") {
        const planned = selectSummary(x).nextPlanYear;
        expect(planned).toBe(plannedAdvanceYear(x));
        const t = step(x, cmd);
        const surprise = t.events.some(
          (e) => e.kind === "evolution_received" || e.kind === "intel_received",
        );
        expect(t.g.year).toBeLessThanOrEqual(planned);
        if (!surprise) {
          expect(t.g.year).toBe(planned);
          checked++;
        }
        x = t.g;
      } else x = reduce(x, cmd);
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("compares the observation-first and early-launch openings (DESIGN.md §11)", () => {
    let partials = { observe_first: 0, early_launch: 0 };
    let reports = { observe_first: 0, early_launch: 0 };
    for (const seed of [2050, 42, 17]) {
      const [obs, early] = OPENING_STRATEGIES.map((st) => simulate(seed, st));
      expect([obs!.g.done, early!.g.done]).toEqual([true, true]);
      expect(obs!.openingObservations).toBeGreaterThan(0);
      expect([early!.openingObservations, early!.firstLaunch]).toEqual([0, START_YEAR]);
      expect(obs!.firstLaunch!).toBeGreaterThan(early!.firstLaunch!);
      for (const r of [obs!, early!]) {
        const k = r.strategy as keyof typeof partials;
        partials = { ...partials, [k]: partials[k] + r.partials };
        reports = { ...reports, [k]: reports[k] + r.partials + r.successes };
      }
    }
    expect(partials.early_launch / reports.early_launch).toBeGreaterThan(
      partials.observe_first / reports.observe_first,
    );
  });
});
