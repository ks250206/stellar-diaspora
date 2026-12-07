/**
 * Deterministic galaxy generation (DESIGN.md §5): Sol and ten real neighbours with fixed
 * coordinates, followed by seeded catalogue stars on a 5.5–45 ly shell. Every non-Sol
 * star receives a hidden `StarTruth` and coarse scan hypotheses that sum to 100%.
 */
import { phenomenonInfo } from "../../content/events.ts";
import { isKnownSettled } from "../knowledge.ts";
import { commDelay, PROPULSION_BETA, solDistance } from "../physics/physics.ts";
import { nextFloat } from "../simulation/rng.ts";
import {
  asSystemId,
  asYear,
  type CardKey,
  type GameState,
  type RngState,
  type ScanHypothesis,
  type Star,
  type StarHazard,
  type StarPhenomenon,
  type StarTruth,
  type SystemId,
} from "../types.ts";
import {
  HAZARD_BASE,
  HAZARDS,
  PHENOMENA,
  PHENOMENON_REWARDS,
  profileReq,
  REQ_TOTAL,
  tierOf,
  TYPICAL_HAZARD,
} from "./profiles.ts";

export const GALAXY_SIZE = 56;
export const START_YEAR_GALAXY = 2050;
export const OUTER_MIN_LY = 5.5;
export const OUTER_MAX_LY = 45;
/** Chance that a star's true requirement exceeds its phenomenon profile by one point. */
export const TRUTH_VARIANCE = 0.4;
/** Chance that a hazardous phenomenon carries its typical hazard. */
export const TYPICAL_HAZARD_RATE = 0.7;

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

type Draw = () => number;

/** Mutable cursor over an xoshiro128** state; `rng` can be read or replaced. */
interface Drawer {
  rng: RngState;
  readonly draw: Draw;
}

function drawer(rng: RngState): Drawer {
  const d: Drawer = {
    rng,
    draw: () => {
      const r = nextFloat(d.rng);
      d.rng = r.next;
      return r.value;
    },
  };
  return d;
}

function shuffled<T>(items: readonly T[], draw: Draw): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(draw() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const SOL_TRUTH: StarTruth = {
  phenomenon: "ocean",
  hazard: "none",
  hazardLevel: 0,
  req: { industry: 0, science: 0, habitat: 0 },
  richness: 3,
  habitable: true,
  rewardPool: [],
};

/**
 * Hidden truth of a non-Sol star. Requirements scale gently with distance so that the
 * nearest systems are solvable with a starter hand while far systems demand upgrades.
 * The number of draws is fixed so layout never depends on branch outcomes.
 */
export function generateTruth(distanceLy: number, draw: Draw): StarTruth {
  const tier = tierOf(distanceLy);
  const phenomenon = PHENOMENA[Math.floor(draw() * PHENOMENA.length)]!;
  const varianceRoll = draw();
  const varianceStat = Math.floor(draw() * 3);
  const hazardRoll = draw();
  const hazardPick = HAZARDS[Math.floor(draw() * HAZARDS.length)]!;
  const levelRoll = draw();
  const richness = 1 + Math.floor(draw() * 3);
  const habitableRoll = draw();
  const pool = shuffled(PHENOMENON_REWARDS[phenomenon], draw);

  const base = profileReq(phenomenon, tier);
  const bump = varianceRoll < TRUTH_VARIANCE ? 1 : 0;
  const req = {
    industry: base.industry + (varianceStat === 0 ? bump : 0),
    science: base.science + (varianceStat === 1 ? bump : 0),
    habitat: base.habitat + (varianceStat === 2 ? bump : 0),
  };
  // The two closest systems are always free of hazards so a starter hand can succeed.
  const hazard: StarHazard =
    tier === 0
      ? "none"
      : hazardRoll < TYPICAL_HAZARD_RATE
        ? TYPICAL_HAZARD[phenomenon]
        : hazardPick;
  const hazardLevel =
    hazard === "none"
      ? 0
      : Math.max(
          1,
          Math.min(
            3,
            HAZARD_BASE[Math.min(tier, HAZARD_BASE.length - 1)]! + (levelRoll < 0.3 ? 1 : 0),
          ),
        );
  const habitable =
    phenomenon === "ocean" || phenomenon === "ice_moon" ? habitableRoll < 0.8 : habitableRoll < 0.3;
  const rewardPool: CardKey[] = pool.slice(0, richness === 3 ? 4 : 3);
  return { phenomenon, hazard, hazardLevel, req, richness, habitable, rewardPool };
}

/** Displayed probabilities of each scan level, in rank order. */
export const HYPOTHESIS_PROBS: Readonly<Record<0 | 1, readonly number[]>> = {
  0: [50, 30, 20],
  1: [75, 25],
};

/** Rank of the truth drawn so that a hypothesis shown at p% is true p% of the time. */
function calibratedRank(probs: readonly number[], r: number): number {
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i]! / 100;
    if (r < acc) return i;
  }
  return probs.length - 1;
}

/**
 * Scan hypotheses for a hidden phenomenon (DESIGN.md §5). Probabilities always sum to 100:
 * level 0 → three hypotheses (50/30/20), level 1 → two narrowed hypotheses (75/25),
 * level 2 → the confirmed truth (100). The truth's rank is drawn with exactly the displayed
 * probabilities, and narrowing keeps one earlier decoy chosen uniformly at random, so which
 * hypotheses survive says nothing about which of them is true.
 */
export function buildHypotheses(
  truth: Pick<StarTruth, "phenomenon">,
  scanLevel: 0 | 1 | 2,
  rng: RngState,
  previous: readonly ScanHypothesis[] = [],
): { readonly hypotheses: ScanHypothesis[]; readonly rng: RngState } {
  const d = drawer(rng);
  const draw = d.draw;
  const make = (p: StarPhenomenon, probability: number): ScanHypothesis => ({
    phenomenon: p,
    label: phenomenonInfo[p].label,
    probability,
  });
  if (scanLevel === 2) return { hypotheses: [make(truth.phenomenon, 100)], rng };
  const probs = HYPOTHESIS_PROBS[scanLevel];
  const rank = calibratedRank(probs, draw());
  const prevDecoys = shuffled(
    previous.map((h) => h.phenomenon).filter((p) => p !== truth.phenomenon),
    draw,
  );
  const others = shuffled(
    PHENOMENA.filter((p) => p !== truth.phenomenon && !prevDecoys.includes(p)),
    draw,
  );
  const order = [...prevDecoys, ...others].slice(0, probs.length - 1);
  order.splice(rank, 0, truth.phenomenon);
  return { hypotheses: order.map((p, i) => make(p, probs[i]!)), rng: d.rng };
}

function makeStar(
  id: number,
  fixed: FixedStar | undefined,
  xyz: readonly [number, number, number],
  type: SpectralType,
  truth: StarTruth,
  hypotheses: ScanHypothesis[],
): Star {
  const sol = id === 0;
  return {
    id: asSystemId(id),
    name: fixed?.name ?? "カタログ星 " + (100 + id),
    en: fixed?.en ?? "SD " + (100 + id),
    xyz,
    type,
    truth,
    scanLevel: sol ? 2 : 0,
    hypotheses,
    status: sol ? "settled" : "unexplored",
    plantedCards: [],
    tags: [],
    civId: null,
    archetype: null,
    selfSustaining: sol,
    hasArchive: sol,
    autoSeeded: false,
    received: asYear(START_YEAR_GALAXY),
  };
}

/**
 * Builds the 56-star registry from an xoshiro128** state and returns the advanced state.
 * Positions of catalogue stars are uniform in direction with radius 5.5–45 ly.
 */
export function generateGalaxy(rng: RngState): { readonly stars: Star[]; readonly rng: RngState } {
  const d = drawer(rng);
  const draw = d.draw;
  const stars: Star[] = [];
  for (let id = 0; id < GALAXY_SIZE; id++) {
    const fixed = NEARBY_STARS[id];
    const rr = draw();
    const az = draw() * 2 * Math.PI;
    const z = 2 * draw() - 1;
    const typeRoll = draw();
    const r = OUTER_MIN_LY + (OUTER_MAX_LY - OUTER_MIN_LY) * Math.pow(rr, 0.8);
    const h = Math.sqrt(1 - z * z);
    const xyz: readonly [number, number, number] = fixed
      ? fixed.xyz
      : [
          Math.round(r * h * Math.cos(az) * 100) / 100,
          Math.round(r * h * Math.sin(az) * 100) / 100,
          Math.round(r * z * 100) / 100,
        ];
    const type = fixed?.type ?? TYPES[Math.floor(typeRoll * TYPES.length)]!;
    if (id === 0) {
      stars.push(makeStar(0, fixed, xyz, type, SOL_TRUTH, []));
      continue;
    }
    const truth = generateTruth(Math.hypot(xyz[0], xyz[1], xyz[2]), draw);
    const hyp = buildHypotheses(truth, 0, d.rng);
    d.rng = hyp.rng;
    stars.push(makeStar(id, fixed, xyz, type, truth, hyp.hypotheses));
  }
  return { stars, rng: d.rng };
}

export function starTier(s: Pick<Star, "xyz">): number {
  return tierOf(solDistance(s));
}

/** Total requirement points of a tier, for UI explanations. */
export function tierRequirement(tier: number): number {
  return REQ_TOTAL[Math.max(0, Math.min(REQ_TOTAL.length - 1, tier))]!;
}

/** Other stars ordered by distance from `from` (ties broken by id for determinism). */
export function byDistance(stars: readonly Star[], from: Star | SystemId): Star[] {
  const origin = typeof from === "number" ? stars[from]! : from;
  return stars
    .filter((s) => s.id !== origin.id)
    .map((s) => ({
      s,
      d: Math.hypot(s.xyz[0] - origin.xyz[0], s.xyz[1] - origin.xyz[1], s.xyz[2] - origin.xyz[2]),
    }))
    .sort((a, b) => a.d - b.d || a.s.id - b.s.id)
    .map((x) => x.s);
}

/** Most probable phenomenon the command post currently believes in. */
export function topHypothesis(s: Pick<Star, "hypotheses">): ScanHypothesis | null {
  let best: ScanHypothesis | null = null;
  for (const h of s.hypotheses) if (!best || h.probability > best.probability) best = h;
  return best;
}

/** Number of nearest candidates considered when looking for phenomenon variety. */
const FEATURE_WINDOW = 6;

/**
 * Three distinct tactical candidates near Sol (DESIGN.md §5): unreserved, unsettled stars
 * whose report can still arrive before the deadline at the current base cruise speed,
 * preferring different leading hypotheses. Settled systems fill remaining slots as
 * follow-up targets for megastructure combos. Uses only command-post knowledge: a system
 * whose replicator colony has not yet been reported still looks open.
 */
export function pickFeaturedTargets(g: GameState): SystemId[] {
  const reserved = new Set(g.expeditions.filter((e) => !e.reported).map((e) => e.to));
  const remaining = g.deadlineYear - g.year;
  const beta = PROPULSION_BETA[Math.min(PROPULSION_BETA.length - 1, g.research.propulsion)]!;
  const open = g.stars
    .filter((s) => s.id !== 0 && !isKnownSettled(s) && !reserved.has(s.id))
    .map((s) => ({ s, d: solDistance(s) }))
    .sort((a, b) => a.d - b.d || a.s.id - b.s.id);
  const reachable = open.filter((x) => x.d / beta + commDelay(x.d, g.research.comms) <= remaining);
  const pool = (reachable.length >= 3 ? reachable : open).map((x) => x.s);
  const picked: Star[] = [];
  for (const s of pool.slice(0, FEATURE_WINDOW)) {
    if (picked.length >= 3) break;
    const ph = topHypothesis(s)?.phenomenon;
    if (!picked.some((p) => topHypothesis(p)?.phenomenon === ph)) picked.push(s);
  }
  for (const s of pool) {
    if (picked.length >= 3) break;
    if (!picked.includes(s)) picked.push(s);
  }
  if (picked.length < 3) {
    const settled = g.stars
      .filter((s) => isKnownSettled(s) && !reserved.has(s.id) && !picked.includes(s))
      .sort((a, b) => solDistance(a) - solDistance(b) || a.id - b.id);
    for (const s of settled) {
      if (picked.length >= 3) break;
      picked.push(s);
    }
  }
  return picked.map((s) => s.id);
}
