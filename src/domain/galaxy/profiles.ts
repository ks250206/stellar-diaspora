/**
 * Requirement and hazard profiles shared by star generation (truth) and the player's
 * estimates (hypotheses). Distance from Sol is always known, so a hypothesis about the
 * phenomenon is enough to estimate what an expedition must bring (DESIGN.md §5).
 */
import type { CardKey, StarHazard, StarPhenomenon, Stats } from "../types.ts";

export const PHENOMENA: readonly StarPhenomenon[] = [
  "mineral",
  "ocean",
  "ruins",
  "flare",
  "library",
  "silence",
  "binary",
  "ice_moon",
];

export const HAZARDS: readonly StarHazard[] = [
  "none",
  "flare",
  "debris",
  "anomaly",
  "gravity_well",
];

/** Distance tiers (ly from Sol): <6, <9, <12.5, <20, <30, beyond. */
export const TIER_LIMITS: readonly number[] = [6, 9, 12.5, 20, 30];

/** Total capability points demanded by a star of each tier. */
export const REQ_TOTAL: readonly number[] = [5, 7, 9, 11, 13, 15];

/** Typical hazard level per tier when the star has a hazard at all. */
export const HAZARD_BASE: readonly number[] = [0, 1, 1, 2, 2, 3];

export function tierOf(distanceLy: number): number {
  let t = 0;
  while (t < TIER_LIMITS.length && distanceLy >= TIER_LIMITS[t]!) t++;
  return t;
}

/** Industry / science / habitat share of the requirement for each phenomenon. */
export const PHENOMENON_PROFILE: Readonly<Record<StarPhenomenon, Stats>> = {
  mineral: { industry: 0.7, science: 0.1, habitat: 0.2 },
  ocean: { industry: 0.1, science: 0.2, habitat: 0.7 },
  ruins: { industry: 0.45, science: 0.45, habitat: 0.1 },
  flare: { industry: 0.2, science: 0.6, habitat: 0.2 },
  library: { industry: 0, science: 0.75, habitat: 0.25 },
  silence: { industry: 0.25, science: 0.65, habitat: 0.1 },
  binary: { industry: 0.5, science: 0.4, habitat: 0.1 },
  ice_moon: { industry: 0.35, science: 0.15, habitat: 0.5 },
};

/** Hazard most often found together with each phenomenon. */
export const TYPICAL_HAZARD: Readonly<Record<StarPhenomenon, StarHazard>> = {
  mineral: "debris",
  ocean: "none",
  ruins: "none",
  flare: "flare",
  library: "anomaly",
  silence: "anomaly",
  binary: "gravity_well",
  ice_moon: "none",
};

/** Reward cards that fit each phenomenon (DESIGN.md §5: 現象に応じた技術). */
export const PHENOMENON_REWARDS: Readonly<Record<StarPhenomenon, readonly CardKey[]>> = {
  mineral: ["asteroid_miner", "autonomous_foundry", "nanoforge", "carbon_truss"],
  ocean: ["centrifuge_ring", "cryo_ark", "hazard_shield", "archive_vault"],
  ruins: ["autonomous_foundry", "archive_vault", "nanoforge", "quantum_core"],
  flare: ["solar_collector", "hazard_shield", "laser_sail", "antimatter_drive"],
  library: ["archive_vault", "quantum_core", "neural_uplink", "deep_telescope"],
  silence: ["laser_comm", "relay_buoy", "neural_uplink", "quantum_core"],
  binary: ["antimatter_drive", "laser_sail", "deep_telescope", "carbon_truss"],
  ice_moon: ["cryo_ark", "centrifuge_ring", "solar_collector", "asteroid_miner"],
};

/** Light salvage brought home by partial outcomes (DESIGN.md §5: 部分成果でも知見と軽量装備). */
export const SALVAGE_REWARDS: readonly CardKey[] = [
  "relay_buoy",
  "laser_sail",
  "carbon_truss",
  "laser_comm",
  "solar_collector",
];

/**
 * Splits `total` capability points by the phenomenon profile (largest remainder, stable
 * stat order), so every profile of the same tier demands the same total.
 */
export function profileReq(phenomenon: StarPhenomenon, tier: number): Stats {
  const total = REQ_TOTAL[Math.max(0, Math.min(REQ_TOTAL.length - 1, tier))]!;
  const share = PHENOMENON_PROFILE[phenomenon];
  const keys = ["industry", "science", "habitat"] as const;
  const raw = keys.map((k) => share[k] * total);
  const base = raw.map((x) => Math.floor(x));
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = keys
    .map((_, i) => i)
    .sort((a, b) => raw[b]! - base[b]! - (raw[a]! - base[a]!) || a - b);
  for (const i of order) {
    if (left <= 0) break;
    base[i]!++;
    left--;
  }
  return { industry: base[0]!, science: base[1]!, habitat: base[2]! };
}

/** Hazard level a player should expect for a phenomenon at a given tier. */
export function typicalHazardLevel(phenomenon: StarPhenomenon, tier: number): number {
  if (TYPICAL_HAZARD[phenomenon] === "none") return 0;
  return HAZARD_BASE[Math.max(0, Math.min(HAZARD_BASE.length - 1, tier))]!;
}
