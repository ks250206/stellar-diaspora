/**
 * Independent civilizations and megastructures (DESIGN.md §6.1, §7). Permanently planted
 * cards found a civilization, accumulate technology tags on the star, and centuries later
 * the civilization transmits an evolved card home at light speed. Tag combinations on a
 * star (or across the settled network) start megastructures automatically, and a finished
 * replicator network sends its own ships to nearby empty systems.
 */
import { archetypeLabels, catalog, MEGASTRUCTURE_RECIPES } from "../../content/catalog.ts";
import { evolutionTransmissions, phenomenonInfo } from "../../content/events.ts";
import { byDistance } from "../galaxy/galaxy.ts";
import { isKnownCompleted, knownSettledOffEarth } from "../knowledge.ts";
import { commDelay, distance, solDistance } from "../physics/physics.ts";
import {
  createCard,
  log,
  nextSeq,
  randInt,
  recordGrowth,
  schedule,
  take,
  type Ctx,
  type EventInit,
} from "../simulation/kernel.ts";
import {
  asCivId,
  asEventSeq,
  asYear,
  type CardInstance,
  type CardKey,
  type CardTag,
  type Civilization,
  type CivilizationId,
  type GameState,
  type MegastructureId,
  type MegastructureRecipe,
  type MegastructureRecord,
  type ScheduledEvent,
  type Star,
  type SystemId,
} from "../types.ts";
/** Earth is the implicit parent lineage of every planted civilization. */
export const EARTH_CIV = asCivId(0);
/** Local development time before a planted technology comes back evolved (years). */
export const EVOLUTION_DELAY_MIN = 170;
export const EVOLUTION_DELAY_MAX = 260;

export interface MegaStep {
  readonly progress: number;
  readonly years: number;
}

/**
 * Construction schedule of every megastructure. The Dyson swarm captures 1% → 10% → 50%
 * → 100% of starlight (DESIGN.md §6.1); the others separate groundbreaking and completion.
 * Each step additionally takes 0–MEGA_JITTER seeded years.
 */
export const MEGA_STEPS: Readonly<Record<MegastructureId, readonly MegaStep[]>> = {
  oneill: [
    { progress: 0.5, years: 50 },
    { progress: 1, years: 50 },
  ],
  dyson_swarm: [
    { progress: 0.01, years: 25 },
    { progress: 0.1, years: 40 },
    { progress: 0.5, years: 55 },
    { progress: 1, years: 70 },
  ],
  replicator_net: [
    { progress: 0.5, years: 40 },
    { progress: 1, years: 40 },
  ],
  interferometer: [
    { progress: 0.5, years: 50 },
    { progress: 1, years: 50 },
  ],
  matrioshka: [
    { progress: 0.5, years: 70 },
    { progress: 1, years: 90 },
  ],
  ringworld: [
    { progress: 0.5, years: 80 },
    { progress: 1, years: 100 },
  ],
};
export const MEGA_JITTER = 15;

/** Replicator ships: cruise speed, local build time, range and lifetime cap per network. */
export const AUTO_SEED_BETA = 0.2;
export const AUTO_SEED_BUILD_YEARS = 20;
export const AUTO_SEED_RANGE = 15;
export const AUTO_SEED_CAP = 6;
export const AUTO_SEED_TAGS: readonly CardTag[] = ["automation"];

export function recipeOf(id: MegastructureId): MegastructureRecipe {
  return MEGASTRUCTURE_RECIPES.find((r) => r.id === id)!;
}

export function civOf(g: GameState, id: CivilizationId | null): Civilization | undefined {
  return id === null ? undefined : g.civilizations.find((c) => c.id === id);
}

/** Off-Earth systems that host a civilization (planted or seeded by replicators). */
export function settledOffEarth(g: GameState): Star[] {
  return g.stars.filter((s) => s.id !== 0 && s.civId !== null);
}

export function mergeTags(star: Star, tags: readonly CardTag[]): void {
  for (const t of tags) if (!star.tags.includes(t)) star.tags.push(t);
}

/** A received report or signal confirms the phenomenon of a system (scan level 2). */
export function revealStar(star: Star): void {
  star.scanLevel = 2;
  star.hypotheses = [
    {
      phenomenon: star.truth.phenomenon,
      label: phenomenonInfo[star.truth.phenomenon].label,
      probability: 100,
    },
  ];
}

/**
 * Where a megastructure check was triggered: "earth" when a command decided on Earth
 * (planting) completes the combo, so Earth knows at once; "local" when a true event at a
 * star (construction, replicator landing) does, so Earth learns it only by light.
 */
export type Origin = "earth" | "local";

/** Light-speed news of a local fact, received on Earth after the one-way delay. */
function scheduleIntel(c: Ctx, star: Star, init: Omit<EventInit, "kind" | "at" | "starId">): void {
  const { g } = c;
  schedule(g, {
    ...init,
    kind: "intel",
    at: g.year + commDelay(solDistance(star), g.research.comms),
    starId: star.id,
    sentYear: g.year,
  });
}

function localYear(y: number): string {
  return "（現地" + Math.floor(y) + "年）";
}

function archiveCard(key: CardKey): boolean {
  const tags = catalog[key].tags;
  return tags.includes("comm") || tags.includes("quantum") || key === "archive_vault";
}

/**
 * Permanently plants an expedition card on a star (DESIGN.md §4, §7): the instance leaves
 * Earth's cycle, its tags accumulate on the star, a first plant founds an independent
 * civilization, and an evolved transmission is scheduled centuries later.
 */
export function plantCardOnStar(c: Ctx, starId: SystemId, card: CardInstance): Civilization {
  const { g } = c;
  const star = g.stars[starId]!;
  const moved = take(g.transit, card.id);
  if (!moved) throw Error("planted card is not in transit");
  g.planted.push(moved);
  const def = catalog[moved.key];
  star.plantedCards.push(moved.key);
  mergeTags(star, def.tags);
  star.hasArchive = star.hasArchive || archiveCard(moved.key);
  let civ = civOf(g, star.civId);
  if (!civ) {
    civ = {
      id: asCivId(g.civilizations.length + 1),
      parent: EARTH_CIV,
      home: star.id,
      archetype: def.seedTrait,
      foundedYear: g.year,
      seedCard: moved.key,
      evolvedSent: 0,
      autonomyCount: 0,
    };
    g.civilizations.push(civ);
    star.civId = civ.id;
    star.archetype = def.seedTrait;
    star.status = "settled";
    star.selfSustaining = true;
    c.ev.push({
      kind: "civilization_seeded",
      year: g.year,
      civId: civ.id,
      starId: star.id,
      archetype: def.seedTrait,
      cardKey: moved.key,
    });
    log(
      g,
      star.name +
        "に" +
        def.name +
        "を残し、" +
        archetypeLabels[def.seedTrait].name +
        "が始まった。",
    );
  } else {
    log(g, star.name + "の文明に" + def.name + "を託した。");
  }
  scheduleEvolution(c, star, civ, moved.key);
  checkMegastructures(c, "earth");
  recordGrowth(g);
  return civ;
}

/** The evolved card a civilization will send back for a planted technology. */
function scheduleEvolution(c: Ctx, star: Star, civ: Civilization, planted: CardKey): void {
  const { g } = c;
  const options = catalog[planted].evolvesTo;
  if (!options.length) return;
  const cardKey = options[randInt(g, 0, options.length - 1)]!;
  const sentYear = g.year + randInt(g, EVOLUTION_DELAY_MIN, EVOLUTION_DELAY_MAX);
  schedule(g, {
    kind: "evolution",
    at: sentYear + commDelay(solDistance(star), g.research.comms),
    starId: star.id,
    fromStar: star.id,
    civId: civ.id,
    cardKey,
    sentYear: asYear(sentYear),
  });
}

/**
 * Reception of an evolved transmission (DESIGN.md §6.4, §7): Earth may accept the blueprint
 * as a card. Star tags only ever come from planted cards (DESIGN.md §6.1).
 */
export function receiveEvolution(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const star = g.stars[e.starId]!;
  const civ = civOf(g, e.civId ?? null);
  if (!civ || !e.cardKey) return;
  const def = catalog[e.cardKey];
  civ.evolvedSent++;
  g.evolvedReceived++;
  star.status = "evolved";
  star.received = g.year;
  const letters = evolutionTransmissions[civ.archetype];
  const letter = letters[(civ.evolvedSent - 1) % letters.length]!;
  g.pendingGifts.push({
    id: asEventSeq(nextSeq(g)),
    fromStar: star.id,
    civId: civ.id,
    archetype: civ.archetype,
    cardKey: e.cardKey,
    sentYear: e.sentYear ?? asYear(e.at - solDistance(star)),
    receivedYear: e.at,
    title: letter.title,
    body: letter.body,
  });
  c.ev.push({ kind: "evolution_received", year: g.year, civId: civ.id, cardKey: e.cardKey });
  log(
    g,
    star.name +
      "の" +
      archetypeLabels[civ.archetype].name +
      "から「" +
      def.name +
      "」の設計図を受信" +
      localYear(e.sentYear ?? e.at - solDistance(star)) +
      "。",
  );
}

/** Accepting a gift adds the evolved blueprint to the discard pile. */
export function acceptGift(g: GameState, key: CardKey): CardInstance {
  const card = createCard(g, key);
  g.discard.push(card);
  return card;
}

function hasTags(
  tags: readonly CardTag[],
  groups: MegastructureRecipe["requiredTagGroups"],
): boolean {
  return groups.every((group) => group.some((t) => tags.includes(t)));
}

/**
 * Whether a recipe's tags and prerequisites are satisfied at a star (or network-wide).
 * `view` "truth" drives local construction; "known" is what the command post can verify
 * from systems and completions it has received.
 */
export function recipeSatisfied(
  g: GameState,
  recipe: MegastructureRecipe,
  star?: Star,
  view: "truth" | "known" = "truth",
): boolean {
  const settled = view === "known" ? knownSettledOffEarth(g) : settledOffEarth(g);
  const completed = (id: MegastructureId, starId?: SystemId) =>
    g.megastructures.some(
      (m) =>
        m.id === id &&
        (view === "known" ? isKnownCompleted(m) : m.completed) &&
        (starId === undefined || m.starId === starId),
    );
  if (recipe.networkWide) {
    const first = recipe.requiredTagGroups[0] ?? [];
    const hosts = settled.filter((s) => first.some((t) => s.tags.includes(t)));
    if (hosts.length < (recipe.minStars ?? 1)) return false;
    const union = [...new Set(settled.flatMap((s) => s.tags))];
    if (!hasTags(union, recipe.requiredTagGroups)) return false;
    return !recipe.requiresMega || completed(recipe.requiresMega);
  }
  if (!star || !settled.some((s) => s.id === star.id)) return false;
  if (!hasTags(star.tags, recipe.requiredTagGroups)) return false;
  return !recipe.requiresMega || completed(recipe.requiresMega, star.id);
}

/**
 * Tag-based combo checker (DESIGN.md §6.1). Local recipes start at most once per star;
 * network-wide recipes once overall, hosted by the oldest qualifying civilization.
 */
export function checkMegastructures(c: Ctx, origin: Origin): void {
  const { g } = c;
  for (const recipe of MEGASTRUCTURE_RECIPES) {
    if (recipe.networkWide) {
      if (g.megastructures.some((m) => m.id === recipe.id)) continue;
      if (!recipeSatisfied(g, recipe)) continue;
      const first = recipe.requiredTagGroups[0] ?? [];
      const host = settledOffEarth(g)
        .filter((s) => first.some((t) => s.tags.includes(t)))
        .sort((a, b) => (a.civId ?? 0) - (b.civId ?? 0) || a.id - b.id)[0]!;
      startMegastructure(c, recipe, host, origin);
      continue;
    }
    for (const star of settledOffEarth(g)) {
      if (g.megastructures.some((m) => m.id === recipe.id && m.starId === star.id)) continue;
      if (recipeSatisfied(g, recipe, star)) startMegastructure(c, recipe, star, origin);
    }
  }
}

function startMegastructure(c: Ctx, recipe: MegastructureRecipe, star: Star, origin: Origin): void {
  const { g } = c;
  const record: MegastructureRecord = {
    id: recipe.id,
    starId: star.id,
    progress: 0,
    completed: false,
    startedYear: g.year,
    knownProgress: origin === "earth" ? 0 : null,
  };
  g.megastructures.push(record);
  c.ev.push({ kind: "megastructure_started", year: g.year, megaId: recipe.id, starId: star.id });
  log(g, star.name + "で" + recipe.name + "が着工した。", origin === "local");
  if (origin === "local")
    scheduleIntel(c, star, { megaId: recipe.id, topic: "megastructure", progress: 0 });
  scheduleMegaStep(c, record, 0);
}

function scheduleMegaStep(c: Ctx, m: MegastructureRecord, index: number): void {
  const step = MEGA_STEPS[m.id][index];
  if (!step) return;
  schedule(c.g, {
    kind: "mega_step",
    at: c.g.year + step.years + randInt(c.g, 0, MEGA_JITTER),
    starId: m.starId,
    megaId: m.id,
  });
}

/**
 * One construction step in true local time; completion may unlock tiered recipes and
 * replicator ships. Earth hears of each step only when its light-speed signal arrives.
 */
export function advanceMegastructure(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const m = g.megastructures.find((x) => x.id === e.megaId && x.starId === e.starId);
  if (!m || m.completed) return;
  const steps = MEGA_STEPS[m.id];
  const index = steps.findIndex((s) => s.progress > m.progress + 1e-9);
  if (index < 0) return;
  m.progress = steps[index]!.progress;
  const star = g.stars[m.starId]!;
  const recipe = recipeOf(m.id);
  const last = index === steps.length - 1;
  if (last) {
    m.progress = 1;
    m.completed = true;
    m.completedYear = g.year;
  }
  scheduleIntel(c, star, { megaId: m.id, topic: "megastructure", progress: m.progress });
  if (!last) {
    log(
      g,
      star.name + "の" + recipe.name + "が" + Math.round(m.progress * 100) + "%に達した。",
      true,
    );
    scheduleMegaStep(c, m, index + 1);
    return;
  }
  c.ev.push({ kind: "megastructure_completed", year: g.year, megaId: m.id, starId: m.starId });
  log(g, star.name + "の" + recipe.name + "が完成した。", true);
  if (m.id === "replicator_net" && star.civId !== null) scheduleAutoSeed(c, star.id, star.civId);
  checkMegastructures(c, "local");
}

function pendingAutoSeeds(g: GameState, civId: CivilizationId): ScheduledEvent[] {
  return g.queue.filter((e) => e.kind === "auto_seed" && e.civId === civId);
}

/**
 * Sends the next replicator ship from `fromId` to the nearest empty system in range
 * (DESIGN.md §7). Bounded by AUTO_SEED_CAP per civilization; never targets a system that
 * is settled, already targeted by a replicator, or bound by an Earth expedition.
 */
export function scheduleAutoSeed(c: Ctx, fromId: SystemId, civId: CivilizationId): boolean {
  const { g } = c;
  const civ = civOf(g, civId);
  if (!civ) return false;
  if (civ.autonomyCount + pendingAutoSeeds(g, civId).length >= AUTO_SEED_CAP) return false;
  const from = g.stars[fromId]!;
  const targeted = new Set(g.queue.filter((e) => e.kind === "auto_seed").map((e) => e.starId));
  const reserved = new Set(g.expeditions.filter((e) => !e.reported).map((e) => e.to));
  const target = byDistance(g.stars, from).find(
    (s) =>
      s.id !== 0 &&
      s.civId === null &&
      !targeted.has(s.id) &&
      !reserved.has(s.id) &&
      distance(from, s) <= AUTO_SEED_RANGE,
  );
  if (!target) return false;
  schedule(g, {
    kind: "auto_seed",
    at: g.year + distance(from, target) / AUTO_SEED_BETA + AUTO_SEED_BUILD_YEARS,
    starId: target.id,
    fromStar: from.id,
    civId,
  });
  return true;
}

/**
 * A replicator ship lands in true local time: the empty system joins the network and
 * builds the next ship. Earth learns of the new colony only from the light-speed signal.
 */
export function landAutoSeed(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const civ = civOf(g, e.civId ?? null);
  if (!civ || e.fromStar === undefined) return;
  const target = g.stars[e.starId]!;
  let next: SystemId = e.fromStar;
  if (target.civId === null) {
    target.civId = civ.id;
    target.archetype = civ.archetype;
    target.selfSustaining = true;
    target.autoSeeded = true;
    mergeTags(target, AUTO_SEED_TAGS);
    civ.autonomyCount++;
    next = target.id;
    c.ev.push({
      kind: "auto_seeded",
      year: g.year,
      fromStar: e.fromStar,
      toStar: target.id,
      civId: civ.id,
    });
    log(g, g.stars[e.fromStar]!.name + "の自己複製船が" + target.name + "に工場を築いた。", true);
    scheduleIntel(c, target, { topic: "auto_seed", civId: civ.id, fromStar: e.fromStar });
    checkMegastructures(c, "local");
  }
  // Self-replication branches: the new system builds a ship and so does the sender,
  // bounded by AUTO_SEED_CAP per lineage (landed + in flight).
  scheduleAutoSeed(c, next, civ.id);
  if (next !== e.fromStar) scheduleAutoSeed(c, e.fromStar, civ.id);
}

/**
 * Earth receives news of a local fact (DESIGN.md §6.4): a replicator colony becomes a
 * known settled system, or a megastructure's known progress catches up with the signal.
 * Only now does the command post's map, route progress and chronicle change.
 */
export function receiveIntel(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const star = g.stars[e.starId]!;
  const sentYear = e.sentYear ?? g.year;
  if (e.topic === "auto_seed") {
    if (star.civId === null) return;
    if (star.status !== "evolved") star.status = "settled";
    revealStar(star);
    star.received = g.year;
    const from = e.fromStar === undefined ? "" : g.stars[e.fromStar]!.name + "の";
    log(
      g,
      from +
        "自己複製船が" +
        star.name +
        "に工場を築いたとの信号を受信" +
        localYear(sentYear) +
        "。",
    );
    c.ev.push({
      kind: "intel_received",
      year: g.year,
      sentYear,
      starId: star.id,
      topic: "auto_seed",
    });
    recordGrowth(g);
    return;
  }
  const m = g.megastructures.find((x) => x.id === e.megaId && x.starId === e.starId);
  const p = e.progress ?? 0;
  if (!m || (m.knownProgress !== null && m.knownProgress >= p)) return;
  m.knownProgress = p;
  star.received = g.year;
  const recipe = recipeOf(m.id);
  const what =
    p >= 1 ? "が完成した" : p > 0 ? "が" + Math.round(p * 100) + "%に達した" : "が着工した";
  log(g, star.name + "の" + recipe.name + what + "との信号を受信" + localYear(sentYear) + "。");
  c.ev.push({
    kind: "intel_received",
    year: g.year,
    sentYear,
    starId: star.id,
    topic: "megastructure",
    megaId: m.id,
    progress: p,
  });
}
