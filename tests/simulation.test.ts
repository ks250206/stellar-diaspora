import { describe, it, expect } from "vitest";
import {
  newGame,
  reduce,
  flight,
  goals,
  win,
  distance,
  independent,
  type Cmd,
  type State,
} from "../src/domain/game";
import { simulate } from "./bot";
import { decode, encode } from "../src/persistence/save";
describe("civilization simulation", () => {
  it("protects stock, hand and budget when refusing commands", () => {
    const g = newGame(),
      before = structuredClone(g);
    expect(() => reduce(g, { kind: "buy", key: "fusion" })).toThrow();
    expect(() => reduce(g, { kind: "play", id: g.hand[2]!.id, target: 1 })).toThrow();
    expect(g).toEqual(before);
    expect(g.deck.length + g.hand.length).toBe(10);
  });
  it("retains unique ownership, local stocks, valid schedules and lineage across seeded runs", () => {
    for (const seed of [1, 42, 2050]) {
      const result = simulate(seed).g;
      let g = newGame(seed);
      for (const cmd of result.commands) {
        g = reduce(g, cmd);
        check(g);
      }
      expect(g).toEqual(result);
      expect(g.year).toBe(107300);
    }
  });
  it("has a replayable victory without Earth; an idle run fails", () => {
    const { g } = simulate(2050);
    expect(win(g)).toBe(true);
    g.stars[0]!.site.hab = false;
    expect(win(g)).toBe(true);
    expect(goals(g)[1]).toBe(3);
    let idle = newGame();
    while (!idle.done) idle = reduce(idle, { kind: "end" });
    expect(win(idle)).toBe(false);
  });
  it("schedules light-limited reports after arrivals, even when a turn crosses an era", () => {
    let g = newGame();
    g.stars[1]!.xyz = [52.4, 0, 0]; // Arrival falls just before the second era’s first boundary.
    g.turn = 10;
    g.year = 2275;
    g.stars[0]!.site.tech.push("fusion");
    const ship = g.hand[2]!;
    g = reduce(g, { kind: "play", id: ship.id, target: 1 });
    const at = g.queue[0]!.at;
    expect(at).toBeCloseTo(2275 + distance(g.stars[0]!, g.stars[1]!) / 0.1);
    g = reduce(g, { kind: "end" });
    expect(g.year).toBe(2300);
    expect(g.queue[0]!.at).toBe(at);
    expect(g.flights[0]?.arrival).toBe(at);
    g = reduce(g, { kind: "end" });
    expect(g.stars[1]!.site.survey).toBe(true);
    expect(g.stars[1]!.known.survey).toBe(false);
    expect(g.flights).toHaveLength(1);
    expect(g.queue[0]!.at).toBeGreaterThanOrEqual(at + distance(g.stars[0]!, g.stars[1]!));
    expect(flight(10, 0.5).proper).toBeCloseTo(17.32, 2);
    expect(flight(10, 0.5).years + 2).toBeLessThan(flight(10, 0.1).years);
    expect(() => flight(1, 1)).toThrow();
  });
  it("queues a remote build until local materials exist", () => {
    let g = newGame();
    g.stars[0]!.site.tech.push("fusion");
    const b = g.stars[1]!;
    Object.assign(b.site, { hab: true, research: 1 });
    b.known = structuredClone(b.site);
    g.hand[0]!.key = "factory";
    const cmd: Cmd = { kind: "play", id: g.hand[0]!.id, target: 1 };
    g = reduce(g, cmd);
    g = reduce(g, { kind: "end" });
    expect(g.waiting.length).toBe(1);
    expect(g.stars[1]!.site.factory).toBe(false);
    g.stars[1]!.site.i += 2; // One unit for upkeep, one for construction.
    g = reduce(g, { kind: "end" });
    expect(g.stars[1]!.site.factory).toBe(true);
    expect(g.waiting).toHaveLength(0);
  });
  it("keeps research local until the wave arrives", () => {
    let g = newGame();
    g.stars[1]!.site.hab = true;
    g.hand[0]!.key = "laser";
    g = reduce(g, { kind: "play", id: g.hand[0]!.id, target: 0 });
    expect(g.stars[1]!.site.tech).not.toContain("laser");
    g = reduce(g, { kind: "end" });
    expect(g.stars[1]!.site.tech).toContain("laser");
  });
  it("replays and migrates saves, rejects invalid snapshots and oversized files", () => {
    const g = reduce(newGame(5), { kind: "end" });
    expect(decode(encode(g))).toEqual(g);
    expect(decode(JSON.stringify({ version: 0, seed: 5, log: g.commands }))).toEqual(g);
    const v = JSON.parse(encode(g));
    v.snapshot.turn = 30;
    expect(() => decode(JSON.stringify(v))).toThrow();
    expect(() => decode(" ".repeat(512001))).toThrow();
  });
  it("limits a funded swarm to staged local construction", () => {
    let g = newGame();
    const p = g.stars[0]!.site;
    p.project = true;
    p.i = 50;
    for (const target of [0.01, 0.1, 0.5, 0.5]) {
      g = reduce(g, { kind: "end" });
      expect(g.stars[0]!.site.swarm).toBe(target);
    }
    expect(independent(g.stars[0]!.site)).toBe(true);
  });
});
function check(g: State) {
  const cards = [
    ...g.hand,
    ...g.deck,
    ...g.discard,
    ...g.played,
    ...g.retired,
    ...g.permanent,
    ...g.transit,
  ];
  expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  expect(new Set(g.reserved).size).toBe(g.reserved.length);
  expect(g.stars.every((s) => s.site.i >= 0 && s.site.s >= 0)).toBe(true);
  expect(g.queue.every((e) => e.at >= g.year)).toBe(true);
  expect(g.lineages.every((l) => l.parent < l.id)).toBe(true);
  expect(g.buys).toBeLessThanOrEqual(2);
}
