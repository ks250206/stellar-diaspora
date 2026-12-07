/**
 * Standard scenario 「地球なき人類」 2.0 (DESIGN.md §1, §3): the 2050–3250 CE clock and
 * the four victory routes. `routeProgress` is the single source of truth shared by the
 * command-post UI and the victory check. Both read only what Earth has received at light
 * speed, so a route completes when Earth learns of it; Sol (`stars[0]`) never counts.
 */
import { victoryRouteLabels } from "../../content/catalog.ts";
import {
  isKnownAutoSeeded,
  isKnownCompleted,
  isKnownMega,
  knownSettledOffEarth,
} from "../knowledge.ts";
import type { GameState, MegastructureId, VictoryRoute } from "../types.ts";

export const SCENARIO_ID = "stellar-diaspora-2" as const;
export const RULESET = "hard-sf" as const;
export const START_YEAR = 2050;
export const DEADLINE_YEAR = 3250;

export const VICTORY_ROUTES: readonly VictoryRoute[] = [
  "diaspora",
  "replicator",
  "megastructure",
  "transcendence",
];
/** Tie-break when several routes complete in the same step: the rarer achievement wins. */
export const ROUTE_PRIORITY: readonly VictoryRoute[] = [
  "transcendence",
  "megastructure",
  "replicator",
  "diaspora",
];

/** Scenario thresholds, tuned with `pnpm simulate` across seeds. */
export const THRESHOLDS = {
  diasporaStars: 4,
  diasporaCivs: 3,
  diasporaArchetypes: 2,
  diasporaEvolved: 1,
  replicatorStars: 6,
  replicatorAutonomous: 3,
  megaCompleted: 2,
  megaSwarmPartial: 0.5,
  transcendenceEvolved: 3,
} as const;

export const STELLAR_SCALE: readonly MegastructureId[] = ["dyson_swarm", "ringworld", "matrioshka"];

export type RouteMetricKey =
  | "selfSustaining"
  | "civilizations"
  | "diversity"
  | "replicatorNet"
  | "autonomous"
  | "megaCompleted"
  | "stellarScale"
  | "observatory"
  | "evolvedReceived";

export interface RouteMetric {
  readonly key: RouteMetricKey;
  readonly label: string;
  readonly current: number;
  readonly target: number;
  readonly met: boolean;
}

export interface RouteProgress {
  readonly route: VictoryRoute;
  readonly name: string;
  readonly goal: string;
  readonly title: string;
  readonly metrics: readonly RouteMetric[];
  readonly complete: boolean;
  /** 0..1 average of the metric ratios, for progress bars. */
  readonly ratio: number;
}

function metric(key: RouteMetricKey, label: string, current: number, target: number): RouteMetric {
  return { key, label, current, target, met: current >= target };
}

function route(r: VictoryRoute, metrics: RouteMetric[]): RouteProgress {
  const label = victoryRouteLabels[r];
  const ratio =
    metrics.reduce((a, m) => a + Math.min(1, m.target > 0 ? m.current / m.target : 1), 0) /
    Math.max(1, metrics.length);
  return {
    route: r,
    name: label.name,
    goal: label.goal,
    title: label.title,
    metrics,
    complete: metrics.every((m) => m.met),
    ratio,
  };
}

/** Earth-known off-Earth counts used by every route. */
export function networkStats(g: GameState) {
  const offEarth = knownSettledOffEarth(g);
  const selfSustaining = offEarth.filter((s) => s.selfSustaining).length;
  const autonomous = offEarth.filter(isKnownAutoSeeded).length;
  const civs = new Set(offEarth.map((s) => s.civId)).size;
  const archetypes = new Set(offEarth.map((s) => s.archetype).filter((a) => a !== null)).size;
  const completed = g.megastructures.filter(isKnownCompleted);
  const swarm = g.megastructures
    .filter((m) => m.id === "dyson_swarm" && isKnownMega(m))
    .reduce((a, m) => Math.max(a, m.knownProgress ?? 0), 0);
  return { selfSustaining, autonomous, civs, archetypes, completed, swarm };
}

/** Progress of all four victory routes, in display order. */
export function routeProgress(g: GameState): RouteProgress[] {
  const T = THRESHOLDS;
  const n = networkStats(g);
  const completedIds = n.completed.map((m) => m.id);
  const diversity =
    g.evolvedReceived >= T.diasporaEvolved
      ? T.diasporaArchetypes
      : Math.min(T.diasporaArchetypes, n.archetypes);
  const stellar = n.completed.filter((m) => STELLAR_SCALE.includes(m.id)).length;
  // A half-built Dyson swarm already counts as one finished structure (DESIGN.md §6.1), so
  // the two metrics below are exactly the win rule and a winning state always reads 100%.
  const partialSwarm = n.swarm >= T.megaSwarmPartial && n.swarm < 1 ? 1 : 0;
  const observatory =
    completedIds.includes("interferometer") || completedIds.includes("matrioshka");
  return [
    route("diaspora", [
      metric("selfSustaining", "地球外の自立星系", n.selfSustaining, T.diasporaStars),
      metric("civilizations", "独立文明", n.civs, T.diasporaCivs),
      metric("diversity", "文明系統2種 または 進化通信の受信", diversity, T.diasporaArchetypes),
    ]),
    route("replicator", [
      metric(
        "replicatorNet",
        "自己複製網の完成",
        completedIds.includes("replicator_net") ? 1 : 0,
        1,
      ),
      metric("autonomous", "自己複製船が開いた星系", n.autonomous, T.replicatorAutonomous),
      metric("selfSustaining", "地球外の自立星系", n.selfSustaining, T.replicatorStars),
    ]),
    route("megastructure", [
      metric(
        "megaCompleted",
        "完成した巨大構造物（50%のスウォームを含む）",
        n.completed.length + partialSwarm,
        T.megaCompleted,
      ),
      metric(
        "stellarScale",
        "恒星規模の構造物（またはスウォーム50%）",
        stellar >= 1 || n.swarm >= T.megaSwarmPartial ? 1 : 0,
        1,
      ),
    ]),
    route("transcendence", [
      metric("observatory", "星間干渉計 または マトリョーシカ・ブレイン", observatory ? 1 : 0, 1),
      metric("evolvedReceived", "受信した進化技術", g.evolvedReceived, T.transcendenceEvolved),
    ]),
  ];
}

/** The completed route (ROUTE_PRIORITY breaks ties), or null. */
export function checkVictory(g: GameState): VictoryRoute | null {
  const done = routeProgress(g).filter((r) => r.complete);
  for (const r of ROUTE_PRIORITY) if (done.some((d) => d.route === r)) return r;
  return null;
}
