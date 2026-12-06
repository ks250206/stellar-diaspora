/**
 * Single import surface of the domain for the UI, persistence and tests.
 */
import type { CardInstance, GameState } from "./types.ts";

export * from "./types.ts";
export { seedRng, nextUint32, nextFloat, rngEquals } from "./simulation/rng.ts";
export {
  PROPULSIONS,
  HULLS,
  isCompatible,
  selectInterstellarPropulsion,
  distance,
  flight,
  commDelay,
  kardashevIndex,
  estimatePopulationMillions,
  type PropulsionSpec,
  type HullSpec,
} from "./physics/physics.ts";
export {
  GALAXY_SIZE,
  NEARBY_STARS,
  emptySite,
  generateGalaxy,
  stages,
  stageKey,
  byDistance,
  type StageKey,
} from "./galaxy/galaxy.ts";
export {
  BASIC_KEYS,
  BUY_LIMIT,
  MARKET_SIZE,
  PROGRESSION,
  effectOf,
  hullOf,
  unlocked,
  hasCard,
  ownedCount,
  buyReason,
  playReason,
  pendingOrders,
  overtakeAllowed,
  fillMarket,
} from "./cards/cards.ts";
export {
  independent,
  policyReason,
  policyName,
  describePolicies,
  POLICY_MODES,
  AUTONOMOUS_POLICIES,
  AUTO_LAUNCH_BUDGET,
  AUTO_ACTION_BUDGET,
  MAX_SLOTS,
  UPKEEP,
  STAGE_DELAYS,
  SWARM_STAGES,
} from "./civilization/civilization.ts";
export {
  era,
  stepYears,
  limits,
  goals,
  win,
  earthlessGoals,
  earthlessSites,
  MAX_TURNS,
  ERA_YEARS,
} from "./scenarios/earthless.ts";
export {
  newGame,
  reduce,
  reduceTransition,
  cmdShapeReason,
  HAND_SIZE,
  INITIAL_MARKET,
} from "./simulation/engine.ts";
export { KIND_PRIORITY, compareEvents, MISSION_KEYS, SURVEY_KEYS } from "./simulation/kernel.ts";

/** Compatibility aliases for the v1 UI. */
export type State = GameState;
export type Instance = CardInstance;
