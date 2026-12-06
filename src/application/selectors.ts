/**
 * Pure UI projections of `GameState` (DESIGN.md §8, §10). During play every selector reads
 * only the command post's knowledge (`known`) and the player's own outstanding orders;
 * once the game is over (`done`) the post-game chronicle may reveal the true state.
 */
import { catalog } from "../content/catalog.ts";
import {
  commDelay,
  distance,
  estimatePopulationMillions,
  flight,
  HULLS,
  independent,
  kardashevIndex,
  selectInterstellarPropulsion,
  stageKey,
  stages,
  SWARM_STAGES,
  type CardKey,
  type FlightForecast,
  type GameState,
  type HistoryLine,
  type HullId,
  type Lineage,
  type PolicyMode,
  type PropulsionId,
  type ScheduledEvent,
  type Site,
  type Star,
  type StageKey,
  type SystemId,
} from "../domain/game.ts";

/** Site as seen by the UI: knowledge during play, truth after the game. */
const view = (g: GameState, s: Star): Site => (g.done ? s.site : s.known);

export interface Summary {
  readonly command: {
    readonly id: SystemId;
    readonly name: string;
    readonly industry: number;
    readonly science: number;
  };
  /** Known (or true, when done) per-turn output summed over settled systems. */
  readonly production: { readonly industry: number; readonly science: number };
  readonly population: number;
  readonly settled: number;
  readonly independent: number;
  readonly stagnant: number;
  readonly kardashev: number | null;
  readonly truth: boolean;
}

export function selectSummary(g: GameState): Summary {
  const home = g.stars[g.command]!;
  const sites = g.stars.map((s) => view(g, s)).filter((p) => p.hab);
  return {
    command: { id: home.id, name: home.name, industry: home.site.i, science: home.site.s },
    production: {
      industry: sites.reduce((a, p) => a + p.industry, 0),
      science: sites.reduce((a, p) => a + p.research, 0),
    },
    population: estimatePopulationMillions(sites),
    settled: sites.length,
    independent: sites.filter(independent).length,
    stagnant: sites.filter((p) => p.stagnant).length,
    kardashev: kardashevIndex(sites),
    truth: g.done,
  };
}

export interface Megastructure {
  readonly id: SystemId;
  readonly name: string;
  readonly kind: "oneill" | "swarm";
  /** Swarm: captured fraction of stellar output (0–1). O'Neill: 1 once inhabited. */
  readonly progress: number;
  /** Swarm: completed stages (0–4). O'Neill: 1. */
  readonly stage: number;
  readonly stages: number;
  readonly active: boolean;
  readonly received: number;
}

export function selectMegastructures(g: GameState): Megastructure[] {
  const out: Megastructure[] = [];
  for (const s of g.stars) {
    const p = view(g, s);
    if (p.hab && p.artificialHab)
      out.push({
        id: s.id,
        name: s.name,
        kind: "oneill",
        progress: 1,
        stage: 1,
        stages: 1,
        active: !p.stagnant,
        received: s.received,
      });
    if (p.project || p.swarm > 0)
      out.push({
        id: s.id,
        name: s.name,
        kind: "swarm",
        progress: p.swarm,
        stage: SWARM_STAGES.filter((x) => p.swarm >= x).length,
        stages: SWARM_STAGES.length,
        active: p.project && p.swarm < 1 && !p.stagnant,
        received: s.received,
      });
  }
  return out;
}

export interface PropulsionOption {
  readonly hull: HullId;
  readonly hullName: string;
  readonly propulsion: PropulsionId | null;
  readonly beta: number | null;
  readonly travelYears: number | null;
  readonly properYears: number | null;
  readonly arrival: number | null;
  /** Earliest reception year of the arrival report at the command post. */
  readonly report: number | null;
}

export interface PendingOrder {
  readonly kind: ScheduledEvent["kind"];
  readonly key: CardKey;
  readonly name: string;
  readonly at: number;
  readonly waiting: boolean;
  readonly policies?: readonly PolicyMode[];
}

export interface StarView {
  readonly star: Star;
  readonly site: Site;
  readonly stage: string;
  readonly stageKey: StageKey;
  readonly isCommand: boolean;
  readonly distance: number;
  /** One-way light-speed message delay from the command post. */
  readonly messageYears: number;
  readonly received: number;
  readonly reserved: boolean;
  readonly flights: FlightForecast[];
  readonly orders: PendingOrder[];
  readonly policies: PendingOrder[];
  readonly propulsion: PropulsionOption[];
  /** Whether star characteristics (type, resources, habitability) are known. */
  readonly characterized: boolean;
}

/** Events the player issued and therefore knows about (or every event after the game). */
const visible = (g: GameState, e: ScheduledEvent): boolean => g.done || !e.auto;

export function selectStarView(g: GameState, id: number): StarView | null {
  const star = g.stars[id];
  if (!star) return null;
  const home = g.stars[g.command]!;
  const site = view(g, star);
  const d = distance(home, star);
  const toOrder = (e: ScheduledEvent, waiting: boolean): PendingOrder => ({
    kind: e.kind,
    key: e.key,
    name: catalog[e.key].name,
    at: e.at,
    waiting,
    ...(e.policies ? { policies: e.policies } : {}),
  });
  const orders = [
    ...g.queue
      .filter((e) => e.kind === "order" && e.to === star.id && visible(g, e))
      .map((e) => toOrder(e, false)),
    ...(g.done ? g.waiting.filter((e) => e.to === star.id).map((e) => toOrder(e, true)) : []),
  ];
  const policies = g.queue
    .filter((e) => e.kind === "policy" && e.to === star.id && visible(g, e))
    .map((e) => toOrder(e, false));
  const hulls: HullId[] = ["shuttle", "scout", "colony", "replicator"];
  const propulsion = hulls.map((hull): PropulsionOption => {
    const spec = star.id === home.id ? null : selectInterstellarPropulsion(home.site.tech, hull);
    if (!spec)
      return {
        hull,
        hullName: HULLS[hull].name,
        propulsion: null,
        beta: null,
        travelYears: null,
        properYears: null,
        arrival: null,
        report: null,
      };
    const f = flight(d, spec.beta);
    const arrival = g.year + f.years;
    return {
      hull,
      hullName: HULLS[hull].name,
      propulsion: spec.id,
      beta: spec.beta,
      travelYears: f.years,
      properYears: f.proper,
      arrival,
      report: arrival + commDelay(d, home.site.tech),
    };
  });
  return {
    star,
    site,
    stage: stages(site),
    stageKey: stageKey(site),
    isCommand: star.id === home.id,
    distance: d,
    messageYears: star.id === home.id ? 0 : commDelay(d, home.site.tech),
    received: star.received,
    reserved: g.reserved.includes(star.id),
    flights: g.flights.filter((f) => f.to === star.id),
    orders,
    policies,
    propulsion,
    characterized: star.id === 0 || site.observed || site.survey,
  };
}

export interface Chronicle {
  /** Farthest known (or true, when done) surveyed distance from Sol in light years. */
  readonly farthest: number;
  readonly lineages: Lineage[];
  readonly growth: readonly number[];
  readonly flights: FlightForecast[];
  readonly queue: PendingOrder[];
  readonly history: HistoryLine[];
  readonly overtakes: number;
  readonly truth: boolean;
}

export function selectChronicle(g: GameState): Chronicle {
  const sol = g.stars[0]!;
  const reached = g.stars.filter((s) => view(g, s).survey).map((s) => distance(sol, s));
  return {
    farthest: Math.max(0, ...reached),
    lineages: g.lineages.filter((l) => g.done || l.id === 0 || g.stars[l.home]!.known.civ === l.id),
    growth: g.growth,
    flights: g.flights,
    queue: g.queue
      .filter((e) => e.kind !== "notice" && visible(g, e))
      .map((e) => ({
        kind: e.kind,
        key: e.key,
        name: catalog[e.key].name,
        at: e.at,
        waiting: false,
      })),
    history: g.done ? g.history : g.history.filter((h) => !h.trueEvent),
    overtakes: g.overtakes,
    truth: g.done,
  };
}
