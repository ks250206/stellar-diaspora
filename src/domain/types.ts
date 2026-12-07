export type SystemId = number & { readonly __brand: "SystemId" };
export type CardInstanceId = number & { readonly __brand: "CardInstanceId" };
export type CivilizationId = number & { readonly __brand: "CivilizationId" };
export type EventSeq = number & { readonly __brand: "EventSeq" };
export type LightYears = number & { readonly __brand: "LightYears" };
export type Year = number & { readonly __brand: "Year" };
export type Beta = number & { readonly __brand: "Beta" };

export const asSystemId = (n: number): SystemId => n as SystemId;
export const asCardInstanceId = (n: number): CardInstanceId => n as CardInstanceId;
export const asCivId = (n: number): CivilizationId => n as CivilizationId;
export const asEventSeq = (n: number): EventSeq => n as EventSeq;
export const asLightYears = (n: number): LightYears => n as LightYears;
export const asYear = (n: number): Year => n as Year;
export const asBeta = (n: number): Beta => n as Beta;

export type RngState = readonly [number, number, number, number];

/** Three ship/expedition capability axes (replaces accumulated currency). */
export interface Stats {
  readonly industry: number;
  readonly science: number;
  readonly habitat: number;
}

export type CardTag =
  | "mining"
  | "automation"
  | "solar"
  | "habitat_tech"
  | "gravity"
  | "ai"
  | "propulsion"
  | "optics"
  | "comm"
  | "quantum"
  | "mind"
  | "materials";

export type CardOrigin = "starter" | "reward" | "evolved";

export type CardArt = "industry" | "science" | "ship" | "drive" | "habitat";

export type CivArchetype = "industrial" | "ai" | "scientific" | "colony" | "digital";

export type MegastructureId =
  | "oneill"
  | "dyson_swarm"
  | "replicator_net"
  | "interferometer"
  | "matrioshka"
  | "ringworld";

export type VictoryRoute = "diaspora" | "replicator" | "megastructure" | "transcendence";

export type ResearchTrack = "propulsion" | "hull" | "comms";

export type CardKey =
  // Starter deck cards
  | "orbital_factory"
  | "construction_bots"
  | "survey_optics"
  | "life_support"
  | "fusion_thruster"
  | "seed_ai"
  // Expedition reward cards
  | "asteroid_miner"
  | "solar_collector"
  | "centrifuge_ring"
  | "autonomous_foundry"
  | "deep_telescope"
  | "laser_comm"
  | "laser_sail"
  | "antimatter_drive"
  | "cryo_ark"
  | "quantum_core"
  | "carbon_truss"
  | "neural_uplink"
  | "nanoforge"
  | "archive_vault"
  | "hazard_shield"
  | "relay_buoy"
  // Evolved cards sent back centuries later by planted off-Earth civilizations
  | "evolved_swarm_mind"
  | "evolved_star_forge"
  | "evolved_void_biome"
  | "evolved_tachyon_math"
  | "evolved_post_bio"
  | "evolved_self_seed";

export interface CardDefinition {
  readonly key: CardKey;
  readonly name: string;
  readonly en: string;
  readonly origin: CardOrigin;
  readonly art: CardArt;
  /** Capability values contributed when slotted into an expedition ship. */
  readonly stats: Stats;
  /** Flexible capability bonus automatically applied to the largest deficit on a target. */
  readonly flex: number;
  /** Ship mass contribution (heavier builds cruise slightly slower unless offset by propulsion). */
  readonly mass: number;
  /** Additive cruise speed bonus in units of c (0 for non-propulsion cards). */
  readonly speedBonus: number;
  /** Scan precision gained when spent on Observe action. */
  readonly scanBonus: number;
  /** Research points gained when spent on Research action. */
  readonly researchBonus: number;
  /** Hazard mitigation rating against dangerous star activity. */
  readonly hazardShield: number;
  readonly tags: readonly CardTag[];
  /** Archetype formed when this card is permanently planted on a settled star. */
  readonly seedTrait: CivArchetype;
  /** Candidate evolved cards a planted civilization using this card can transmit back later. */
  readonly evolvesTo: readonly CardKey[];
  readonly text: string;
}

export interface CardInstance {
  readonly id: CardInstanceId;
  readonly key: CardKey;
}

export type StarPhenomenon =
  | "mineral"
  | "ocean"
  | "ruins"
  | "flare"
  | "library"
  | "silence"
  | "binary"
  | "ice_moon";

export type StarHazard = "none" | "flare" | "debris" | "anomaly" | "gravity_well";

export interface ScanHypothesis {
  readonly phenomenon: StarPhenomenon;
  readonly label: string;
  /** Percentage 0–100 summing to 100 across hypotheses. */
  readonly probability: number;
}

export interface StarTruth {
  readonly phenomenon: StarPhenomenon;
  readonly hazard: StarHazard;
  readonly hazardLevel: number; // 0..3
  readonly req: Stats;
  readonly richness: number; // 1..3
  readonly habitable: boolean;
  readonly rewardPool: readonly CardKey[];
}

export interface MegastructureRecord {
  readonly id: MegastructureId;
  readonly starId: SystemId;
  /** True local 0..1 progress (e.g. Dyson swarm 0.01 -> 0.1 -> 0.5 -> 1.0, others 0.5 -> 1.0). */
  progress: number;
  completed: boolean;
  startedYear: Year;
  completedYear?: Year;
  /**
   * Progress Earth has received at light speed (DESIGN.md §6.4); null while the news of the
   * groundbreaking is still in transit. Route progress and the victory check read this.
   */
  knownProgress: number | null;
}

export type StarStatus = "unexplored" | "surveyed" | "settled" | "evolved";

export interface Star {
  readonly id: SystemId;
  readonly name: string;
  readonly en: string;
  readonly xyz: readonly [number, number, number];
  readonly type: "M" | "K" | "G" | "F" | "A";
  /** Hidden truth resolved on arrival or revealed gradually by observation. */
  readonly truth: StarTruth;
  /** 0 = coarse probabilities, 1 = narrowed probabilities + approximate req, 2 = exact truth known. */
  scanLevel: 0 | 1 | 2;
  hypotheses: ScanHypothesis[];
  status: StarStatus;
  plantedCards: CardKey[];
  tags: CardTag[];
  civId: CivilizationId | null;
  archetype: CivArchetype | null;
  selfSustaining: boolean;
  hasArchive: boolean;
  /** Opened by a replicator ship rather than an Earth expedition (true local fact). */
  autoSeeded: boolean;
  /** Earth year of the last information received from this system. */
  received: Year;
}

export interface Expedition {
  readonly id: EventSeq;
  readonly from: SystemId;
  readonly to: SystemId;
  readonly cards: readonly CardInstance[];
  readonly stats: Stats;
  readonly flex: number;
  readonly hazardShield: number;
  readonly beta: Beta;
  readonly properYears: number;
  readonly departure: Year;
  readonly arrival: Year;
  readonly report: Year;
  readonly risky: boolean;
  arrived: boolean;
  reported: boolean;
  /** This ship arrived before an earlier-launched ship to the same star (後発先着). */
  overtook: boolean;
  /** A later-launched, faster ship reached the star first; this one can only salvage. */
  overtaken: boolean;
  succeeded?: boolean;
}

export interface PendingOutcome {
  readonly id: EventSeq;
  readonly expeditionId: EventSeq;
  readonly starId: SystemId;
  readonly outcome: "success" | "partial";
  readonly overtook: boolean;
  readonly storyTitle: string;
  readonly storyBody: string;
  readonly summary: string;
  /** 3-option new card rewards (partial outcomes still grant 2–3 lighter/intel options). */
  readonly rewardOptions: readonly CardKey[];
  /** Expedition cards eligible to be permanently planted to found/evolve a civilization here. */
  readonly plantableCards: readonly CardInstance[];
  readonly canPlant: boolean;
}

export interface EvolvedGift {
  readonly id: EventSeq;
  readonly fromStar: SystemId;
  readonly civId: CivilizationId;
  readonly archetype: CivArchetype;
  readonly cardKey: CardKey;
  readonly sentYear: Year;
  readonly receivedYear: Year;
  readonly title: string;
  readonly body: string;
}

export interface Civilization {
  readonly id: CivilizationId;
  readonly parent: CivilizationId;
  readonly home: SystemId;
  readonly archetype: CivArchetype;
  readonly foundedYear: Year;
  readonly seedCard: CardKey;
  evolvedSent: number;
  autonomyCount: number;
}

/**
 * `arrival`, `mega_step` and `auto_seed` happen at the star in true local time; `report`,
 * `evolution` and `intel` are light-speed receptions on Earth. `intel` carries news of a
 * local event (replicator landing, construction step) that Earth did not schedule itself.
 */
export type ScheduledEventKind =
  | "arrival"
  | "report"
  | "evolution"
  | "mega_step"
  | "auto_seed"
  | "intel";

/** What an `intel` reception tells Earth. */
export type IntelTopic = "auto_seed" | "megastructure";

export interface ScheduledEvent {
  readonly kind: ScheduledEventKind;
  readonly at: Year;
  readonly seq: EventSeq;
  readonly starId: SystemId;
  readonly expeditionId?: EventSeq;
  readonly civId?: CivilizationId;
  readonly megaId?: MegastructureId;
  readonly cardKey?: CardKey;
  readonly fromStar?: SystemId;
  /** Local year a transmission (evolution, intel) left its star. */
  readonly sentYear?: Year;
  readonly topic?: IntelTopic;
  /** Megastructure progress carried by `intel` (0 = groundbreaking, 1 = completion). */
  readonly progress?: number;
}

export interface HistoryLine {
  readonly year: Year;
  readonly text: string;
  readonly trueEvent?: boolean;
}

export interface ResearchProgress {
  /** Level 0..3 -> raises base cruise beta (0.10 -> 0.16 -> 0.24 -> 0.35). */
  propulsion: number;
  propulsionXp: number;
  /** Level 0..2 -> raises max cards per expedition (3 -> 4 -> 5) & max concurrent slots (2 -> 3). */
  hull: number;
  hullXp: number;
  /** Level 0..2 -> reduces comm overhead (2.0y -> 0.5y -> 0.1y) & boosts scan accuracy. */
  comms: number;
  commsXp: number;
}

export interface MegastructureRecipe {
  readonly id: MegastructureId;
  readonly name: string;
  readonly en: string;
  readonly description: string;
  /** Each inner array is an OR-group; ALL groups must be satisfied (tag-based combo, not fixed card names). */
  readonly requiredTagGroups: readonly (readonly CardTag[])[];
  /** Optional prerequisite megastructure already present in the star/network. */
  readonly requiresMega?: MegastructureId;
  /** If true, tags are checked across the entire settled network rather than a single star. */
  readonly networkWide?: boolean;
  /** Minimum settled stars with the first tag group when networkWide is true. */
  readonly minStars?: number;
  /** Power output equivalent in Watts at 100% completion for Kardashev scale. */
  readonly powerWatts: number;
}

export type DomainEvent =
  | {
      readonly kind: "expedition_launched";
      readonly year: Year;
      readonly expeditionId: EventSeq;
      readonly to: SystemId;
      readonly beta: Beta;
      readonly risky: boolean;
    }
  | {
      readonly kind: "star_observed";
      readonly year: Year;
      readonly starId: SystemId;
      readonly scanLevel: 0 | 1 | 2;
    }
  | {
      readonly kind: "research_progressed";
      readonly year: Year;
      readonly track: ResearchTrack;
      readonly level: number;
    }
  | {
      readonly kind: "card_held";
      readonly year: Year;
      readonly cardId: CardInstanceId;
      readonly held: boolean;
    }
  | { readonly kind: "time_jumped"; readonly fromYear: Year; readonly toYear: Year }
  | {
      readonly kind: "expedition_arrived";
      readonly year: Year;
      readonly expeditionId: EventSeq;
      readonly starId: SystemId;
      readonly succeeded: boolean;
      readonly overtook: boolean;
    }
  | {
      readonly kind: "overtake_arrived";
      readonly year: Year;
      readonly expeditionId: EventSeq;
      readonly starId: SystemId;
      readonly beta: Beta;
    }
  | {
      readonly kind: "report_received";
      readonly year: Year;
      readonly outcomeId: EventSeq;
      readonly starId: SystemId;
      readonly outcome: "success" | "partial";
    }
  | {
      readonly kind: "outcome_resolved";
      readonly year: Year;
      readonly starId: SystemId;
      readonly rewardKey: CardKey;
      readonly plantedKey?: CardKey;
    }
  | {
      readonly kind: "civilization_seeded";
      readonly year: Year;
      readonly civId: CivilizationId;
      readonly starId: SystemId;
      readonly archetype: CivArchetype;
      readonly cardKey: CardKey;
    }
  | {
      readonly kind: "evolution_received";
      readonly year: Year;
      readonly civId: CivilizationId;
      readonly cardKey: CardKey;
    }
  | {
      readonly kind: "megastructure_started";
      readonly year: Year;
      readonly megaId: MegastructureId;
      readonly starId: SystemId;
    }
  | {
      readonly kind: "megastructure_completed";
      readonly year: Year;
      readonly megaId: MegastructureId;
      readonly starId: SystemId;
    }
  | {
      readonly kind: "auto_seeded";
      readonly year: Year;
      readonly fromStar: SystemId;
      readonly toStar: SystemId;
      readonly civId: CivilizationId;
    }
  | {
      readonly kind: "intel_received";
      readonly year: Year;
      readonly sentYear: Year;
      readonly starId: SystemId;
      readonly topic: IntelTopic;
      readonly megaId?: MegastructureId;
      readonly progress?: number;
    }
  | {
      readonly kind: "game_ended";
      readonly year: Year;
      readonly won: boolean;
      readonly route: VictoryRoute | null;
    };

export type Cmd =
  | { readonly kind: "launch"; readonly cardIds: readonly number[]; readonly target: number }
  | { readonly kind: "observe"; readonly cardId: number; readonly target: number }
  | { readonly kind: "research"; readonly cardId: number; readonly track: ResearchTrack }
  | { readonly kind: "hold"; readonly cardId: number }
  | { readonly kind: "advance" }
  | {
      readonly kind: "resolveOutcome";
      readonly outcomeId: number;
      readonly rewardIndex: number;
      readonly plantCardId?: number;
    }
  | { readonly kind: "ackGift"; readonly giftId: number; readonly accept: boolean };

export interface GameState {
  readonly version: 3;
  readonly scenarioId: "stellar-diaspora-2";
  readonly ruleset: "hard-sf";
  readonly seed: number;
  rng: RngState;
  /** Number of planning cycles / decision beats taken. */
  cycle: number;
  year: Year;
  readonly deadlineYear: Year;
  serial: number;
  hand: CardInstance[];
  heldIds: CardInstanceId[];
  deck: CardInstance[];
  discard: CardInstance[];
  /** Cards currently carried aboard active expeditions (return on report unless planted). */
  transit: CardInstance[];
  /** Cards permanently planted onto stars to seed civilizations & megastructure combos. */
  planted: CardInstance[];
  stars: Star[];
  /** Featured 3 recommended nearby targets (star IDs) refreshed each cycle for quick tactical focus. */
  featuredTargets: SystemId[];
  expeditions: Expedition[];
  queue: ScheduledEvent[];
  pendingOutcomes: PendingOutcome[];
  pendingGifts: EvolvedGift[];
  civilizations: Civilization[];
  megastructures: MegastructureRecord[];
  research: ResearchProgress;
  /** Evolved & alien cards received over the run. */
  evolvedReceived: number;
  overtakes: number;
  history: HistoryLine[];
  commands: Cmd[];
  growth: { readonly year: Year; readonly count: number }[];
  done: boolean;
  won: boolean;
  victoryRoute: VictoryRoute | null;
}

export type Transition =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly DomainEvent[] }
  | { readonly ok: false; readonly reason: string };
