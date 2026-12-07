/**
 * What the command post on Earth knows (DESIGN.md §5, §6.4). Local facts at a star — a
 * replicator landing, a construction step — exist in true time at once, but Earth learns
 * them only when the light-speed signal is received. These predicates separate the two so
 * the victory check, route progress, selectors and bots never read news still in transit.
 */
import type { GameState, MegastructureRecord, Star } from "./types.ts";

/** Earth has received word that an off-Earth system hosts a civilization. */
export function isKnownSettled(s: Pick<Star, "id" | "civId" | "status">): boolean {
  return s.id !== 0 && s.civId !== null && (s.status === "settled" || s.status === "evolved");
}

/** Off-Earth systems Earth knows to host a civilization. */
export function knownSettledOffEarth(g: Pick<GameState, "stars">): Star[] {
  return g.stars.filter(isKnownSettled);
}

/** Earth knows the system was opened by a replicator ship, not an Earth expedition. */
export function isKnownAutoSeeded(
  s: Pick<Star, "id" | "civId" | "status" | "autoSeeded">,
): boolean {
  return s.autoSeeded && isKnownSettled(s);
}

/** Earth has heard of the groundbreaking. */
export function isKnownMega(m: Pick<MegastructureRecord, "knownProgress">): boolean {
  return m.knownProgress !== null;
}

/** Earth has received the completion signal. */
export function isKnownCompleted(m: Pick<MegastructureRecord, "knownProgress">): boolean {
  return m.knownProgress !== null && m.knownProgress >= 1;
}

/** Settled systems including Sol, as Earth knows them (for the growth chart). */
export function knownSettledCount(g: Pick<GameState, "stars">): number {
  return 1 + knownSettledOffEarth(g).length;
}

/** Replicator-opened systems of a lineage that Earth has heard about. */
export function knownAutonomyCount(g: Pick<GameState, "stars">, civId: number): number {
  return g.stars.filter((s) => s.civId === civId && isKnownAutoSeeded(s)).length;
}
