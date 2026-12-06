/**
 * Settlements, local economy, policies, staged self-replication, megastructures and
 * lineage branching (DESIGN.md §1, §6.1, §7). Industry is a per-system stock: nothing
 * here moves it between systems.
 */
import { catalog } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { distance, selectInterstellarPropulsion } from "../physics/physics.ts";
import {
  dock,
  launch,
  log,
  notice,
  retireTransit,
  schedule,
  union,
  type Ctx,
} from "../simulation/kernel.ts";
import {
  asCardInstanceId,
  asCivId,
  type CardKey,
  type CivilizationId,
  type GameState,
  type PolicyMode,
  type ScheduledEvent,
  type Site,
  type Star,
  type SystemId,
} from "../types.ts";

export const UPKEEP = 1;
export const MAX_SLOTS = 8;
/** Local materials consumed when a remote construction order is executed. */
export const LOCAL_BUILD_COST = 1;
/** Fixed automation budgets per turn; they never scale with the number of systems. */
export const AUTO_LAUNCH_BUDGET = 2;
export const AUTO_ACTION_BUDGET = 10;
export const AUTO_PROBE_COST = 3;
export const AUTO_SCOUT_COST = 2;
export const ARCHIVE_COST = 3;
export const HABITAT_BUFFER = 2;
export const REPLICATOR_COOLDOWN = 2;
/** Years from probe arrival to stage 1, stage 1→2, stage 2→3. */
export const STAGE_DELAYS = [15, 25, 40] as const;
export const STAGE3_COST = 2;
/** Materials and stores a colony vessel brings (new settlement or resupply). */
export const COLONY_SUPPLY = { industry: 6, science: 3 } as const;
export const SWARM_STAGES = [0.01, 0.1, 0.5, 1] as const;
export const SWARM_INDUSTRY = [1, 2, 3, 4] as const;
export const SWARM_COST = 3;
export const POLICY_MODES: readonly PolicyMode[] = [
  "expand",
  "research",
  "habitat",
  "build",
  "archive",
];
/** Policies an independent lineage runs by itself. */
export const AUTONOMOUS_POLICIES: readonly PolicyMode[] = ["expand", "build"];

/** Self-sustaining: local habitat, archive, production and research, and upkeep paid. */
export function independent(p: Site): boolean {
  return p.hab && p.archive && p.industry >= 1 && p.research >= 1 && !p.stagnant;
}

const buffer = (p: Site): number => (p.policies.includes("habitat") ? HABITAT_BUFFER : 0);
const stageDelay = (p: Site, base: number): number =>
  p.policies.includes("build") ? Math.round(base * 0.6) : base;

function nearest(g: GameState, from: SystemId, ok: (s: Star) => boolean, limit = 1): Star[] {
  const origin = g.stars[from]!;
  return g.stars
    .filter((s) => s.id !== from && ok(s))
    .map((s) => ({ s, d: distance(origin, s) }))
    .sort((a, b) => a.d - b.d || a.s.id - b.s.id)
    .slice(0, limit)
    .map((x) => x.s);
}

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

/** Validation for the `policy` command; "" when allowed. */
export function policyReason(g: GameState, target: number, policies: readonly unknown[]): string {
  if (g.done) return ja.errors.gameOver;
  const b = g.stars[target];
  if (!b || !Number.isInteger(target)) return ja.errors.selectTarget;
  const p = b.known;
  if (!p.hab) return ja.errors.needsHabitat;
  if (p.civ !== 0) return ja.errors.independentLocked;
  if (!Array.isArray(policies)) return ja.errors.unknownCommand;
  if (policies.some((m) => !POLICY_MODES.includes(m as PolicyMode)))
    return ja.errors.unknownCommand;
  if (new Set(policies).size !== policies.length) return ja.errors.invalidPolicyCount;
  if (policies.length > p.policyCapacity) return ja.errors.invalidPolicyCount;
  return "";
}

function applyPolicies(c: Ctx, id: SystemId, policies: readonly PolicyMode[]): void {
  const p = c.g.stars[id]!.site;
  p.policies = [...policies].slice(0, p.policyCapacity);
  c.ev.push({ kind: "policy_updated", year: c.g.year, to: id, policies: [...p.policies] });
}

/** Local policy change at the command post: immediate. */
export function setLocalPolicies(c: Ctx, id: SystemId, policies: readonly PolicyMode[]): void {
  applyPolicies(c, id, policies);
  notice(c, id, "directive");
}

/** A remote policy message arriving at light speed. Independent lineages refuse overrides. */
export function receivePolicyOrder(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  // A newer directive overtook older ones still in flight (e.g. after a laser uplink):
  // the latest instruction wins, so the superseded messages are discarded.
  g.queue = g.queue.filter((q) => !(q.kind === "policy" && q.to === e.to && q.seq < e.seq));
  if (b.site.civ !== 0 || !b.site.hab) {
    log(g, b.name + "は方針指令を受理しなかった（独立系統または無人）。", true);
    notice(c, b.id, "directive");
    return;
  }
  applyPolicies(c, b.id, e.policies ?? []);
  log(g, b.name + "で方針「" + describePolicies(b.site.policies) + "」が発効。", true);
  notice(c, b.id, "directive");
}

export function describePolicies(policies: readonly PolicyMode[]): string {
  return policies.length ? policies.map((m) => policyName(m)).join("・") : "なし";
}

const POLICY_NAMES: Readonly<Record<PolicyMode, string>> = {
  expand: "開拓",
  research: "研究",
  habitat: "居住",
  build: "建設",
  archive: "保存",
};
export const policyName = (m: PolicyMode): string => POLICY_NAMES[m];

/** Autonomy Directive: widens a system's policy capacity from 1 to 2. */
export function applyDirective(c: Ctx, id: SystemId): boolean {
  const { g } = c;
  const b = g.stars[id]!;
  const p = b.site;
  if (!p.hab || p.civ !== 0 || p.policyCapacity >= 2) {
    log(g, b.name + "への自律開拓令は適用されなかった。", id !== g.command);
    return false;
  }
  p.policyCapacity = 2;
  c.ev.push({ kind: "policy_updated", year: g.year, to: id, policies: [...p.policies] });
  log(g, b.name + "の政策枠が 2 に拡張。", id !== g.command);
  return true;
}

/** Autonomy Charter: branches a self-sustaining off-Earth system into a new lineage. */
export function applyCharter(c: Ctx, id: SystemId): boolean {
  const { g } = c;
  const b = g.stars[id]!;
  const p = b.site;
  if (id === 0 || !independent(p) || p.civ !== 0 || g.lineages.length >= 3) {
    log(g, b.name + "への自律憲章は批准されなかった。", true);
    return false;
  }
  const civ = asCivId(g.lineages.length);
  g.lineages.push({ id: civ, parent: p.civ, year: g.year, home: id });
  p.civ = civ;
  p.policyCapacity = 2;
  p.policies = [...AUTONOMOUS_POLICIES];
  c.ev.push({ kind: "lineage_branched", year: g.year, civId: civ, home: id });
  log(
    g,
    b.name + "が自律憲章を批准し、系統 " + String(civ).padStart(2, "0") + " として独立。",
    true,
  );
  return true;
}

// ---------------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------------

/** Marks the two nearest unobserved stars; remote observations travel inside the report. */
function observe(c: Ctx, id: SystemId): SystemId[] {
  const { g } = c;
  const local = id === g.command;
  const targets = nearest(
    g,
    id,
    (s) => (local ? !s.known.observed && !s.known.survey : !s.site.observed && !s.site.survey),
    2,
  );
  for (const s of targets) s.site.observed = true;
  return targets.map((s) => s.id);
}

/** Interprets an `install` / `startProject` card effect at a settled system. */
export function install(c: Ctx, id: SystemId, key: CardKey): void {
  const { g } = c;
  const p = g.stars[id]!.site;
  const effect = catalog[key].effect;
  let observedIds: SystemId[] = [];
  if (effect.kind === "install") {
    p.slots++;
    switch (effect.facilityId) {
      case "moon":
        p.industry += 1;
        break;
      case "mine":
        p.industry += 2;
        break;
      case "factory":
        p.factory = true;
        p.industry += 2;
        break;
      case "lab":
        p.research += 1;
        break;
      case "archive":
        p.archive = true;
        break;
      case "yard":
        p.yard = true;
        break;
      case "scope":
        observedIds = observe(c, id);
        break;
      case "habitat":
        p.hab = true;
        p.artificialHab = true;
        break;
    }
  } else if (effect.kind === "startProject") {
    p.slots++;
    p.project = true;
  }
  c.ev.push({ kind: "facility_installed", year: g.year, to: id, key });
  notice(c, id, key, { observedIds });
}

/**
 * Remote O'Neill cylinder: the construction crew travels at ship speed with its own
 * materials and settles any surveyed, uninhabited system — barren ones included.
 */
export function buildHabitat(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  if (p.hab) {
    log(g, b.name + "には既に居住区があり、建設団は退役した。", true);
    retireTransit(c, e.card);
    notice(c, b.id, "habitat", { card: e.card, flight: e.seq });
    return;
  }
  p.survey = true;
  p.hab = true;
  p.artificialHab = true;
  p.research = Math.max(1, p.research);
  p.industry = Math.max(1, p.industry);
  p.i += 3;
  p.s += 1;
  p.slots++;
  p.civ = e.parent;
  p.tech = union(p.tech, e.cargoTech);
  p.policies = ["habitat"];
  p.stagnant = false;
  dock(g, e.card);
  c.ev.push({ kind: "facility_installed", year: g.year, to: b.id, key: "habitat" });
  log(g, b.name + "にオニールシリンダーが完成。", true);
  notice(c, b.id, "habitat", { card: e.card, flight: e.seq });
}

/** Colony vessel arrival on a surveyed habitable world. */
export function settleColony(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  p.survey = true;
  p.tech = union(p.tech, e.cargoTech);
  if (p.hab) {
    if (p.civ === e.parent) {
      // Resupply: colonists and their materials join the existing settlement.
      p.i += COLONY_SUPPLY.industry;
      p.s += COLONY_SUPPLY.science;
      p.research = Math.max(1, p.research);
      dock(g, e.card);
      log(g, b.name + "に移民団が合流し、物資を補給。", true);
    } else {
      log(g, b.name + "は別系統の拠点のため、移民団は退役した。", true);
      retireTransit(c, e.card);
    }
    notice(c, b.id, "colony", { card: e.card, flight: e.seq });
    return;
  }
  p.hab = true;
  p.artificialHab = !b.habitable;
  p.research = Math.max(1, p.research);
  p.i += COLONY_SUPPLY.industry;
  p.s += COLONY_SUPPLY.science;
  p.civ = e.parent;
  p.policies = ["habitat"];
  p.stagnant = false;
  dock(g, e.card);
  log(g, b.name + "に移民団が到着し、居住拠点を開設。", true);
  notice(c, b.id, "colony", { card: e.card, flight: e.seq });
}

// ---------------------------------------------------------------------------
// Staged self-replicating probes (DESIGN.md §7)
// ---------------------------------------------------------------------------

/** Arrival: survey, inherit cargo technology and policies, schedule stage 1. */
export function probeArrival(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  p.survey = true;
  p.tech = union(p.tech, e.cargoTech);
  if (p.hab || p.repStage > 0) {
    log(g, b.name + "は既に開発済みのため、複製機は待機モードで退役した。", true);
    retireTransit(c, e.card);
    notice(c, b.id, "probe", { card: e.card, flight: e.seq });
    return;
  }
  p.civ = e.parent;
  p.policyCapacity = e.parent !== 0 ? 2 : 1;
  const inherited = e.parent !== 0 ? AUTONOMOUS_POLICIES : (e.policies ?? []);
  p.policies = [...inherited].slice(0, p.policyCapacity);
  scheduleStage(c, e, 1, stageDelay(p, STAGE_DELAYS[0]));
  notice(c, b.id, "probe", { card: e.card, flight: e.seq });
}

function scheduleStage(c: Ctx, e: ScheduledEvent, stage: number, delay: number): void {
  const next = schedule(c.g, {
    kind: "build",
    at: c.g.year + delay,
    from: e.from,
    to: e.to,
    key: "probe",
    card: e.card,
    auto: e.auto,
    parent: e.parent,
    stage,
    ...(e.policies ? { policies: e.policies } : {}),
  });
  next.cargoTech = [...(e.cargoTech ?? [])];
}

/**
 * Executes one replicator build stage. Returns false when stage 3 must wait for
 * local industry (the event is then parked in `waiting`).
 */
export function replicatorStage(c: Ctx, e: ScheduledEvent): boolean {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  const stage = e.stage ?? 1;
  p.tech = union(p.tech, e.cargoTech);
  if (stage === 1) {
    p.factory = true;
    p.industry += b.rich;
    p.slots += 1;
    p.repStage = 1;
    scheduleStage(c, e, 2, stageDelay(p, STAGE_DELAYS[1]));
  } else if (stage === 2) {
    p.hab = true;
    p.artificialHab = !b.habitable;
    p.archive = true;
    p.research = Math.max(1, p.research);
    p.i += 2;
    p.s += 1;
    p.slots += 2;
    p.repStage = 2;
    scheduleStage(c, e, 3, stageDelay(p, STAGE_DELAYS[2]));
  } else {
    if (p.i < STAGE3_COST) {
      g.waiting.push(e);
      return false;
    }
    p.i -= STAGE3_COST;
    p.yard = true;
    p.rep = true;
    p.slots += 1;
    p.repStage = 3;
    p.cool = g.turn + REPLICATOR_COOLDOWN;
    p.nextGeneration = e.auto && e.from !== 0;
    if (e.auto && e.from !== 0 && independent(g.stars[e.from]!.site)) {
      if (!g.chain) log(g, "自動探査・現地生産・植民の連鎖が成立（" + b.name + "）。", true);
      g.chain = true;
    }
    dock(g, e.card);
    log(g, b.name + "で自己複製プラントが稼働。", true);
  }
  c.ev.push({ kind: "replicator_stage", year: g.year, to: b.id, stage });
  notice(c, b.id, "probe", { card: e.card });
  return true;
}

// ---------------------------------------------------------------------------
// Turn-boundary economy
// ---------------------------------------------------------------------------

/**
 * Local production and upkeep (DESIGN.md §1). Off-Earth habitats pay 1 I; a system
 * that cannot pay stagnates, which removes it from independence and automation.
 */
export function produce(c: Ctx): void {
  const { g } = c;
  for (const b of g.stars) {
    const p = b.site;
    if (!p.hab) {
      if (p.factory) p.i += p.industry;
      continue;
    }
    p.s += p.research;
    if (b.id === 0) {
      p.i += p.industry;
      continue;
    }
    const available = p.i + p.industry;
    if (available < UPKEEP) {
      p.i = available;
      if (!p.stagnant) {
        p.stagnant = true;
        c.ev.push({ kind: "site_stagnated", year: g.year, systemId: b.id });
        log(g, b.name + "は維持費を賄えず停滞。", true);
        notice(c, b.id, "moon");
      }
    } else {
      p.i = available - UPKEEP;
      if (p.stagnant) {
        p.stagnant = false;
        log(g, b.name + "が維持費を回復し停滞を脱した。", true);
        notice(c, b.id, "moon");
      }
    }
  }
}

/** Staged Dyson swarm: 0 → 1% → 10% → 50% → 100% capture, one stage per funded turn. */
export function advanceSwarms(c: Ctx): void {
  const { g } = c;
  for (const b of g.stars) {
    const p = b.site;
    if (!p.hab || !p.project || p.stagnant) continue;
    const idx = SWARM_STAGES.findIndex((x) => x > p.swarm);
    if (idx < 0) continue;
    const cost = p.policies.includes("build") ? SWARM_COST - 1 : SWARM_COST;
    if (p.i - cost < buffer(p)) continue;
    p.i -= cost;
    p.swarm = SWARM_STAGES[idx]!;
    p.industry += SWARM_INDUSTRY[idx]!;
    c.ev.push({ kind: "swarm_stage", year: g.year, systemId: b.id, capture: p.swarm });
    if (p.swarm >= 1) log(g, b.name + "のダイソンスウォームが恒星光の全捕集に到達。", true);
    notice(c, b.id, "swarm");
  }
}

/**
 * Expedition target (DESIGN.md §7 step 3): unreserved candidates scored by distance over
 * local resources, so replicators favour rich systems within reach. Scouts go nearest.
 */
function chooseTarget(g: GameState, from: Star, replicate: boolean): Star | undefined {
  let best: Star | undefined;
  let score = Infinity;
  for (const s of g.stars) {
    if (s.id === from.id || g.reserved.includes(s.id)) continue;
    if (replicate ? s.site.hab || s.site.repStage > 0 : s.site.survey) continue;
    const d = distance(from, s);
    const v = replicate ? d / s.rich : d;
    if (v < score || (v === score && best && s.id < best.id)) {
      score = v;
      best = s;
    }
  }
  return best;
}

function eligibleLauncher(g: GameState, p: Site): boolean {
  return (
    p.yard &&
    p.factory &&
    independent(p) &&
    p.cool <= g.turn &&
    (p.rep || p.policies.includes("expand"))
  );
}

/**
 * Policy-driven automation under fixed per-turn budgets. Replicator plants run their
 * programme by themselves; other shipyards launch only under the expansion policy.
 */
export function automate(c: Ctx): void {
  const { g } = c;
  let actions = AUTO_ACTION_BUDGET;
  for (const b of g.stars) {
    const p = b.site;
    if (!p.hab || p.stagnant || actions <= 0) continue;
    if (
      p.policies.includes("archive") &&
      p.research >= 1 &&
      !p.archive &&
      p.slots < MAX_SLOTS &&
      p.i - ARCHIVE_COST >= buffer(p)
    ) {
      p.i -= ARCHIVE_COST;
      p.archive = true;
      p.slots++;
      actions--;
      c.ev.push({ kind: "facility_installed", year: g.year, to: b.id, key: "archive" });
      log(g, b.name + "が保存方針で知識アーカイブを整備。", b.id !== g.command);
      notice(c, b.id, "archive");
    }
    if (actions > 0 && p.policies.includes("research") && p.i >= 4 && p.i - 2 >= buffer(p)) {
      p.i -= 2;
      p.s += 1;
      actions--;
    }
  }
  const expand = (s: Star): number => Number(s.site.policies.includes("expand"));
  const launchers = g.stars
    .filter((s) => eligibleLauncher(g, s.site))
    .sort(
      (a, b) => expand(b) - expand(a) || Number(b.site.rep) - Number(a.site.rep) || a.id - b.id,
    );
  let launches = AUTO_LAUNCH_BUDGET;
  for (const b of launchers) {
    if (launches <= 0) break;
    const p = b.site;
    const hull = p.rep ? "replicator" : "scout";
    if (!selectInterstellarPropulsion(p.tech, hull)) continue;
    const cost = p.rep ? AUTO_PROBE_COST : AUTO_SCOUT_COST;
    if (p.i - cost < buffer(p)) continue;
    const target = chooseTarget(g, b, p.rep);
    if (!target) continue;
    p.i -= cost;
    p.cool = g.turn + (p.policies.includes("expand") ? 1 : REPLICATOR_COOLDOWN);
    launches--;
    launch(c, b.id, target.id, p.rep ? "probe" : "scout", hull, {
      card: asCardInstanceId(0),
      auto: true,
      policies: p.policies,
    });
  }
}

export function lineageOf(g: GameState, civ: CivilizationId) {
  return g.lineages.find((l) => l.id === civ);
}
