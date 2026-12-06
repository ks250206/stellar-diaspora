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

export type Resource = Readonly<{
  industry: number;
  science: number;
}>;

export type Kind = "resource" | "research" | "facility" | "ship" | "policy" | "project";

export type TechId = "fusion" | "laser" | "laser_sail" | "antimatter";

export type FacilityId =
  | "moon"
  | "mine"
  | "factory"
  | "lab"
  | "scope"
  | "habitat"
  | "yard"
  | "archive";

export type HullId = "shuttle" | "scout" | "colony" | "replicator";

export type PropulsionId = "chemical" | "fusion" | "laser_sail" | "antimatter";

export type PolicyMode = "expand" | "research" | "habitat" | "build" | "archive";

export type CardEffect =
  | { readonly kind: "gain"; readonly resource: Resource }
  | { readonly kind: "unlock"; readonly techId: TechId }
  | { readonly kind: "install"; readonly facilityId: FacilityId; readonly solarOnly?: boolean }
  | {
      readonly kind: "launch";
      readonly hullId: HullId;
      readonly solarSurveyBonus?: Resource;
    }
  | { readonly kind: "setPolicy"; readonly policyKind: "charter" | "directive" }
  | { readonly kind: "startProject"; readonly projectId: "dyson_swarm" };

export type CardKey =
  | "industry"
  | "science"
  | "shuttle"
  | "industry3"
  | "science2"
  | "moon"
  | "mine"
  | "factory"
  | "scope"
  | "fusion"
  | "laser"
  | "laser_sail"
  | "antimatter"
  | "scout"
  | "colony"
  | "habitat"
  | "yard"
  | "probe"
  | "archive"
  | "directive"
  | "charter"
  | "swarm"
  | "lab";

export interface CardDefinition {
  readonly name: string;
  readonly en: string;
  readonly kind: Kind;
  readonly cost: readonly [number, number];
  readonly text: string;
  readonly art: "industry" | "science" | "ship" | "drive" | "habitat";
  readonly needs?: TechId | "factory" | "yard";
  readonly effect: CardEffect;
}

export interface CardInstance {
  readonly id: CardInstanceId;
  readonly key: CardKey;
}

export interface Site {
  i: number;
  s: number;
  hab: boolean;
  artificialHab: boolean;
  archive: boolean;
  industry: number;
  research: number;
  survey: boolean;
  observed: boolean;
  factory: boolean;
  yard: boolean;
  rep: boolean;
  repStage: number; // 0: none, 1: mining/factory, 2: hab/archive, 3: yard/replicator
  nextGeneration: boolean;
  civ: CivilizationId;
  cool: number;
  swarm: number;
  project: boolean;
  tech: TechId[];
  slots: number;
  stagnant: boolean;
  policies: PolicyMode[];
  policyCapacity: number;
}

export interface Star {
  readonly id: SystemId;
  readonly name: string;
  readonly en: string;
  xyz: [number, number, number];
  readonly type: "M" | "K" | "G" | "F" | "A";
  readonly rich: number;
  readonly habitable: boolean;
  readonly signal: number;
  site: Site;
  known: Site;
  received: Year;
}

export type ScheduledEventKind =
  | "arrival"
  | "tech"
  | "order"
  | "policy"
  | "build"
  | "transfer"
  | "notice";

export interface ScheduledEvent {
  readonly kind: ScheduledEventKind;
  readonly at: Year;
  readonly seq: EventSeq;
  readonly from: SystemId;
  readonly to: SystemId;
  readonly key: CardKey;
  readonly card: CardInstanceId;
  readonly auto: boolean;
  readonly parent: CivilizationId;
  readonly beta?: Beta;
  readonly stage?: number;
  readonly policies?: readonly PolicyMode[];
  data?: Site;
  observedIds?: SystemId[];
  cargoTech?: TechId[];
}

export interface FlightForecast {
  readonly id: EventSeq;
  readonly from: SystemId;
  readonly to: SystemId;
  readonly key: CardKey;
  readonly hull: HullId;
  readonly propulsion: PropulsionId;
  readonly beta: Beta;
  readonly departure: Year;
  readonly arrival: Year;
  readonly report: Year;
  readonly properYears: number;
}

export interface HistoryLine {
  readonly year: Year;
  readonly text: string;
  readonly trueEvent?: boolean;
}

export interface Lineage {
  readonly id: CivilizationId;
  readonly parent: CivilizationId;
  readonly year: Year;
  readonly home: SystemId;
}

export type DomainEvent =
  | {
      readonly kind: "card_played";
      readonly year: Year;
      readonly cardId: CardInstanceId;
      readonly key: CardKey;
      readonly target: SystemId;
    }
  | { readonly kind: "card_bought"; readonly year: Year; readonly key: CardKey }
  | {
      readonly kind: "card_retired";
      readonly year: Year;
      readonly cardId: CardInstanceId;
      readonly key: CardKey;
    }
  | {
      readonly kind: "tech_researched";
      readonly year: Year;
      readonly techId: TechId;
      readonly atSystem: SystemId;
    }
  | {
      readonly kind: "tech_received";
      readonly year: Year;
      readonly techId: TechId;
      readonly atSystem: SystemId;
    }
  | {
      readonly kind: "mission_launched";
      readonly year: Year;
      readonly from: SystemId;
      readonly to: SystemId;
      readonly key: CardKey;
      readonly beta: Beta;
      readonly auto: boolean;
    }
  | {
      readonly kind: "mission_arrived";
      readonly year: Year;
      readonly to: SystemId;
      readonly key: CardKey;
      readonly overtaken: boolean;
    }
  | {
      readonly kind: "overtake_arrived";
      readonly year: Year;
      readonly to: SystemId;
      readonly key: CardKey;
      readonly beta: Beta;
    }
  | {
      readonly kind: "replicator_stage";
      readonly year: Year;
      readonly to: SystemId;
      readonly stage: number;
    }
  | {
      readonly kind: "facility_installed";
      readonly year: Year;
      readonly to: SystemId;
      readonly key: CardKey;
    }
  | {
      readonly kind: "order_queued";
      readonly year: Year;
      readonly to: SystemId;
      readonly key: CardKey;
    }
  | {
      readonly kind: "policy_updated";
      readonly year: Year;
      readonly to: SystemId;
      readonly policies: readonly PolicyMode[];
    }
  | {
      readonly kind: "lineage_branched";
      readonly year: Year;
      readonly civId: CivilizationId;
      readonly home: SystemId;
    }
  | {
      readonly kind: "discovery_received";
      readonly year: Year;
      readonly systemId: SystemId;
      readonly storyIndex: number;
    }
  | {
      readonly kind: "discovery_resolved";
      readonly year: Year;
      readonly systemId: SystemId;
      readonly choiceIndex: number;
    }
  | {
      readonly kind: "swarm_stage";
      readonly year: Year;
      readonly systemId: SystemId;
      readonly capture: number;
    }
  | { readonly kind: "site_stagnated"; readonly year: Year; readonly systemId: SystemId }
  | { readonly kind: "command_transferred"; readonly year: Year; readonly to: SystemId }
  | { readonly kind: "turn_ended"; readonly year: Year; readonly turn: number }
  | { readonly kind: "game_ended"; readonly year: Year; readonly won: boolean };

export type Cmd =
  | { readonly kind: "play"; readonly id: number; readonly target: number }
  | { readonly kind: "buy"; readonly key: CardKey }
  | { readonly kind: "retire"; readonly id: number }
  | { readonly kind: "choice"; readonly n: number }
  | { readonly kind: "policy"; readonly target: number; readonly policies: readonly PolicyMode[] }
  | { readonly kind: "end" }
  | { readonly kind: "command"; readonly target: number };

export interface GameState {
  readonly version: 2;
  readonly scenarioId: "earthless-humanity";
  readonly ruleset: "hard-sf";
  readonly seed: number;
  rng: RngState;
  turn: number;
  year: Year;
  serial: number;
  hand: CardInstance[];
  deck: CardInstance[];
  discard: CardInstance[];
  played: CardInstance[];
  permanent: CardInstance[];
  retired: CardInstance[];
  transit: CardInstance[];
  market: (CardKey | null)[];
  buys: number;
  retiredThisTurn: boolean;
  stars: Star[];
  queue: ScheduledEvent[];
  reserved: SystemId[];
  flights: FlightForecast[];
  waiting: ScheduledEvent[];
  choices: SystemId[];
  history: HistoryLine[];
  commands: Cmd[];
  chain: boolean;
  lineages: Lineage[];
  command: SystemId;
  done: boolean;
  growth: number[];
  overtakes: number;
}

export type Transition =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly DomainEvent[] }
  | { readonly ok: false; readonly reason: string };
