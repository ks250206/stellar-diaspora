import { describe, expect, it } from "vitest";
import { discoveryStories } from "../src/content/events.ts";
import { ja } from "../src/content/ja.ts";
import {
  selectChronicle,
  selectMegastructures,
  selectStarView,
  selectSummary,
} from "../src/application/selectors.ts";
import {
  asCardInstanceId,
  asCivId,
  asSystemId,
  asYear,
  AUTO_LAUNCH_BUDGET,
  buyReason,
  commDelay,
  compareEvents,
  distance,
  earthlessGoals,
  emptySite,
  flight,
  goals,
  independent,
  isCompatible,
  kardashevIndex,
  limits,
  newGame,
  nextUint32,
  playReason,
  policyReason,
  PROPULSIONS,
  reduce,
  reduceTransition,
  seedRng,
  selectInterstellarPropulsion,
  stages,
  win,
  type CardInstance,
  type CardKey,
  type Cmd,
  type DomainEvent,
  type GameState,
  type HullId,
  type PolicyMode,
  type PropulsionId,
  type RngState,
  type ScheduledEventKind,
  type Site,
} from "../src/domain/game.ts";
import { schedule } from "../src/domain/simulation/kernel.ts";
import { decode, decodeWithReport, encode } from "../src/persistence/save.ts";
import { simulate, STRATEGIES } from "./bot.ts";

// ---------------------------------------------------------------------------
// Helpers: tests build scenarios by editing a fresh state, then drive it only
// through the public reducer.
// ---------------------------------------------------------------------------

function give(g: GameState, key: CardKey): CardInstance {
  const c = { id: asCardInstanceId(++g.serial), key };
  g.hand.push(c);
  return c;
}

function sync(g: GameState, id: number): void {
  g.stars[id]!.known = structuredClone(g.stars[id]!.site);
}

function settle(g: GameState, id: number, patch: Partial<Site> = {}): void {
  Object.assign(g.stars[id]!.site, {
    survey: true,
    observed: true,
    hab: true,
    research: 1,
    ...patch,
  });
  sync(g, id);
}

function learn(g: GameState, ...tech: Site["tech"]): void {
  g.stars[g.command]!.site.tech.push(...tech);
  sync(g, g.command);
}

function step(g: GameState, cmd: Cmd): { g: GameState; events: readonly DomainEvent[] } {
  const t = reduceTransition(g, cmd);
  if (!t.ok) throw Error(t.reason);
  return { g: t.state, events: t.events };
}

function end(g: GameState, n = 1): GameState {
  for (let i = 0; i < n; i++) g = reduce(g, { kind: "end" });
  return g;
}

/** Ends turns until `done(g)` holds, collecting every domain event. */
function until(
  g: GameState,
  done: (g: GameState) => boolean,
  events: DomainEvent[] = [],
  limit = 30,
): GameState {
  for (let i = 0; i < limit && !done(g); i++) {
    const t = step(g, { kind: "end" });
    events.push(...t.events);
    g = t.g;
  }
  expect(done(g)).toBe(true);
  return g;
}

const zones = (g: GameState) => [
  ...g.hand,
  ...g.deck,
  ...g.discard,
  ...g.played,
  ...g.retired,
  ...g.permanent,
  ...g.transit,
];

/** Collects invariant violations in plain code (one assertion per transition). */
function invariantViolations(g: GameState, events: readonly DomainEvent[]): string[] {
  const bad: string[] = [];
  const cards = zones(g);
  if (new Set(cards.map((c) => c.id)).size !== cards.length) bad.push("card in two zones");
  if (new Set(g.reserved).size !== g.reserved.length) bad.push("duplicate reservation");
  for (const s of g.stars) {
    const p = s.site;
    if (p.i < 0 || p.s < 0) bad.push("negative stock at " + s.id);
    if (p.policies.length > p.policyCapacity) bad.push("policy overflow at " + s.id);
    if (p.swarm < 0 || p.swarm > 1) bad.push("swarm out of range at " + s.id);
  }
  g.queue.forEach((e, i) => {
    if (e.at < g.year) bad.push("event in the past");
    if (i && compareEvents(g.queue[i - 1]!, e) >= 0) bad.push("queue out of order");
    if (e.kind === "arrival" && !(e.beta! > 0 && e.beta! < 1)) bad.push("beta out of range");
  });
  if (!g.lineages.every((l) => l.parent < l.id)) bad.push("lineage cycle");
  if (g.buys > 2) bad.push("buy limit");
  const auto = events.filter((e) => e.kind === "mission_launched" && e.auto).length;
  if (auto > AUTO_LAUNCH_BUDGET) bad.push("automation budget exceeded");
  return bad;
}

function assertRefusalsImmutable(g: GameState): void {
  const before = structuredClone(g);
  const bad: Cmd[] = [
    { kind: "buy", key: "shuttle" },
    { kind: "play", id: 999_999, target: 0 },
    { kind: "play", id: g.hand[0]?.id ?? 0, target: 999 },
    { kind: "choice", n: 7 },
    { kind: "policy", target: 0, policies: ["warp" as PolicyMode] },
    { kind: "policy", target: 0, policies: ["expand", "expand"] },
    { kind: "command", target: g.command },
    { kind: "retire", id: -1 },
    { kind: "bogus" } as unknown as Cmd,
  ];
  for (const cmd of bad) expect(reduceTransition(g, cmd).ok).toBe(false);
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

  it("seeds deterministically and generates a fixed-core 96-star galaxy", () => {
    expect(seedRng(2050)).toEqual(seedRng(2050));
    expect(seedRng(1)).not.toEqual(seedRng(2));
    expect(newGame(7)).toEqual(newGame(7));
    const a = newGame(7);
    const b = newGame(8);
    expect(a.stars).toHaveLength(96);
    expect(a.stars.slice(0, 11).map((s) => [s.en, s.xyz, s.type])).toEqual(
      b.stars.slice(0, 11).map((s) => [s.en, s.xyz, s.type]),
    );
    expect(a.stars.slice(11).map((s) => s.xyz)).not.toEqual(b.stars.slice(11).map((s) => s.xyz));
    expect(distance(a.stars[0]!, a.stars[1]!)).toBeCloseTo(4.37, 1);
    for (const s of a.stars.slice(11)) {
      const d = distance(a.stars[0]!, s);
      expect(d).toBeGreaterThanOrEqual(12);
      expect(d).toBeLessThanOrEqual(77);
    }
    expect(stages(a.stars[0]!.site)).toBe(ja.stages.selfSustaining);
    expect(stages(a.stars[5]!.site)).toBe(ja.stages.unknown);
    expect(a.version).toBe(2);
    expect(a.rng).toHaveLength(4);
  });
});

describe("2. command refusals and card-zone ownership", () => {
  it("refuses invalid commands without mutating state and keeps every invariant over 10 seeds", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const result = simulate(seed, STRATEGIES[seed % STRATEGIES.length]!).g;
      let g = newGame(seed);
      for (const [i, cmd] of result.commands.entries()) {
        if (i % 9 === 0) assertRefusalsImmutable(g);
        const t = reduceTransition(g, cmd);
        expect(t.ok).toBe(true);
        if (!t.ok) break;
        const bad = invariantViolations(t.state, t.events);
        if (bad.length) expect({ seed, step: i, bad }).toEqual({ seed, step: i, bad: [] });
        g = t.state;
      }
      expect(g).toEqual(result);
      expect(g.done).toBe(true);
      expect(g.year).toBe(107300);
      expect(reduceTransition(g, { kind: "end" }).ok).toBe(false);
    }
  }, 120_000);

  it("protects stock, hand and budget when a purchase or play is refused", () => {
    const g = newGame();
    const before = structuredClone(g);
    expect(() => reduce(g, { kind: "buy", key: "fusion" })).toThrow(
      ja.errors.insufficientResources,
    );
    expect(() => reduce(g, { kind: "play", id: g.hand[2]!.id, target: 1 })).toThrow(
      ja.errors.needsFusion,
    );
    expect(g).toEqual(before);
    expect(g.deck.length + g.hand.length).toBe(10);
    expect(buyReason(g, "shuttle")).toBe(ja.errors.notInMarket);
  });
});

describe("3. local industry never teleports", () => {
  it("queues a remote build until the target's own materials exist", () => {
    let g = newGame();
    learn(g, "fusion");
    settle(g, 1, { i: 0 });
    const card = give(g, "factory");
    const earth = g.stars[0]!.site.i;
    g = step(g, { kind: "play", id: card.id, target: 1 }).g;
    const order = g.queue.find((e) => e.kind === "order")!;
    expect(order.at).toBeCloseTo(2050 + distance(g.stars[0]!, g.stars[1]!) + 2);
    expect(g.transit.map((c) => c.id)).toContain(card.id);
    expect(g.stars[0]!.site.i).toBe(earth);
    g = end(g);
    expect(g.waiting).toHaveLength(1);
    expect(g.stars[1]!.site.factory).toBe(false);
    // Abundant industry at the command post does not help the remote site.
    g.stars[0]!.site.i = 500;
    sync(g, 0);
    g = end(g);
    expect(g.waiting).toHaveLength(1);
    expect(g.stars[1]!.site.factory).toBe(false);
    g.stars[1]!.site.i += 2; // One unit for upkeep, one for construction.
    g = end(g);
    expect(g.stars[1]!.site.factory).toBe(true);
    expect(g.stars[1]!.site.industry).toBe(2);
    expect(g.waiting).toHaveLength(0);
    expect(g.permanent.map((c) => c.id)).toContain(card.id);
  });

  it("refuses builds beyond the local slot limit including outstanding orders", () => {
    const g = newGame();
    settle(g, 1, { i: 0, slots: 7 });
    const a = give(g, "lab");
    const b = give(g, "lab");
    const next = step(g, { kind: "play", id: a.id, target: 1 }).g;
    expect(playReason(next, b, 1)).toBe(ja.errors.slotsFull);
  });
});

describe("4. remote O'Neill cylinder", () => {
  it("sends one ship-speed order (no extra colony) and settles a barren system", () => {
    let g = newGame();
    learn(g, "fusion");
    const id = 5;
    (g.stars[id] as { habitable: boolean }).habitable = false;
    g.stars[id]!.site.survey = true;
    sync(g, id);
    const card = give(g, "habitat");
    expect(playReason(g, card, id)).toBe("");
    g = step(g, { kind: "play", id: card.id, target: id }).g;
    expect(g.queue.filter((e) => e.kind === "arrival")).toHaveLength(0);
    const orders = g.queue.filter((e) => e.kind === "order");
    expect(orders).toHaveLength(1);
    expect(orders[0]!.key).toBe("habitat");
    const d = distance(g.stars[0]!, g.stars[id]!);
    expect(orders[0]!.at).toBeCloseTo(2050 + d / 0.1);
    expect(g.reserved).toEqual([id]);
    expect(g.flights).toHaveLength(1);
    expect(g.flights[0]!.hull).toBe("colony");
    const forecast = g.flights[0]!.report;
    const second = give(g, "habitat");
    expect(playReason(g, second, id)).toBe(ja.errors.alreadyReserved);
    g = until(g, (x) => x.stars[id]!.site.hab);
    const p = g.stars[id]!.site;
    expect(p.artificialHab).toBe(true);
    expect(p.research).toBeGreaterThanOrEqual(1);
    expect(p.industry).toBeGreaterThanOrEqual(1);
    expect(p.civ).toBe(0);
    expect(g.permanent.map((c) => c.id)).toContain(card.id);
    expect(zones(g).filter((c) => c.key === "colony")).toHaveLength(0);
    const report = g.queue.find((e) => e.kind === "notice" && e.from === id && e.key === "habitat");
    if (report) expect(report.at).toBe(forecast);
    g = until(g, (x) => x.stars[id]!.known.hab);
    expect(g.reserved).toEqual([]);
    expect(g.flights).toEqual([]);
    expect(playReason(g, second, id)).toBe(ja.errors.alreadyHasHab);
  });
});

describe("5. remote telescope observations travel at light speed", () => {
  it("marks observed stars locally but reveals them only when the report arrives", () => {
    let g = newGame();
    g.stars[1]!.xyz = [20, 0, 0];
    settle(g, 1, { i: 5, industry: 1 });
    const card = give(g, "scope");
    g = step(g, { kind: "play", id: card.id, target: 1 }).g;
    expect(g.queue.find((e) => e.kind === "order")!.at).toBeCloseTo(2072);
    g = end(g); // 2075: installed at 2072, report due at 2094
    const seen = g.stars.filter((s) => s.id > 1 && s.site.observed);
    expect(seen).toHaveLength(2);
    expect(seen.every((s) => !s.known.observed)).toBe(true);
    const report = g.queue.find((e) => e.kind === "notice" && e.from === 1 && e.observedIds);
    expect([...report!.observedIds!].sort((a, b) => a - b)).toEqual(seen.map((s) => s.id));
    expect(report!.at).toBeCloseTo(2072 + 22);
    g = end(g);
    expect(seen.every((s) => g.stars[s.id]!.known.observed)).toBe(true);
  });

  it("reveals observations immediately when installed at the command post", () => {
    let g = newGame();
    const card = give(g, "scope");
    g = step(g, { kind: "play", id: card.id, target: 0 }).g;
    const seen = g.stars.filter((s) => s.id && s.known.observed);
    expect(seen).toHaveLength(2);
    expect(seen.every((s) => s.site.observed)).toBe(true);
  });
});

describe("6. upkeep and stagnation", () => {
  it("stagnates on shortfall, leaves independence and automation, and recovers when funded", () => {
    let g = newGame();
    learn(g, "fusion");
    settle(g, 1, { i: 1, archive: true, industry: 0 });
    g = end(g);
    expect(g.stars[1]!.site.stagnant).toBe(false);
    expect(g.stars[1]!.site.i).toBe(0);
    const t = step(g, { kind: "end" });
    g = t.g;
    expect(g.stars[1]!.site.stagnant).toBe(true);
    expect(t.events.some((e) => e.kind === "site_stagnated" && e.systemId === 1)).toBe(true);
    expect(independent(g.stars[1]!.site)).toBe(false);
    expect(independent({ ...g.stars[1]!.site, industry: 3 })).toBe(false);
    expect(stages(g.stars[1]!.site)).toBe(ja.stages.stagnant);
    // A stagnant replicator plant does not launch.
    Object.assign(g.stars[1]!.site, { yard: true, factory: true, rep: true, cool: 0 });
    const auto = step(g, { kind: "end" });
    expect(auto.events.some((e) => e.kind === "mission_launched" && e.auto)).toBe(false);
    g = auto.g;
    Object.assign(g.stars[1]!.site, { yard: false, factory: false, rep: false });
    // Recovery path: a colony vessel resupplies a known-stagnant settlement.
    g = until(g, (x) => x.stars[1]!.known.stagnant);
    const colony = give(g, "colony");
    expect(playReason(g, colony, 1)).toBe("");
    g = step(g, { kind: "play", id: colony.id, target: 1 }).g;
    g = until(g, (x) => !x.stars[1]!.site.stagnant);
    expect(g.stars[1]!.site.i).toBeGreaterThan(0);
    expect(g.permanent.map((c) => c.id)).toContain(colony.id);
  });

  it("Earth pays no upkeep; a funded site clears stagnation", () => {
    let g = newGame();
    settle(g, 2, { i: 0, archive: true, industry: 0, stagnant: true });
    g.stars[2]!.site.i = 3;
    g = end(g);
    expect(g.stars[2]!.site.stagnant).toBe(false);
    expect(g.stars[2]!.site.i).toBe(2);
    expect(g.stars[0]!.site.i).toBe(1);
  });
});

describe("7. staged self-replicating probes", () => {
  it("inherits cargo technology, reports exactly at the forecast and builds in three stages", () => {
    let g = newGame();
    learn(g, "fusion", "laser");
    Object.assign(g.stars[0]!.site, { yard: true, factory: true });
    sync(g, 0);
    const id = 2;
    const probe = give(g, "probe");
    expect(playReason(g, probe, id)).toBe("");
    g = step(g, { kind: "play", id: probe.id, target: id }).g;
    const forecast = g.flights[0]!;
    const d = distance(g.stars[0]!, g.stars[id]!);
    expect(forecast.hull).toBe("replicator");
    expect(forecast.arrival).toBeCloseTo(2050 + d / 0.1);
    expect(forecast.report).toBeCloseTo(forecast.arrival + d + 0.25);
    // Reservation exclusivity for settlement-class missions.
    expect(playReason(g, give(g, "probe"), id)).toBe(ja.errors.alreadyReserved);
    g = until(g, (x) => x.stars[id]!.site.survey);
    const p0 = g.stars[id]!.site;
    expect(p0.tech).toEqual(["fusion", "laser"]);
    expect(g.transit.map((c) => c.id)).toContain(probe.id);
    // The survey report (sent with the inherited laser uplink) is received exactly at the forecast.
    g = until(g, (x) => x.stars[id]!.known.survey);
    expect(g.stars[id]!.known.repStage).toBe(0);
    expect(g.stars[id]!.received).toBe(forecast.report);
    expect(g.flights).toEqual([]);

    const seen = new Set<number>();
    while (g.stars[id]!.site.repStage < 3) {
      const t = step(g, { kind: "end" });
      for (const e of t.events) if (e.kind === "replicator_stage") seen.add(e.stage);
      g = t.g;
      const p = g.stars[id]!.site;
      if (p.repStage >= 1) expect(p.factory).toBe(true);
      if (p.repStage >= 2) {
        expect(p.hab && p.archive).toBe(true);
        expect(p.artificialHab).toBe(!g.stars[id]!.habitable);
      }
    }
    expect([...seen].sort()).toEqual([1, 2, 3].filter((s) => seen.has(s)));
    const p = g.stars[id]!.site;
    expect(p.yard && p.rep).toBe(true);
    expect(p.industry).toBe(g.stars[id]!.rich);
    expect(p.nextGeneration).toBe(false);
    expect(g.chain).toBe(false);
    expect(g.permanent.map((c) => c.id)).toContain(probe.id);
    expect(independent(p)).toBe(true);
    g = until(g, (x) => x.flights.length === 0 && x.reserved.length === 0);
  });

  it("parks stage 3 until local industry can fund it", () => {
    let g = newGame();
    learn(g, "fusion");
    Object.assign(g.stars[0]!.site, { yard: true, factory: true });
    sync(g, 0);
    const probe = give(g, "probe");
    g = step(g, { kind: "play", id: probe.id, target: 1 }).g;
    g = until(g, (x) => x.stars[1]!.site.repStage === 2);
    Object.assign(g.stars[1]!.site, { i: 0, industry: 0 });
    g = until(g, (x) => x.waiting.some((e) => e.kind === "build" && e.stage === 3));
    expect(g.stars[1]!.site.rep).toBe(false);
    g.stars[1]!.site.i = 4;
    g = end(g);
    expect(g.stars[1]!.site.rep).toBe(true);
    expect(g.waiting).toHaveLength(0);
  });

  it("forms an automated chain from an independent off-Earth plant within the launch budget", () => {
    let g = newGame();
    settle(g, 1, {
      i: 12,
      archive: true,
      industry: 3,
      factory: true,
      yard: true,
      rep: true,
      repStage: 3,
      tech: ["fusion"],
      policies: ["expand"],
    });
    const t = step(g, { kind: "end" });
    const launches = t.events.filter((e) => e.kind === "mission_launched" && e.auto);
    expect(launches).toHaveLength(1);
    g = t.g;
    const target = launches[0]!.kind === "mission_launched" ? launches[0]!.to : asSystemId(0);
    expect(g.reserved).toContain(target);
    expect(g.stars[1]!.site.i).toBe(12 + 3 - 1 - 3);
    g = until(g, (x) => x.stars[target]!.site.rep);
    expect(g.stars[target]!.site.nextGeneration).toBe(true);
    expect(g.stars[target]!.site.policies).toEqual(["expand"]);
    expect(g.chain).toBe(true);
  });
});

describe("8. propulsion, hulls and overtaking (後発先着)", () => {
  it("enforces the explicit propulsion–hull compatibility matrix", () => {
    const hulls: HullId[] = ["shuttle", "scout", "colony", "replicator"];
    const matrix = Object.fromEntries(
      (Object.keys(PROPULSIONS) as PropulsionId[]).map((p) => [
        p,
        hulls.filter((h) => isCompatible(p, h)),
      ]),
    );
    expect(matrix).toEqual({
      chemical: ["shuttle"],
      fusion: hulls,
      laser_sail: ["shuttle", "scout"],
      antimatter: hulls,
    });
    expect(selectInterstellarPropulsion([], "scout")).toBeNull();
    expect(selectInterstellarPropulsion(["fusion", "laser_sail"], "scout")!.id).toBe("laser_sail");
    expect(selectInterstellarPropulsion(["fusion", "laser_sail"], "colony")!.id).toBe("fusion");
    expect(selectInterstellarPropulsion(["laser_sail"], "replicator")).toBeNull();
    expect(selectInterstellarPropulsion(["fusion", "antimatter"], "replicator")!.id).toBe(
      "antimatter",
    );
    for (const p of Object.values(PROPULSIONS)) {
      expect(p.beta).toBeGreaterThan(0);
      expect(p.beta).toBeLessThan(1);
    }
    expect(flight(10, 0.5).proper).toBeCloseTo(17.32, 2);
    expect(flight(10, 0.5).years + 2).toBeLessThan(flight(10, 0.1).years);
    expect(() => flight(1, 1)).toThrow();
    expect(() => flight(1, 0)).toThrow();
  });

  it("lets a later antimatter scout overtake an earlier fusion scout", () => {
    let g = newGame();
    learn(g, "fusion");
    const id = 10;
    g.stars[id]!.xyz = [40, 0, 0];
    const slow = give(g, "scout");
    g = step(g, { kind: "play", id: slow.id, target: id }).g;
    const fast = give(g, "scout");
    expect(playReason(g, fast, id)).toBe(ja.errors.alreadyReserved);
    const am = give(g, "antimatter");
    g = step(g, { kind: "play", id: am.id, target: 0 }).g;
    expect(playReason(g, fast, id)).toBe("");
    expect(playReason(g, give(g, "probe"), id)).not.toBe("");
    g = step(g, { kind: "play", id: fast.id, target: id }).g;
    expect(g.reserved).toEqual([id]);
    expect(g.flights.map((f) => f.beta)).toEqual([0.1, 0.5]);
    const events: DomainEvent[] = [];
    g = until(g, (x) => x.stars[id]!.site.survey, events);
    expect(events.some((e) => e.kind === "overtake_arrived" && e.to === id && e.beta === 0.5)).toBe(
      true,
    );
    expect(g.overtakes).toBe(1);
    expect(g.history.some((h) => h.text.includes("後発先着"))).toBe(true);
    expect(g.permanent.map((c) => c.id)).toContain(fast.id);
    g = until(g, (x) => !x.queue.some((e) => e.kind === "arrival" && e.to === id), events);
    expect(events.some((e) => e.kind === "mission_arrived" && e.to === id && e.overtaken)).toBe(
      true,
    );
    expect(g.retired.map((c) => c.id)).toContain(slow.id);
    g = until(g, (x) => x.flights.length === 0 && x.reserved.length === 0, events);
    expect(
      events.filter((e) => e.kind === "discovery_received" && e.systemId === id).length,
    ).toBeLessThanOrEqual(1);
    expect(g.choices.filter((c) => c === id).length).toBeLessThanOrEqual(1);
  });

  it("schedules light-limited reports after arrivals, even across an era boundary", () => {
    let g = newGame();
    g.stars[1]!.xyz = [52.4, 0, 0];
    g.turn = 10;
    g.year = asYear(2275);
    learn(g, "fusion");
    const ship = g.hand[2]!;
    g = step(g, { kind: "play", id: ship.id, target: 1 }).g;
    const at = g.queue[0]!.at;
    expect(at).toBeCloseTo(2275 + 524);
    g = end(g);
    expect(g.year).toBe(2300);
    expect(g.queue[0]!.at).toBe(at);
    expect(g.flights[0]!.arrival).toBe(at);
    g = end(g);
    expect(g.stars[1]!.site.survey).toBe(true);
    expect(g.stars[1]!.known.survey).toBe(false);
    expect(g.flights).toHaveLength(1);
    expect(g.flights[0]!.report).toBeCloseTo(at + 52.4 + 2);
    expect(g.queue[0]!.at).toBe(g.flights[0]!.report);
  });
});

describe("9. simultaneous event ordering", () => {
  it("orders by (atYear, kindPriority, seq) and refuses events in the past", () => {
    const g = newGame();
    const kinds: ScheduledEventKind[] = [
      "notice",
      "transfer",
      "build",
      "policy",
      "order",
      "tech",
      "arrival",
    ];
    const base = {
      from: asSystemId(0),
      to: asSystemId(1),
      key: "industry" as CardKey,
      card: asCardInstanceId(0),
      auto: false,
      parent: asCivId(0),
    };
    for (const kind of kinds) schedule(g, { ...base, kind, at: 2100 });
    schedule(g, { ...base, kind: "notice", at: 2090 });
    schedule(g, { ...base, kind: "arrival", at: 2100 });
    expect(g.queue.map((e) => [e.at, e.kind])).toEqual([
      [2090, "notice"],
      [2100, "arrival"],
      [2100, "arrival"],
      [2100, "tech"],
      [2100, "order"],
      [2100, "policy"],
      [2100, "build"],
      [2100, "transfer"],
      [2100, "notice"],
    ]);
    const arrivals = g.queue.filter((e) => e.kind === "arrival");
    expect(arrivals[0]!.seq).toBeLessThan(arrivals[1]!.seq);
    expect(() => schedule(g, { ...base, kind: "order", at: 2000 })).toThrow();
  });
});

describe("10. technology locality and laser uplink", () => {
  it("keeps research local until the light-speed wave arrives; laser shortens every message", () => {
    let g = newGame();
    settle(g, 1, { i: 9, industry: 2 });
    const d = distance(g.stars[0]!, g.stars[1]!);
    const moon = give(g, "moon");
    g = step(g, { kind: "play", id: moon.id, target: 1 }).g;
    expect(g.queue.find((e) => e.kind === "order")!.at).toBeCloseTo(2050 + d + 2);
    g = step(g, { kind: "policy", target: 1, policies: ["archive"] }).g;
    expect(g.queue.find((e) => e.kind === "policy")!.at).toBeCloseTo(2050 + d + 2);
    const laser = give(g, "laser");
    g = step(g, { kind: "play", id: laser.id, target: 0 }).g;
    expect(g.stars[0]!.site.tech).toContain("laser");
    expect(g.stars[1]!.site.tech).not.toContain("laser");
    const wave = g.queue.find((e) => e.kind === "tech" && e.to === 1)!;
    expect(wave.at).toBeCloseTo(2050 + d + 0.25);
    const lab = give(g, "lab");
    g = step(g, { kind: "play", id: lab.id, target: 1 }).g;
    const fast = g.queue.find((e) => e.kind === "order" && e.key === "lab")!;
    expect(fast.at).toBeCloseTo(2050 + d + 0.25);
    g = step(g, { kind: "policy", target: 1, policies: ["research"] }).g;
    const latest = g.queue.find((e) => e.kind === "policy" && e.policies?.[0] === "research")!;
    expect(latest.at).toBeCloseTo(2050 + d + 0.25);
    const t = step(g, { kind: "end" });
    g = t.g;
    expect(g.stars[1]!.site.tech).toContain("laser");
    expect(t.events.some((e) => e.kind === "tech_received" && e.atSystem === 1)).toBe(true);
    // Reports sent after the laser arrived use the short processing delay.
    expect(commDelay(distance(g.stars[1]!, g.stars[0]!), g.stars[1]!.site.tech)).toBeCloseTo(
      d + 0.25,
    );
    expect(g.stars[1]!.site.policies).toEqual(["research"]);
  });
});

describe("10b. command transfer", () => {
  it("moves the command post at light speed and keeps forecasts truthful", () => {
    let g = newGame();
    learn(g, "fusion");
    settle(g, 1, { i: 4, industry: 2, archive: true });
    expect(reduceTransition(g, { kind: "command", target: 0 }).ok).toBe(false);
    expect(reduceTransition(g, { kind: "command", target: 7 }).ok).toBe(false);
    const ship = g.hand.find((c) => c.key === "shuttle")!;
    g = step(g, { kind: "play", id: ship.id, target: 2 }).g;
    g = step(g, { kind: "command", target: 1 }).g;
    const d = distance(g.stars[0]!, g.stars[1]!);
    expect(g.queue.find((e) => e.kind === "transfer")!.at).toBeCloseTo(2050 + d + 2);
    expect(reduceTransition(g, { kind: "command", target: 1 }).ok).toBe(false);
    const t = step(g, { kind: "end" });
    g = t.g;
    expect(g.command).toBe(1);
    expect(t.events.some((e) => e.kind === "command_transferred" && e.to === 1)).toBe(true);
    g = until(g, (x) => x.stars[2]!.site.survey);
    // The arrival report now travels to the new command post; the forecast follows it.
    const report = g.flights[0]?.report;
    g = until(g, (x) => x.stars[2]!.known.survey);
    if (report !== undefined) expect(g.stars[2]!.received).toBe(report);
    expect(g.flights).toEqual([]);
  });
});

describe("11. policies", () => {
  it("applies local policies immediately within capacity; directive widens it to two", () => {
    let g = newGame();
    expect(policyReason(g, 0, ["expand", "build"])).toBe(ja.errors.invalidPolicyCount);
    expect(policyReason(g, 0, ["expand", "expand"])).toBe(ja.errors.invalidPolicyCount);
    expect(policyReason(g, 5, ["expand"])).toBe(ja.errors.needsHabitat);
    const t = step(g, { kind: "policy", target: 0, policies: ["expand"] });
    g = t.g;
    expect(g.stars[0]!.site.policies).toEqual(["expand"]);
    expect(g.stars[0]!.known.policies).toEqual(["expand"]);
    expect(t.events.some((e) => e.kind === "policy_updated")).toBe(true);
    const dir = give(g, "directive");
    g = step(g, { kind: "play", id: dir.id, target: 0 }).g;
    expect(g.stars[0]!.site.policyCapacity).toBe(2);
    expect(playReason(g, give(g, "directive"), 0)).toBe(ja.errors.directiveAlreadyMax);
    g = step(g, { kind: "policy", target: 0, policies: ["expand", "build"] }).g;
    expect(g.stars[0]!.site.policies).toEqual(["expand", "build"]);
  });

  it("sends remote policies and directives at light speed; independent lineages refuse them", () => {
    let g = newGame();
    settle(g, 1, { i: 3, industry: 1 });
    settle(g, 2, { i: 3, industry: 2, archive: true, civ: asCivId(1) });
    expect(policyReason(g, 2, ["expand"])).toBe(ja.errors.independentLocked);
    g = step(g, { kind: "policy", target: 1, policies: ["habitat"] }).g;
    expect(g.stars[1]!.site.policies).toEqual([]);
    const dir = give(g, "directive");
    g = step(g, { kind: "play", id: dir.id, target: 1 }).g;
    expect(playReason(g, give(g, "directive"), 1)).toBe(ja.errors.directivePending);
    expect(g.stars[1]!.site.policyCapacity).toBe(1);
    g = end(g);
    expect(g.stars[1]!.site.policies).toEqual(["habitat"]);
    expect(g.stars[1]!.site.policyCapacity).toBe(2);
    expect(g.permanent.map((c) => c.id)).toContain(dir.id);
    // A policy still in flight when the system becomes independent is refused.
    g = step(g, { kind: "policy", target: 1, policies: ["expand"] }).g;
    g.stars[1]!.site.civ = asCivId(2);
    g = end(g);
    expect(g.stars[1]!.site.policies).toEqual(["habitat"]);
  });

  it("archive and research policies act locally under the habitat reserve", () => {
    let g = newGame();
    settle(g, 1, { i: 4, industry: 1, policies: ["archive", "habitat"], policyCapacity: 2 });
    g = end(g); // 4 + 1 - 1 = 4; 4 - 3 = 1 would breach the 2 I habitat reserve
    expect(g.stars[1]!.site.archive).toBe(false);
    expect(g.stars[1]!.site.i).toBe(4);
    g.stars[1]!.site.i = 5;
    g = end(g); // 5 + 1 - 1 = 5; 5 - 3 = 2 keeps the reserve
    expect(g.stars[1]!.site.archive).toBe(true);
    expect(g.stars[1]!.site.i).toBe(2);
    settle(g, 2, { i: 6, industry: 0, policies: ["research"] });
    const s = g.stars[2]!.site.s;
    g = end(g);
    expect(g.stars[2]!.site.s).toBe(s + 1 + 1);
    expect(g.stars[2]!.site.i).toBe(6 - 1 - 2);
  });
});

describe("12. discovery stories", () => {
  it("resolves each of three options deterministically", () => {
    expect(discoveryStories).toHaveLength(12);
    for (const story of discoveryStories) {
      expect(story.options).toHaveLength(3);
      expect(new Set(story.options.map((o) => o.label)).size).toBe(3);
    }
    const base = newGame(3);
    base.choices = [asSystemId(4)];
    const story = discoveryStories[base.stars[4]!.signal]!;
    for (const n of [0, 1, 2]) {
      const a = step(base, { kind: "choice", n });
      const b = step(base, { kind: "choice", n });
      expect(a.g).toEqual(b.g);
      const r = story.options[n as 0 | 1 | 2].reward;
      const home = a.g.stars[0]!.site;
      if (r.kind === "card" || r.kind === "card_and_resource")
        expect(a.g.discard.at(-1)!.key).toBe(r.key);
      if (r.kind === "resource" || r.kind === "card_and_resource") {
        expect(home.i).toBe(base.stars[0]!.site.i + r.industry);
        expect(home.s).toBe(base.stars[0]!.site.s + r.science);
      }
      expect(a.events).toContainEqual(
        expect.objectContaining({ kind: "discovery_resolved", choiceIndex: n }),
      );
      expect(a.g.choices).toEqual([]);
    }
    expect(reduceTransition(base, { kind: "choice", n: 3 }).ok).toBe(false);
    expect(reduceTransition(newGame(), { kind: "choice", n: 0 }).ok).toBe(false);
  });
});

describe("13. Kardashev index", () => {
  it("is undefined (null) when usable power is zero", () => {
    expect(kardashevIndex([])).toBeNull();
    expect(kardashevIndex([emptySite()])).toBeNull();
    expect(kardashevIndex([{ ...emptySite(), hab: true }])).toBeNull();
    expect(kardashevIndex([{ ...emptySite(), hab: true, industry: 1 }])).toBeCloseTo(
      (Math.log10(2e13) - 6) / 10,
    );
    expect(selectSummary(newGame()).kardashev).toBeCloseTo(0.73, 2);
  });
});

describe("14. staged Dyson swarm", () => {
  it("advances 0 → 1% → 10% → 50% → 100% with local materials only", () => {
    let g = newGame();
    const p = g.stars[0]!.site;
    Object.assign(p, { project: true, yard: true, i: 50 });
    const industry = p.industry;
    for (const capture of [0.01, 0.1, 0.5, 1, 1]) {
      g = end(g);
      expect(g.stars[0]!.site.swarm).toBe(capture);
    }
    expect(g.stars[0]!.site.industry).toBe(industry + 1 + 2 + 3 + 4);
    expect(independent(g.stars[0]!.site)).toBe(true);
    const mega = selectMegastructures(g).find((m) => m.kind === "swarm")!;
    expect(mega.stage).toBe(4);
    expect(mega.progress).toBe(1);
    // Unfunded projects wait.
    let h = newGame();
    Object.assign(h.stars[0]!.site, { project: true, yard: true, i: 0, industry: 0 });
    h = end(h);
    expect(h.stars[0]!.site.swarm).toBe(0);
  });
});

describe("15. victory, defeat and persistence", () => {
  it("verifies victory without Earth; an idle run fails", { timeout: 30_000 }, () => {
    const { g } = simulate(2050, "replication");
    expect(win(g)).toBe(true);
    expect(earthlessGoals(g).every((n, i) => n >= limits[i]!)).toBe(true);
    expect(goals(g)[1]).toBe(3);
    const noEarth = structuredClone(g);
    Object.assign(noEarth.stars[0]!.site, { hab: false, industry: 0, research: 0, i: 0 });
    expect(win(noEarth)).toBe(true);
    const dependent = structuredClone(g);
    for (const s of dependent.stars.slice(1)) Object.assign(s.site, { industry: 0, i: 0 });
    expect(win(dependent)).toBe(false);
    const unchained = structuredClone(g);
    for (const s of unchained.stars) s.site.nextGeneration = false;
    expect(win(unchained)).toBe(false);
    let idle = newGame();
    while (!idle.done) idle = reduce(idle, { kind: "end" });
    expect(win(idle)).toBe(false);
    expect(idle.year).toBe(107300);
    expect(idle.history.at(-1)!.text).toBe("最終確認期間が終了。");
  });

  it("random play does not win while intentional strategies do", () => {
    for (const seed of [2050, 42, 17]) {
      expect(win(simulate(seed, "replication").g)).toBe(true);
      expect(win(simulate(seed, "random").g)).toBe(false);
    }
  }, 60_000);

  it("round-trips v2 saves and migrates v0/v1 saves", () => {
    const full = simulate(5, "frontier").g;
    let g = newGame(5);
    for (const cmd of full.commands.slice(0, 140)) g = reduce(g, cmd);
    expect(g.commands.some((c) => c.kind === "policy")).toBe(true);
    expect(decode(encode(g))).toEqual(g);
    expect(decode(JSON.stringify({ version: 0, seed: 5, log: g.commands }))).toEqual(g);
    const v1 = {
      version: 1,
      ruleset: "hard-sf",
      seed: 5,
      commands: g.commands,
      snapshot: { turn: 99, year: 1, rng: 12345 },
    };
    expect(decode(JSON.stringify(v1))).toEqual(g);
    // Legacy commands the current rules reject keep the valid prefix.
    const legacy = {
      ...v1,
      commands: [
        ...g.commands.slice(0, 10),
        { kind: "buy", key: "shuttle" },
        ...g.commands.slice(10),
      ],
    };
    const report = decodeWithReport(JSON.stringify(legacy));
    let prefix = newGame(5);
    for (const cmd of g.commands.slice(0, 10)) prefix = reduce(prefix, cmd);
    expect(report.state).toEqual(prefix);
    expect(report.migratedFrom).toBe(1);
    expect(report.dropped).toBe(g.commands.length - 10 + 1);
  });

  it("rejects tampered, malformed and oversized saves", () => {
    let g = newGame(9);
    for (const cmd of simulate(9, "replication").g.commands.slice(0, 60)) g = reduce(g, cmd);
    const file = JSON.parse(encode(g));
    const tamper = (f: (v: typeof file) => void) => {
      const v = structuredClone(file);
      f(v);
      return JSON.stringify(v);
    };
    expect(() => decode(tamper((v) => (v.snapshot.turn = 30)))).toThrow();
    expect(() => decode(tamper((v) => (v.snapshot.hash = "00000000")))).toThrow();
    expect(() => decode(tamper((v) => (v.snapshot.rng = [1, 2, 3, 4])))).toThrow();
    expect(() => decode(tamper((v) => (v.snapshot.rng = "x")))).toThrow();
    expect(() => decode(tamper((v) => v.commands.splice(3, 1)))).toThrow();
    expect(() =>
      decode(tamper((v) => v.commands.push({ kind: "policy", target: 0, policies: ["warp"] }))),
    ).toThrow();
    expect(() => decode(tamper((v) => (v.seed = -1)))).toThrow();
    expect(() => decode(tamper((v) => (v.ruleset = "speculative")))).toThrow();
    expect(() => decode(tamper((v) => (v.version = 3)))).toThrow();
    expect(() => decode("{not json")).toThrow(/破損/);
    expect(() => decode(" ".repeat(512_001))).toThrow(/512/);
  });
});

describe("selectors", () => {
  it("project known information during play and the truth after the game", () => {
    let g = newGame();
    learn(g, "fusion", "laser_sail");
    const view = selectStarView(g, 1)!;
    expect(view.distance).toBeCloseTo(4.37, 1);
    const scout = view.propulsion.find((p) => p.hull === "scout")!;
    const colony = view.propulsion.find((p) => p.hull === "colony")!;
    expect(scout.propulsion).toBe("laser_sail");
    expect(colony.propulsion).toBe("fusion");
    expect(scout.arrival!).toBeLessThan(colony.arrival!);
    expect(selectStarView(g, 0)!.propulsion.every((p) => p.propulsion === null)).toBe(true);
    const ship = g.hand.find((c) => c.key === "shuttle")!;
    g = step(g, { kind: "play", id: ship.id, target: 1 }).g;
    expect(selectStarView(g, 1)!.flights).toHaveLength(1);
    g = end(g);
    expect(g.stars[1]!.site.survey).toBe(true);
    const chronicle = selectChronicle(g);
    expect(chronicle.history.every((h) => !h.trueEvent)).toBe(true);
    expect(chronicle.truth).toBe(false);
    const summary = selectSummary(g);
    expect(summary.settled).toBe(1);
    expect(summary.command.name).toBe("太陽系");
    const finished = simulate(2050, "industrial").g;
    const truth = selectChronicle(finished);
    expect(truth.truth).toBe(true);
    expect(truth.farthest).toBeGreaterThan(4);
    expect(selectSummary(finished).independent).toBeGreaterThan(1);
  });
});
