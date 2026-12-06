/**
 * Standard scenario 「地球なき人類」 (DESIGN.md §1, §3): era clock, goals and the
 * Earth-excluded victory verification.
 */
import { independent, UPKEEP } from "../civilization/civilization.ts";
import type { GameState, Site } from "../types.ts";

export const SCENARIO_ID = "earthless-humanity" as const;
export const MAX_TURNS = 30;
export const ERA_YEARS: readonly number[] = [25, 500, 10000];

/** 0: 太陽系開拓 (T1–10), 1: 恒星間航行 (T11–20), 2: 星間文明 (T21–30). */
export const era = (turn: number): number => (turn <= 10 ? 0 : turn <= 20 ? 1 : 2);
export const stepYears = (turn: number): number => ERA_YEARS[era(turn)]!;

/** Self-sustaining systems, lineages, archived systems, automated chain. */
export const limits: readonly number[] = [20, 3, 5, 1];

/**
 * Goal progress excluding Earth (`stars[0]`). With `known` the projection uses only
 * reports received at the command post; otherwise the true state.
 */
export function goals(g: GameState, known = false): number[] {
  const sites = g.stars.filter((s) => s.id !== 0).map((s) => (known ? s.known : s.site));
  const self = sites.filter(independent);
  return [
    self.length,
    new Set(self.map((p) => p.civ)).size,
    sites.filter((p) => p.archive).length,
    Number(known ? sites.some((p) => p.nextGeneration) : g.chain),
  ];
}

/**
 * Virtual state for the final check: Earth is removed from production, command and
 * relay, and every remaining habitat pays one more turn of upkeep from local stock
 * and output only. A system that cannot pay is stagnant in the virtual state.
 */
export function earthlessSites(g: GameState): Site[] {
  return g.stars
    .filter((s) => s.id !== 0)
    .map((s) => {
      const p = structuredClone(s.site);
      if (p.hab) {
        const available = p.i + p.industry;
        if (available < UPKEEP) p.stagnant = true;
        else p.i = available - UPKEEP;
      }
      return p;
    });
}

/** Explicit Earth-excluded verification of all four conditions. */
export function earthlessGoals(g: GameState): number[] {
  const sites = earthlessSites(g);
  const self = sites.filter(independent);
  const chain = g.chain && sites.some((p) => p.nextGeneration && p.rep && independent(p));
  return [
    self.length,
    new Set(self.map((p) => p.civ)).size,
    sites.filter((p) => p.archive).length,
    Number(chain),
  ];
}

export function win(g: GameState): boolean {
  return earthlessGoals(g).every((n, i) => n >= limits[i]!);
}
