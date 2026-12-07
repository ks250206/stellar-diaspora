/**
 * Hard-SF physics of the 2.0 ruleset (DESIGN.md §6): constant-cruise relativistic flight,
 * light-speed reports, ship builder capability totals, mass/speed trade-off, the
 * knowledge-based match estimate and the Kardashev indicator.
 */
import { MEGASTRUCTURE_RECIPES } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { profileReq, tierOf, typicalHazardLevel } from "../galaxy/profiles.ts";
import { isKnownSettled } from "../knowledge.ts";
import {
  asBeta,
  asLightYears,
  type Beta,
  type CardDefinition,
  type LightYears,
  type MegastructureId,
  type MegastructureRecord,
  type ResearchProgress,
  type Star,
  type Stats,
} from "../types.ts";

/** Base cruise speed (c) per propulsion research level (DESIGN.md §6.2). */
export const PROPULSION_BETA: readonly number[] = [0.1, 0.16, 0.24, 0.35];
/** Earth-side processing overhead (years) per comms research level. */
export const COMMS_OVERHEAD: readonly number[] = [2, 0.5, 0.1];
/** Ship mass carried without a speed penalty. */
export const FREE_MASS = 3;
/** Cruise speed lost per unit of mass above FREE_MASS. */
export const MASS_PENALTY = 0.018;
export const BETA_MIN = 0.06;
export const BETA_MAX = 0.85;
/** Probability penalty per uncovered capability point / per unshielded hazard level. */
export const DEFICIT_PENALTY = 0.25;
export const HAZARD_PENALTY = 0.2;
export const MIN_CHANCE = 0.05;
/** Unobserved requirement variance: chance that the true need is one point above the profile. */
export const REQ_VARIANCE = 0.4;

const STAT_KEYS = ["industry", "science", "habitat"] as const;

export function distance(a: Pick<Star, "xyz">, b: Pick<Star, "xyz">): LightYears {
  return asLightYears(Math.hypot(a.xyz[0] - b.xyz[0], a.xyz[1] - b.xyz[1], a.xyz[2] - b.xyz[2]));
}

/** Distance from Sol, which always sits at the origin. */
export function solDistance(s: Pick<Star, "xyz">): LightYears {
  return asLightYears(Math.hypot(s.xyz[0], s.xyz[1], s.xyz[2]));
}

/**
 * Constant-cruise relativistic flight (DESIGN.md §6.3). Earth years d/β, proper time
 * (d/β)·√(1−β²). Strict light-speed ceiling: 0 < β < 1.
 */
export function flight(
  d: number,
  beta: number,
): { readonly years: number; readonly proper: number } {
  if (!Number.isFinite(beta) || beta <= 0 || beta >= 1 || !Number.isFinite(d) || d < 0)
    throw Error(ja.errors.invalidFlight);
  const years = d / beta;
  return { years, proper: years * Math.sqrt(1 - beta * beta) };
}

export function commOverhead(commsLevel: number): number {
  const i = Math.max(0, Math.min(COMMS_OVERHEAD.length - 1, Math.floor(commsLevel)));
  return COMMS_OVERHEAD[i]!;
}

/** Light-speed report delay plus Earth processing; never shorter than d (DESIGN.md §6.4). */
export function commDelay(d: number, commsLevel: number): number {
  return Math.max(0, d) + commOverhead(commsLevel);
}

export function zeroStats(): Stats {
  return { industry: 0, science: 0, habitat: 0 };
}

export interface ExpeditionSpec {
  readonly cardCount: number;
  readonly stats: Stats;
  readonly flex: number;
  readonly hazardShield: number;
  readonly mass: number;
  readonly speedBonus: number;
  /** Base cruise speed from propulsion research before card bonuses and mass penalty. */
  readonly baseBeta: number;
  readonly massPenalty: number;
  readonly beta: Beta;
}

/**
 * Ship builder totals (DESIGN.md §4): capabilities add up, propulsion cards add cruise
 * speed and every unit of mass above FREE_MASS costs speed, clamped to [BETA_MIN, BETA_MAX].
 */
export function computeExpeditionSpec(
  cards: readonly CardDefinition[],
  research: Pick<ResearchProgress, "propulsion">,
): ExpeditionSpec {
  const stats = { industry: 0, science: 0, habitat: 0 };
  let flex = 0;
  let hazardShield = 0;
  let mass = 0;
  let speedBonus = 0;
  for (const c of cards) {
    stats.industry += c.stats.industry;
    stats.science += c.stats.science;
    stats.habitat += c.stats.habitat;
    flex += c.flex;
    hazardShield += c.hazardShield;
    mass += c.mass;
    speedBonus += c.speedBonus;
  }
  const level = Math.max(0, Math.min(PROPULSION_BETA.length - 1, Math.floor(research.propulsion)));
  const baseBeta = PROPULSION_BETA[level]!;
  const massPenalty = Math.max(0, mass - FREE_MASS) * MASS_PENALTY;
  const raw = baseBeta + speedBonus - massPenalty;
  const beta = asBeta(Math.round(Math.max(BETA_MIN, Math.min(BETA_MAX, raw)) * 1e6) / 1e6);
  return {
    cardCount: cards.length,
    stats,
    flex,
    hazardShield,
    mass,
    speedBonus: Math.round(speedBonus * 1e6) / 1e6,
    baseBeta,
    massPenalty: Math.round(massPenalty * 1e6) / 1e6,
    beta,
  };
}

export function successChance(effectiveDeficit: number, hazardDeficit: number): number {
  const p = 1 - DEFICIT_PENALTY * effectiveDeficit - HAZARD_PENALTY * hazardDeficit;
  return Math.round(Math.max(MIN_CHANCE, Math.min(1, p)) * 1e6) / 1e6;
}

export interface MatchCore {
  /** Per-stat shortfall before flexible capability is allocated. */
  readonly statDeficit: Stats;
  readonly rawDeficit: number;
  /** Shortfall left after optimally allocating flex points. */
  readonly effectiveDeficit: number;
  readonly hazardDeficit: number;
  /** Success probability 0..1. */
  readonly chance: number;
}

/** Exact match of a ship against a known requirement and hazard level. */
export function matchAgainst(
  spec: Pick<ExpeditionSpec, "stats" | "flex" | "hazardShield">,
  req: Stats,
  hazardLevel: number,
): MatchCore {
  const statDeficit = {
    industry: Math.max(0, req.industry - spec.stats.industry),
    science: Math.max(0, req.science - spec.stats.science),
    habitat: Math.max(0, req.habitat - spec.stats.habitat),
  };
  const rawDeficit = statDeficit.industry + statDeficit.science + statDeficit.habitat;
  // Each flex point may cover any one missing point, so optimal allocation removes min(flex, deficit).
  const effectiveDeficit = Math.max(0, rawDeficit - spec.flex);
  const hazardDeficit = Math.max(0, hazardLevel - spec.hazardShield);
  return {
    statDeficit,
    rawDeficit,
    effectiveDeficit,
    hazardDeficit,
    chance: successChance(effectiveDeficit, hazardDeficit),
  };
}

export type MatchStatus = "ready" | "risky" | "weak";

export interface MatchEvaluation extends MatchCore {
  /** True when the requirement is known exactly (scan level 2) or the star is known settled. */
  readonly confirmed: boolean;
  readonly revisit: boolean;
  readonly estimatedReq: Stats;
  readonly estimatedHazardLevel: number;
  readonly status: MatchStatus;
}

function statusOf(chance: number, confirmed: boolean): MatchStatus {
  if (confirmed && chance >= 0.999) return "ready";
  return chance >= 0.5 ? "risky" : "weak";
}

/** Chance averaged over the unobserved +1 requirement variance. */
function varianceChance(
  spec: Pick<ExpeditionSpec, "stats" | "flex" | "hazardShield">,
  req: Stats,
  hazardLevel: number,
): number {
  let c = (1 - REQ_VARIANCE) * matchAgainst(spec, req, hazardLevel).chance;
  for (const k of STAT_KEYS) {
    const bumped = { ...req, [k]: req[k] + 1 };
    c += (REQ_VARIANCE / STAT_KEYS.length) * matchAgainst(spec, bumped, hazardLevel).chance;
  }
  return c;
}

export interface RequirementEstimate {
  /** Exact requirement once confirmed (scan level 2), else the leading hypothesis profile. */
  readonly estimatedReq: Stats;
  readonly estimatedHazardLevel: number;
  readonly confirmed: boolean;
  /** Per-stat bounds over every open hypothesis plus the +1 variance; null once confirmed. */
  readonly reqRange: { readonly min: Stats; readonly max: Stats } | null;
}

type KnownTarget = Pick<Star, "xyz" | "scanLevel" | "hypotheses" | "truth">;

function openHypotheses(target: KnownTarget): Star["hypotheses"] {
  return target.hypotheses.length
    ? target.hypotheses
    : [{ phenomenon: target.truth.phenomenon, label: "", probability: 100 }];
}

/**
 * The requirement the command post believes in (DESIGN.md §5): exact at scan level 2,
 * otherwise the profile of the leading hypothesis with the range every hypothesis allows.
 * Independent of settlement, so an inspector keeps showing the confirmed requirement.
 */
export function estimateRequirement(target: KnownTarget): RequirementEstimate {
  if (target.scanLevel >= 2)
    return {
      estimatedReq: target.truth.req,
      estimatedHazardLevel: target.truth.hazardLevel,
      confirmed: true,
      reqRange: null,
    };
  const tier = tierOf(solDistance(target));
  const hyps = openHypotheses(target);
  const top = hyps.reduce((a, b) => (b.probability > a.probability ? b : a));
  const profiles = hyps.map((h) => profileReq(h.phenomenon, tier));
  const bound = (pick: (xs: number[]) => number, extra: number): Stats => ({
    industry: pick(profiles.map((p) => p.industry)) + extra,
    science: pick(profiles.map((p) => p.science)) + extra,
    habitat: pick(profiles.map((p) => p.habitat)) + extra,
  });
  return {
    estimatedReq: profileReq(top.phenomenon, tier),
    estimatedHazardLevel: typicalHazardLevel(top.phenomenon, tier),
    confirmed: false,
    reqRange: {
      min: bound((xs) => Math.min(...xs), 0),
      max: bound((xs) => Math.max(...xs), 1),
    },
  };
}

/**
 * What the command post can estimate about a ship against a target (DESIGN.md §5):
 * exact at scan level 2, otherwise averaged over the phenomenon hypotheses and the
 * unobserved requirement variance. Systems Earth knows to be settled welcome follow-up
 * ships; a colony whose news is still in transit is not assumed.
 */
export function evaluateMatch(
  spec: Pick<ExpeditionSpec, "stats" | "flex" | "hazardShield">,
  target: Pick<Star, "id" | "xyz" | "scanLevel" | "hypotheses" | "truth" | "civId" | "status">,
): MatchEvaluation {
  if (isKnownSettled(target)) {
    const core = matchAgainst(spec, zeroStats(), 0);
    return {
      ...core,
      confirmed: true,
      revisit: true,
      estimatedReq: zeroStats(),
      estimatedHazardLevel: 0,
      status: "ready",
    };
  }
  const est = estimateRequirement(target);
  if (est.confirmed) {
    const core = matchAgainst(spec, est.estimatedReq, est.estimatedHazardLevel);
    return {
      ...core,
      confirmed: true,
      revisit: false,
      estimatedReq: est.estimatedReq,
      estimatedHazardLevel: est.estimatedHazardLevel,
      status: statusOf(core.chance, true),
    };
  }
  const tier = tierOf(solDistance(target));
  let chance = 0;
  let total = 0;
  for (const h of openHypotheses(target)) {
    const w = h.probability / 100;
    total += w;
    chance +=
      w *
      varianceChance(spec, profileReq(h.phenomenon, tier), typicalHazardLevel(h.phenomenon, tier));
  }
  chance = total > 0 ? Math.round((chance / total) * 1e6) / 1e6 : 0;
  const core = matchAgainst(spec, est.estimatedReq, est.estimatedHazardLevel);
  return {
    ...core,
    chance,
    confirmed: false,
    revisit: false,
    estimatedReq: est.estimatedReq,
    estimatedHazardLevel: est.estimatedHazardLevel,
    status: statusOf(chance, false),
  };
}

/** Usable power of Earth before any megastructure (≈ 2×10¹³ W, K ≈ 0.73). */
export const SOL_POWER_W = 2e13;
/** Usable power of each settled off-Earth system, plus a share per planted technology. */
export const COLONY_POWER_W = 1e12;
export const PLANTED_POWER_W = 5e11;
/** Megastructures that harvest the same starlight; only the largest counts per star. */
export const STELLAR_CAPTURE: readonly MegastructureId[] = ["dyson_swarm", "matrioshka"];

/**
 * Continuous Kardashev index K = (log₁₀P − 6)/10 (DESIGN.md §6.5). Progress scales
 * megastructure output, and Dyson swarm + Matrioshka brain around one star are not
 * double counted. Returns null when usable power P ≤ 0.
 */
export function kardashevIndex(
  stars: readonly Pick<Star, "id" | "civId" | "status" | "plantedCards">[],
  megastructures: readonly Pick<MegastructureRecord, "id" | "starId" | "progress">[],
): number | null {
  let watts = 0;
  for (const s of stars) {
    if (s.id === 0) {
      watts += s.status === "settled" || s.status === "evolved" ? SOL_POWER_W : 0;
      continue;
    }
    if (s.civId === null) continue;
    watts += COLONY_POWER_W + PLANTED_POWER_W * s.plantedCards.length;
  }
  const capture = new Map<number, number>();
  for (const m of megastructures) {
    const recipe = MEGASTRUCTURE_RECIPES.find((r) => r.id === m.id);
    if (!recipe) continue;
    const p = recipe.powerWatts * Math.max(0, Math.min(1, m.progress));
    if (STELLAR_CAPTURE.includes(m.id))
      capture.set(m.starId, Math.max(capture.get(m.starId) ?? 0, p));
    else watts += p;
  }
  for (const p of capture.values()) watts += p;
  if (!(watts > 0) || !Number.isFinite(watts)) return null;
  return (Math.log10(watts) - 6) / 10;
}
