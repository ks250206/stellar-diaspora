import {
  asBeta,
  asLightYears,
  type Beta,
  type HullId,
  type LightYears,
  type PropulsionId,
  type Site,
  type Star,
  type TechId,
} from "../types.ts";

export interface PropulsionSpec {
  readonly id: PropulsionId;
  readonly name: string;
  readonly beta: Beta;
  readonly solarOnly: boolean;
  readonly compatibleHulls: readonly HullId[];
  readonly techRequired?: TechId;
}

export interface HullSpec {
  readonly id: HullId;
  readonly name: string;
  readonly capacity: string;
  readonly manned: boolean;
}

export const HULLS: Readonly<Record<HullId, HullSpec>> = {
  shuttle: { id: "shuttle", name: "小型無人探査機", capacity: "太陽系内 / 偵察", manned: false },
  scout: { id: "scout", name: "恒星間無人探査機", capacity: "遠距離調査", manned: false },
  colony: {
    id: "colony",
    name: "世代・冷凍移民船",
    capacity: "居住民・研究班・資材",
    manned: true,
  },
  replicator: {
    id: "replicator",
    name: "自己複製プラント船",
    capacity: "採掘・工場・居住・造船",
    manned: false,
  },
};

/**
 * Explicit propulsion-hull compatibility matrix (DESIGN.md §6.2).
 * Lightweight laser sails can only propel unmanned probes, never large colony/replicator hulls.
 */
export const PROPULSIONS: Readonly<Record<PropulsionId, PropulsionSpec>> = {
  chemical: {
    id: "chemical",
    name: "化学ロケット",
    beta: asBeta(0.001),
    solarOnly: true,
    compatibleHulls: ["shuttle"],
  },
  fusion: {
    id: "fusion",
    name: "核融合推進",
    beta: asBeta(0.1),
    solarOnly: false,
    compatibleHulls: ["shuttle", "scout", "colony", "replicator"],
    techRequired: "fusion",
  },
  laser_sail: {
    id: "laser_sail",
    name: "レーザーセイル",
    beta: asBeta(0.2),
    solarOnly: false,
    compatibleHulls: ["shuttle", "scout"],
    techRequired: "laser_sail",
  },
  antimatter: {
    id: "antimatter",
    name: "反物質推進",
    beta: asBeta(0.5),
    solarOnly: false,
    compatibleHulls: ["shuttle", "scout", "colony", "replicator"],
    techRequired: "antimatter",
  },
};

export function isCompatible(propulsion: PropulsionId, hull: HullId): boolean {
  return PROPULSIONS[propulsion].compatibleHulls.includes(hull);
}

/**
 * Picks the fastest interstellar propulsion unlocked at the origin that is compatible with the hull.
 */
export function selectInterstellarPropulsion(
  techs: readonly TechId[],
  hull: HullId,
): PropulsionSpec | null {
  const candidates: PropulsionSpec[] = [];
  for (const spec of Object.values(PROPULSIONS)) {
    if (spec.solarOnly) continue;
    if (!spec.compatibleHulls.includes(hull)) continue;
    if (spec.techRequired && !techs.includes(spec.techRequired)) continue;
    candidates.push(spec);
  }
  candidates.sort((a, b) => b.beta - a.beta);
  return candidates[0] ?? null;
}

export function distance(a: Pick<Star, "xyz">, b: Pick<Star, "xyz">): LightYears {
  return asLightYears(Math.hypot(a.xyz[0] - b.xyz[0], a.xyz[1] - b.xyz[1], a.xyz[2] - b.xyz[2]));
}

/**
 * Constant-cruise relativistic flight calculation (DESIGN.md §6.3).
 * Strict speed-of-light ceiling: 0 < beta < 1.
 */
export function flight(
  d: number,
  beta: number,
): { readonly years: number; readonly proper: number } {
  if (beta <= 0 || beta >= 1 || !Number.isFinite(beta) || d < 0 || !Number.isFinite(d)) {
    throw Error("航行値が範囲外です");
  }
  const years = d / beta;
  return { years, proper: years * Math.sqrt(1 - beta * beta) };
}

/**
 * Light-speed communication delay plus processing/relay overhead (DESIGN.md §6.4).
 * Laser uplink reduces processing wait from 2.0y to 0.25y without ever exceeding c.
 */
export function commDelay(d: LightYears, senderTech: readonly TechId[]): number {
  const overhead = senderTech.includes("laser") ? 0.25 : 2;
  return d + overhead;
}

/**
 * Continuous Kardashev scale index K = (log10(P[W]) - 6) / 10 (DESIGN.md §6.5).
 * Returns null (undefined) when usable power P <= 0.
 */
export function kardashevIndex(sites: readonly Site[]): number | null {
  let watts = 0;
  for (const s of sites) {
    if (!s.hab) continue;
    watts += s.industry * 2e13 + s.swarm * 3.828e26;
  }
  if (watts <= 0 || !Number.isFinite(watts)) return null;
  return (Math.log10(watts) - 6) / 10;
}

/**
 * Estimated civilization population in millions (derived indicator, not a manual currency).
 */
export function estimatePopulationMillions(sites: readonly Site[]): number {
  let pop = 0;
  for (const s of sites) {
    if (!s.hab) continue;
    const base = s.artificialHab ? 12 : 45;
    const growth = s.industry * 18 + s.research * 10 + s.swarm * 500;
    pop += s.stagnant ? Math.max(1, Math.round((base + growth) * 0.4)) : Math.round(base + growth);
  }
  return pop;
}
