/**
 * Deterministic galaxy generation (DESIGN.md §5): eleven real nearby stars with fixed
 * coordinates and spectral types, followed by seeded catalogue stars on a 12–77 ly shell.
 */
import { discoveryStories } from "../../content/events.ts";
import { ja } from "../../content/ja.ts";
import { independent } from "../civilization/civilization.ts";
import { distance } from "../physics/physics.ts";
import { nextFloat } from "../simulation/rng.ts";
import {
  asCivId,
  asSystemId,
  asYear,
  type RngState,
  type Site,
  type Star,
  type SystemId,
} from "../types.ts";

export const GALAXY_SIZE = 96;
export const START_YEAR = 2050;

type SpectralType = Star["type"];

interface FixedStar {
  readonly name: string;
  readonly en: string;
  readonly xyz: readonly [number, number, number];
  readonly type: SpectralType;
}

/** Approximate heliocentric positions (ly) of real neighbours; real distances are preserved. */
export const NEARBY_STARS: readonly FixedStar[] = [
  { name: "太陽系", en: "Sol", xyz: [0, 0, 0], type: "G" },
  { name: "ケンタウルス座α星", en: "Alpha Centauri", xyz: [-3.7, 1.8, 1.47], type: "G" },
  { name: "バーナード星", en: "Barnard’s Star", xyz: [2.5, 4.6, -2.82], type: "M" },
  { name: "ウォルフ359", en: "Wolf 359", xyz: [3.8, -6.2, 2.79], type: "M" },
  { name: "ラランド21185", en: "Lalande 21185", xyz: [-4.1, -6.8, -2.5], type: "M" },
  { name: "シリウス", en: "Sirius", xyz: [7.7, 0.9, 3.8], type: "A" },
  { name: "ルイテン726-8", en: "Luyten 726-8", xyz: [-7.7, 2.95, -3.5], type: "M" },
  { name: "ロス154", en: "Ross 154", xyz: [-1.3, 9.3, 2.65], type: "M" },
  { name: "エリダヌス座ε星", en: "Epsilon Eridani", xyz: [-0.9, -10, 2.9], type: "K" },
  { name: "プロキオン", en: "Procyon", xyz: [9.5, 5.5, -3.1], type: "F" },
  { name: "くじら座τ星", en: "Tau Ceti", xyz: [-9, -6.3, -4.6], type: "G" },
];

const TYPES: readonly SpectralType[] = ["M", "K", "G", "F", "A"];

export function emptySite(): Site {
  return {
    i: 0,
    s: 0,
    hab: false,
    artificialHab: false,
    archive: false,
    industry: 0,
    research: 0,
    survey: false,
    observed: false,
    factory: false,
    yard: false,
    rep: false,
    repStage: 0,
    nextGeneration: false,
    civ: asCivId(0),
    cool: 0,
    swarm: 0,
    project: false,
    tech: [],
    slots: 0,
    stagnant: false,
    policies: [],
    policyCapacity: 1,
  };
}

/** Earth at game start: self-sustaining, surveyed and archived, with one unit of each output. */
export function homeSite(): Site {
  return {
    ...emptySite(),
    survey: true,
    observed: true,
    hab: true,
    archive: true,
    industry: 1,
    research: 1,
  };
}

/**
 * Builds the 96-star registry from an xoshiro128** state and returns the advanced state.
 * Every star consumes exactly seven draws so the layout never depends on branch outcomes.
 */
export function generateGalaxy(rng: RngState): { readonly stars: Star[]; readonly rng: RngState } {
  let state = rng;
  const draw = (): number => {
    const r = nextFloat(state);
    state = r.next;
    return r.value;
  };
  const stars: Star[] = [];
  for (let id = 0; id < GALAXY_SIZE; id++) {
    const fixed = NEARBY_STARS[id];
    const r = 12 + draw() * 65;
    const az = draw() * 2 * Math.PI;
    const z = 2 * draw() - 1;
    const h = Math.sqrt(1 - z * z);
    const typeRoll = draw();
    const richRoll = draw();
    const habRoll = draw();
    const signalRoll = draw();
    const xyz: [number, number, number] = fixed
      ? [fixed.xyz[0], fixed.xyz[1], fixed.xyz[2]]
      : [r * h * Math.cos(az), r * h * Math.sin(az), r * z];
    const site = id === 0 ? homeSite() : emptySite();
    stars.push({
      id: asSystemId(id),
      name: fixed?.name ?? "カタログ星 " + (100 + id),
      en: fixed?.en ?? "SD " + (100 + id),
      xyz,
      type: fixed?.type ?? TYPES[Math.floor(typeRoll * TYPES.length)]!,
      rich: 1 + Math.floor(richRoll * 3),
      habitable: id < 4 || habRoll > 0.45,
      signal: Math.floor(signalRoll * discoveryStories.length),
      site,
      known: structuredClone(site),
      received: asYear(START_YEAR),
    });
  }
  return { stars, rng: state };
}

export type StageKey = keyof typeof ja.stages;

export function stageKey(p: Site): StageKey {
  if (independent(p)) return "selfSustaining";
  if (p.hab && p.stagnant) return "stagnant";
  if (p.hab) return "outpost";
  if (p.survey) return "surveyed";
  if (p.observed) return "observed";
  return "unknown";
}

/** Localised development stage: unknown → observed → surveyed → outpost → selfSustaining. */
export function stages(p: Site): string {
  return ja.stages[stageKey(p)];
}

/** Other stars ordered by distance from `from` (ties broken by id for determinism). */
export function byDistance(stars: readonly Star[], from: Star | SystemId): Star[] {
  const origin = typeof from === "number" ? stars[from]! : from;
  return stars
    .filter((s) => s.id !== origin.id)
    .map((s) => ({ s, d: distance(origin, s) }))
    .sort((a, b) => a.d - b.d || a.s.id - b.s.id)
    .map((x) => x.s);
}
