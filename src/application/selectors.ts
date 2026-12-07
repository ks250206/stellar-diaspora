/**
 * Pure UI projections of the 2.0 `GameState` (DESIGN.md §8, §10). During play every
 * selector reads only what the command post knows: scan hypotheses, received reports,
 * light-speed news of local events and its own expeditions. Hidden star truth, colonies
 * and construction whose signal is still in transit appear only once the voyage is over.
 */
import { archetypeLabels, catalog, MEGASTRUCTURE_RECIPES, tagLabels } from "../content/catalog.ts";
import { hazardInfo } from "../content/events.ts";
import { ja } from "../content/ja.ts";
import {
  activeExpeditions,
  civOf,
  commDelay,
  computeExpeditionSpec,
  defOf,
  estimateRequirement,
  evaluateMatch,
  flight,
  handCard,
  isKnownSettled,
  kardashevIndex,
  knownAutonomyCount,
  launchReason,
  maxConcurrentExpeditions,
  maxShipCards,
  observeReason,
  overtakesAll,
  plannedAdvanceYear,
  PROPULSION_BETA,
  recipeSatisfied,
  routeProgress,
  solDistance,
  tierOf,
  type CardDefinition,
  type CardInstance,
  type CardKey,
  type CardTag,
  type CivArchetype,
  type CivilizationId,
  type Expedition,
  type GameState,
  type HistoryLine,
  type MatchStatus,
  type MegastructureId,
  type MegastructureRecord,
  type ResearchProgress,
  type RouteProgress,
  type ScanHypothesis,
  type ScheduledEventKind,
  type Star,
  type StarHazard,
  type StarStatus,
  type StarTruth,
  type Stats,
  type SystemId,
  type VictoryRoute,
} from "../domain/game.ts";

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

/** An off-Earth system shown as settled: known on Earth during play, true afterwards. */
function visibleSettled(g: GameState, s: Star): boolean {
  return g.done ? s.id !== 0 && s.civId !== null : isKnownSettled(s);
}

function visibleSettledOffEarth(g: GameState): Star[] {
  return g.stars.filter((s) => visibleSettled(g, s));
}

/**
 * A megastructure as Earth knows it during play (progress from the last received signal,
 * null before news of the groundbreaking arrives), or its true record afterwards.
 */
function visibleRecord(g: GameState, m: MegastructureRecord): MegastructureRecord | null {
  if (g.done) return m;
  if (m.knownProgress === null) return null;
  const progress = m.knownProgress;
  const completed = progress >= 1;
  const { completedYear, ...rest } = m;
  return completed && completedYear !== undefined
    ? { ...rest, progress, completed, completedYear }
    : { ...rest, progress, completed };
}

function visibleRecords(g: GameState): MegastructureRecord[] {
  return g.megastructures
    .map((m) => visibleRecord(g, m))
    .filter((m): m is MegastructureRecord => m !== null);
}

/** Overtakes Earth has heard of: only from received reports until the voyage ends. */
function visibleOvertakes(g: GameState): number {
  return g.done ? g.overtakes : g.expeditions.filter((e) => e.reported && e.overtook).length;
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export interface NextEvent {
  readonly kind: ScheduledEventKind;
  readonly at: number;
  readonly starId: SystemId;
  readonly starName: string;
}

export interface Summary {
  readonly year: number;
  readonly deadlineYear: number;
  readonly yearsRemaining: number;
  readonly cycle: number;
  readonly activeExpeditions: number;
  readonly maxExpeditions: number;
  readonly maxShipCards: number;
  /** Off-Earth systems known to host a civilization (planted or replicator-seeded). */
  readonly settledOffEarth: number;
  readonly selfSustaining: number;
  readonly civilizationsCount: number;
  readonly evolvedReceived: number;
  readonly kardashev: number | null;
  /** Earth-known progress; the same model the victory check uses. */
  readonly routeProgress: readonly RouteProgress[];
  /** Next arrival or report of Earth's own expeditions (次の到着・報告予定). */
  readonly nextEvent: NextEvent | null;
  /**
   * Year the next 「時間を進める」 will stop at (次の計画時点), including the 25-year cap
   * while a slot is free. An unannounced transmission may still stop the clock earlier.
   */
  readonly nextPlanYear: number;
  readonly research: ResearchProgress;
  readonly zones: {
    readonly hand: number;
    readonly deck: number;
    readonly discard: number;
    readonly transit: number;
    readonly planted: number;
  };
  readonly pendingOutcomes: number;
  readonly pendingGifts: number;
  readonly overtakes: number;
  readonly done: boolean;
  readonly won: boolean;
  readonly victoryRoute: VictoryRoute | null;
}

export function selectSummary(g: GameState): Summary {
  const settled = visibleSettledOffEarth(g);
  // Only Earth's own schedule is forecastable; transmissions and news are surprises.
  const next = g.done
    ? g.queue[0]
    : g.queue.find((e) => e.kind === "arrival" || e.kind === "report");
  return {
    year: g.year,
    deadlineYear: g.deadlineYear,
    yearsRemaining: Math.max(0, g.deadlineYear - g.year),
    cycle: g.cycle,
    activeExpeditions: activeExpeditions(g).length,
    maxExpeditions: maxConcurrentExpeditions(g.research),
    maxShipCards: maxShipCards(g.research),
    settledOffEarth: settled.length,
    selfSustaining: settled.filter((s) => s.selfSustaining).length,
    civilizationsCount: new Set(settled.map((s) => s.civId)).size,
    evolvedReceived: g.evolvedReceived,
    kardashev: kardashevIndex(
      g.stars.filter((s) => s.id === 0 || visibleSettled(g, s)),
      visibleRecords(g),
    ),
    routeProgress: routeProgress(g),
    nextEvent: next
      ? { kind: next.kind, at: next.at, starId: next.starId, starName: g.stars[next.starId]!.name }
      : null,
    nextPlanYear: plannedAdvanceYear(g),
    research: { ...g.research },
    zones: {
      hand: g.hand.length,
      deck: g.deck.length,
      discard: g.discard.length,
      transit: g.transit.length,
      planted: g.planted.length,
    },
    pendingOutcomes: g.pendingOutcomes.length,
    pendingGifts: g.pendingGifts.length,
    overtakes: visibleOvertakes(g),
    done: g.done,
    won: g.won,
    victoryRoute: g.victoryRoute,
  };
}

// ---------------------------------------------------------------------------
// Stars
// ---------------------------------------------------------------------------

export interface HazardView {
  readonly key: StarHazard;
  readonly label: string;
  readonly desc: string;
  readonly level: number;
}

export interface ExpeditionView {
  readonly id: number;
  readonly to: SystemId;
  readonly starName: string;
  readonly cards: readonly { readonly id: number; readonly key: CardKey; readonly name: string }[];
  readonly stats: Stats;
  readonly beta: number;
  readonly departure: number;
  readonly arrival: number;
  readonly report: number;
  readonly properYears: number;
  readonly risky: boolean;
  /** Earth only knows the arrival happened once the report is received. */
  readonly phase: "outbound" | "reporting";
  readonly overtook: boolean;
}

export interface CivilizationView {
  readonly id: CivilizationId;
  readonly parent: CivilizationId;
  readonly archetype: CivArchetype;
  readonly archetypeName: string;
  readonly archetypeDesc: string;
  readonly home: SystemId;
  readonly homeName: string;
  readonly foundedYear: number;
  readonly seedCard: CardKey;
  readonly seedCardName: string;
  readonly evolvedSent: number;
  readonly autonomyCount: number;
}

export interface MegastructureRecordView extends MegastructureRecord {
  readonly name: string;
  readonly starName: string;
}

/**
 * Command-post projection of a system. Two systems with the same Earth knowledge yield
 * equal views whatever their hidden truth (the raw `Star` is deliberately not exposed).
 */
export interface StarView {
  readonly id: SystemId;
  readonly name: string;
  readonly en: string;
  readonly type: Star["type"];
  readonly isSol: boolean;
  readonly distance: number;
  readonly tier: number;
  readonly commDelay: number;
  /** Earth years at the current base cruise speed (no cards). */
  readonly baseTravelYears: number;
  readonly scanLevel: 0 | 1 | 2;
  readonly hypotheses: readonly ScanHypothesis[];
  readonly status: StarStatus;
  readonly statusLabel: string;
  /** Confirmed requirement at scan level 2 (kept after settlement), else the leading estimate. */
  readonly estimatedReq: Stats;
  readonly reqConfirmed: boolean;
  /** Bounds every open hypothesis allows while unconfirmed; null once confirmed. */
  readonly reqRange: { readonly min: Stats; readonly max: Stats } | null;
  /** Known at scan level 2 (or after a report); null while still estimated. */
  readonly hazard: HazardView | null;
  readonly estimatedHazardLevel: number;
  readonly habitable: boolean | null;
  /** Reward pool is learned from the first report. */
  readonly rewardPool: readonly CardKey[] | null;
  readonly plantedCards: readonly { readonly key: CardKey; readonly name: string }[];
  readonly tags: readonly { readonly tag: CardTag; readonly label: string }[];
  readonly expeditions: readonly ExpeditionView[];
  readonly civilization: CivilizationView | null;
  readonly selfSustaining: boolean;
  /** Earth knows a replicator ship opened this system. */
  readonly autoSeeded: boolean;
  readonly hasArchive: boolean;
  readonly megastructures: readonly MegastructureRecordView[];
  readonly lastReceived: number;
  readonly featured: boolean;
  /** Hidden truth, revealed only after the voyage ends. */
  readonly truth: StarTruth | null;
}

function expeditionView(g: GameState, e: Expedition): ExpeditionView {
  return {
    id: e.id,
    to: e.to,
    starName: g.stars[e.to]!.name,
    cards: e.cards.map((c) => ({ id: c.id, key: c.key, name: catalog[c.key].name })),
    stats: e.stats,
    beta: e.beta,
    departure: e.departure,
    arrival: e.arrival,
    report: e.report,
    properYears: e.properYears,
    risky: e.risky,
    phase: g.year < e.arrival ? "outbound" : "reporting",
    overtook: g.done || e.reported ? e.overtook : false,
  };
}

function civilizationView(g: GameState, id: CivilizationId | null): CivilizationView | null {
  const civ = civOf(g, id);
  if (!civ) return null;
  return {
    id: civ.id,
    parent: civ.parent,
    archetype: civ.archetype,
    archetypeName: archetypeLabels[civ.archetype].name,
    archetypeDesc: archetypeLabels[civ.archetype].desc,
    home: civ.home,
    homeName: g.stars[civ.home]!.name,
    foundedYear: civ.foundedYear,
    seedCard: civ.seedCard,
    seedCardName: catalog[civ.seedCard].name,
    evolvedSent: civ.evolvedSent,
    autonomyCount: g.done ? civ.autonomyCount : knownAutonomyCount(g, civ.id),
  };
}

function megaRecordView(g: GameState, m: MegastructureRecord): MegastructureRecordView {
  const recipe = MEGASTRUCTURE_RECIPES.find((r) => r.id === m.id)!;
  return { ...m, name: recipe.name, starName: g.stars[m.starId]!.name };
}

function knownHazard(s: Star): HazardView | null {
  if (s.id === 0 || s.scanLevel < 2) return null;
  const info = hazardInfo[s.truth.hazard];
  return { key: s.truth.hazard, label: info.label, desc: info.desc, level: s.truth.hazardLevel };
}

export function selectStarView(g: GameState, id: number): StarView | null {
  const s = g.stars[id];
  if (!s) return null;
  const isSol = s.id === 0;
  const d = solDistance(s);
  const beta = PROPULSION_BETA[Math.min(PROPULSION_BETA.length - 1, g.research.propulsion)]!;
  // The requirement estimate ignores the follow-up shortcut of `evaluateMatch`, so a settled
  // system keeps showing the requirement its first report confirmed.
  const est = isSol ? null : estimateRequirement(s);
  const surveyed = s.status !== "unexplored";
  const settled = visibleSettled(g, s);
  return {
    id: s.id,
    name: s.name,
    en: s.en,
    type: s.type,
    isSol,
    distance: d,
    tier: isSol ? 0 : tierOf(d),
    commDelay: isSol ? 0 : commDelay(d, g.research.comms),
    baseTravelYears: isSol ? 0 : flight(d, beta).years,
    scanLevel: s.scanLevel,
    hypotheses: s.hypotheses,
    status: s.status,
    statusLabel: ja.stages[s.status],
    estimatedReq: est?.estimatedReq ?? { industry: 0, science: 0, habitat: 0 },
    reqConfirmed: isSol || s.scanLevel >= 2,
    reqRange: est?.reqRange ?? null,
    hazard: knownHazard(s),
    estimatedHazardLevel: est?.estimatedHazardLevel ?? 0,
    habitable: isSol ? true : s.scanLevel >= 2 && surveyed ? s.truth.habitable : null,
    rewardPool: surveyed && !isSol ? s.truth.rewardPool : null,
    plantedCards: s.plantedCards.map((key) => ({ key, name: catalog[key].name })),
    tags: isSol || settled ? s.tags.map((tag) => ({ tag, label: tagLabels[tag] })) : [],
    expeditions: activeExpeditions(g)
      .filter((e) => e.to === s.id)
      .map((e) => expeditionView(g, e)),
    civilization: settled ? civilizationView(g, s.civId) : null,
    selfSustaining: isSol || settled ? s.selfSustaining : false,
    autoSeeded: settled && s.autoSeeded,
    hasArchive: s.hasArchive,
    megastructures: visibleRecords(g)
      .filter((m) => m.starId === s.id)
      .map((m) => megaRecordView(g, m)),
    lastReceived: s.received,
    featured: g.featuredTargets.includes(s.id),
    truth: g.done ? s.truth : null,
  };
}

export interface FeaturedTarget {
  readonly id: SystemId;
  readonly name: string;
  readonly en: string;
  readonly distance: number;
  readonly tier: number;
  readonly scanLevel: 0 | 1 | 2;
  readonly hypotheses: readonly ScanHypothesis[];
  readonly status: StarStatus;
  readonly estimatedReq: Stats;
  readonly reqConfirmed: boolean;
  readonly hazard: HazardView | null;
  readonly estimatedHazardLevel: number;
  readonly baseTravelYears: number;
  /** A report sent on arrival at base speed would reach Earth before the deadline. */
  readonly reachable: boolean;
  readonly activeExpedition: ExpeditionView | null;
}

export function selectFeaturedTargets(g: GameState): FeaturedTarget[] {
  const out: FeaturedTarget[] = [];
  for (const id of g.featuredTargets) {
    const v = selectStarView(g, id);
    if (!v) continue;
    out.push({
      id: v.id,
      name: v.name,
      en: v.en,
      distance: v.distance,
      tier: v.tier,
      scanLevel: v.scanLevel,
      hypotheses: v.hypotheses,
      status: v.status,
      estimatedReq: v.estimatedReq,
      reqConfirmed: v.reqConfirmed,
      hazard: v.hazard,
      estimatedHazardLevel: v.estimatedHazardLevel,
      baseTravelYears: v.baseTravelYears,
      reachable: g.year + v.baseTravelYears + v.commDelay <= g.deadlineYear,
      activeExpedition: v.expeditions[0] ?? null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ship builder
// ---------------------------------------------------------------------------

export interface ExpeditionPreview {
  readonly cards: readonly CardInstance[];
  readonly maxShipCards: number;
  readonly stats: Stats;
  readonly flex: number;
  readonly mass: number;
  readonly hazardShield: number;
  readonly speedBonus: number;
  readonly baseBeta: number;
  readonly massPenalty: number;
  readonly beta: number;
  readonly targetId: SystemId | null;
  readonly distance: number | null;
  readonly travelYears: number | null;
  readonly properYears: number | null;
  readonly arrivalYear: number | null;
  readonly reportYear: number | null;
  readonly arrivalPastDeadline: boolean;
  readonly pastDeadline: boolean;
  readonly matchStatus: MatchStatus | null;
  /** Estimated success probability 0–100 (exact once the star is fully observed). */
  readonly successChance: number | null;
  readonly estimatedReq: Stats | null;
  readonly reqConfirmed: boolean;
  readonly statDeficit: Stats | null;
  readonly effectiveDeficit: number | null;
  readonly estimatedHazardLevel: number | null;
  readonly hazardDeficit: number | null;
  readonly revisit: boolean;
  /** Arrives before a slower ship already bound for the same star. */
  readonly overtakes: boolean;
  /** "" when the launch command would be accepted. */
  readonly launchReason: string;
}

/**
 * Live preview for the ship builder: combined capabilities, speed, schedule and the
 * estimated match against the target, using exactly the rules `launch` applies.
 */
export function selectExpeditionPreview(
  g: GameState,
  cardIds: readonly number[],
  targetId: number | null,
): ExpeditionPreview {
  const cards = cardIds
    .map((id) => handCard(g, id))
    .filter((c): c is CardInstance => c !== undefined);
  const spec = computeExpeditionSpec(cards.map(defOf), g.research);
  const star = targetId !== null && targetId !== 0 ? g.stars[targetId] : undefined;
  const base = {
    cards,
    maxShipCards: maxShipCards(g.research),
    stats: spec.stats,
    flex: spec.flex,
    mass: spec.mass,
    hazardShield: spec.hazardShield,
    speedBonus: spec.speedBonus,
    baseBeta: spec.baseBeta,
    massPenalty: spec.massPenalty,
    beta: spec.beta,
    launchReason: launchReason(g, cardIds, targetId ?? -1),
  };
  if (!star)
    return {
      ...base,
      targetId: null,
      distance: null,
      travelYears: null,
      properYears: null,
      arrivalYear: null,
      reportYear: null,
      arrivalPastDeadline: false,
      pastDeadline: false,
      matchStatus: null,
      successChance: null,
      estimatedReq: null,
      reqConfirmed: false,
      statDeficit: null,
      effectiveDeficit: null,
      estimatedHazardLevel: null,
      hazardDeficit: null,
      revisit: false,
      overtakes: false,
    };
  const d = solDistance(star);
  const f = flight(d, spec.beta);
  const arrivalYear = g.year + f.years;
  const reportYear = arrivalYear + commDelay(d, g.research.comms);
  const m = evaluateMatch(spec, star);
  return {
    ...base,
    targetId: star.id,
    distance: d,
    travelYears: f.years,
    properYears: f.proper,
    arrivalYear,
    reportYear,
    arrivalPastDeadline: arrivalYear > g.deadlineYear,
    pastDeadline: reportYear > g.deadlineYear,
    matchStatus: cards.length ? m.status : null,
    successChance: cards.length ? Math.round(m.chance * 100) : null,
    estimatedReq: m.estimatedReq,
    reqConfirmed: m.confirmed,
    statDeficit: m.statDeficit,
    effectiveDeficit: m.effectiveDeficit,
    estimatedHazardLevel: m.estimatedHazardLevel,
    hazardDeficit: m.hazardDeficit,
    revisit: m.revisit,
    overtakes: overtakesAll(g, star.id, arrivalYear),
  };
}

// ---------------------------------------------------------------------------
// Hand
// ---------------------------------------------------------------------------

export interface HandCardView {
  readonly id: number;
  readonly key: CardKey;
  readonly def: CardDefinition;
  readonly held: boolean;
  readonly canObserve: boolean;
  readonly canResearch: boolean;
}

export function selectHand(g: GameState): HandCardView[] {
  return g.hand.map((c) => {
    const def = defOf(c);
    return {
      id: c.id,
      key: c.key,
      def,
      held: g.heldIds.includes(c.id),
      canObserve: def.scanBonus > 0,
      canResearch: def.researchBonus > 0,
    };
  });
}

/** Observation preview for a hand card on a star; "" when allowed. */
export function selectObserveReason(g: GameState, cardId: number, targetId: number): string {
  return observeReason(g, cardId, targetId);
}

// ---------------------------------------------------------------------------
// Megastructures
// ---------------------------------------------------------------------------

export interface TagGroupView {
  readonly tags: readonly CardTag[];
  readonly labels: readonly string[];
  readonly satisfied: boolean;
}

export type MegastructureStatus = "locked" | "in-progress" | "completed";

export interface MegastructureView {
  readonly id: MegastructureId;
  readonly name: string;
  readonly en: string;
  readonly description: string;
  readonly networkWide: boolean;
  readonly minStars: number;
  readonly requiresMega: MegastructureId | null;
  readonly requiresMegaName: string | null;
  readonly requiresMegaMet: boolean;
  readonly powerWatts: number;
  readonly status: MegastructureStatus;
  /** Star the tag check is shown for: the selected settled star, else the best candidate. */
  readonly focusStar: { readonly id: SystemId; readonly name: string } | null;
  readonly groups: readonly TagGroupView[];
  readonly matchedTags: readonly CardTag[];
  /** Settled stars carrying a tag of the first group (network-wide recipes). */
  readonly qualifyingStars: number;
  readonly records: readonly MegastructureRecordView[];
}

/**
 * Codex view of every recipe. A local recipe is shown for one host only: the selected
 * settled system when it has a record, else the system holding the most advanced known
 * record, else the selected (or best-matching) settled system — so status, progress,
 * prerequisite and tag pills always describe the same star. Network-wide recipes are one
 * entry over the whole known network.
 */
export function selectMegastructures(g: GameState, selectedStarId?: number): MegastructureView[] {
  const settled = visibleSettledOffEarth(g);
  const networkTags = [...new Set(settled.flatMap((s) => s.tags))];
  const known = visibleRecords(g);
  const selected = selectedStarId !== undefined ? g.stars[selectedStarId] : undefined;
  const selectedSettled = selected && settled.includes(selected) ? selected : null;
  return MEGASTRUCTURE_RECIPES.map((recipe) => {
    const own = known.filter((m) => m.id === recipe.id);
    const score = (tags: readonly CardTag[]) =>
      recipe.requiredTagGroups.filter((grp) => grp.some((t) => tags.includes(t))).length;
    let focus: Star | null = null;
    let records = own;
    if (!recipe.networkWide) {
      const hostRecord =
        (selectedSettled && own.find((m) => m.starId === selectedSettled.id)) ??
        [...own].sort(
          (a, b) =>
            Number(b.completed) - Number(a.completed) ||
            b.progress - a.progress ||
            a.starId - b.starId,
        )[0];
      focus = hostRecord
        ? g.stars[hostRecord.starId]!
        : (selectedSettled ??
          [...settled].sort((a, b) => score(b.tags) - score(a.tags) || a.id - b.id)[0] ??
          null);
      const host = focus?.id;
      records = [...own.filter((m) => m.starId === host), ...own.filter((m) => m.starId !== host)];
    }
    const focusRecord = recipe.networkWide
      ? (own.find((m) => m.completed) ?? own[0])
      : records.find((m) => m.starId === focus?.id);
    const status: MegastructureStatus = focusRecord
      ? focusRecord.completed
        ? "completed"
        : "in-progress"
      : "locked";
    const tags = recipe.networkWide ? networkTags : (focus?.tags ?? []);
    const first = recipe.requiredTagGroups[0] ?? [];
    const requiresMega = recipe.requiresMega ?? null;
    const requiresMegaMet =
      requiresMega === null ||
      known.some(
        (m) =>
          m.id === requiresMega &&
          m.completed &&
          (recipe.networkWide || (focus !== null && m.starId === focus.id)),
      );
    return {
      id: recipe.id,
      name: recipe.name,
      en: recipe.en,
      description: recipe.description,
      networkWide: recipe.networkWide === true,
      minStars: recipe.minStars ?? 1,
      requiresMega,
      requiresMegaName: requiresMega
        ? MEGASTRUCTURE_RECIPES.find((r) => r.id === requiresMega)!.name
        : null,
      requiresMegaMet,
      powerWatts: recipe.powerWatts,
      status,
      focusStar: focus ? { id: focus.id, name: focus.name } : null,
      groups: recipe.requiredTagGroups.map((grp) => ({
        tags: grp,
        labels: grp.map((t) => tagLabels[t]),
        satisfied: grp.some((t) => tags.includes(t)),
      })),
      matchedTags: recipe.requiredTagGroups.flat().filter((t) => tags.includes(t)),
      qualifyingStars: settled.filter((s) => first.some((t) => s.tags.includes(t))).length,
      records: records.map((m) => megaRecordView(g, m)),
    };
  });
}

/**
 * Every megastructure record the command post may draw (e.g. star-map glyphs): progress
 * as last received on Earth during play, true progress once the voyage ends.
 */
export function selectVisibleMegastructures(g: GameState): MegastructureRecordView[] {
  return visibleRecords(g).map((m) => megaRecordView(g, m));
}

/** Whether a recipe is satisfied right now at a star (or network-wide), as Earth knows it. */
export function selectRecipeReady(g: GameState, id: MegastructureId, starId?: number): boolean {
  const recipe = MEGASTRUCTURE_RECIPES.find((r) => r.id === id);
  if (!recipe) return false;
  return recipeSatisfied(
    g,
    recipe,
    starId === undefined ? undefined : g.stars[starId],
    g.done ? "truth" : "known",
  );
}

// ---------------------------------------------------------------------------
// Chronicle
// ---------------------------------------------------------------------------

export interface CivilizationNode extends CivilizationView {
  /** Systems belonging to this lineage (home first, then replicator-seeded systems). */
  readonly systems: readonly { readonly id: SystemId; readonly name: string }[];
  readonly evolved: boolean;
}

export interface IncomingTransmission {
  readonly kind: "report" | "evolution";
  readonly at: number;
  readonly starId: SystemId;
  readonly starName: string;
}

export interface Chronicle {
  readonly farthestLy: number;
  readonly civilizations: readonly CivilizationNode[];
  readonly growth: readonly { readonly year: number; readonly count: number }[];
  readonly activeExpeditions: readonly ExpeditionView[];
  readonly incoming: readonly IncomingTransmission[];
  readonly history: readonly HistoryLine[];
  readonly overtakes: number;
  readonly evolvedReceived: number;
  readonly done: boolean;
  readonly won: boolean;
  readonly victoryRoute: VictoryRoute | null;
}

export function selectChronicle(g: GameState): Chronicle {
  const reached = g.expeditions.filter((e) => (g.done ? e.arrived : e.reported));
  const farthestLy = Math.max(
    0,
    ...reached.map((e) => solDistance(g.stars[e.to]!)),
    ...visibleSettledOffEarth(g).map((s) => solDistance(s)),
  );
  const civilizations = g.civilizations.map((civ) => {
    const view = civilizationView(g, civ.id)!;
    const systems = g.stars
      .filter((s) => s.civId === civ.id && visibleSettled(g, s))
      .sort((a, b) => Number(b.id === civ.home) - Number(a.id === civ.home) || a.id - b.id)
      .map((s) => ({ id: s.id, name: s.name }));
    return { ...view, systems, evolved: g.stars[civ.home]!.status === "evolved" };
  });
  // Reports already travelling home are certain; evolved transmissions stay a surprise.
  const incoming: IncomingTransmission[] = [
    ...activeExpeditions(g)
      .filter((e) => g.year >= e.arrival)
      .map((e) => ({
        kind: "report" as const,
        at: e.report,
        starId: e.to,
        starName: g.stars[e.to]!.name,
      })),
    ...(g.done ? g.queue : [])
      .filter((e) => e.kind === "evolution")
      .map((e) => ({
        kind: "evolution" as const,
        at: e.at,
        starId: e.starId,
        starName: g.stars[e.starId]!.name,
      })),
  ].sort((a, b) => a.at - b.at);
  return {
    farthestLy,
    civilizations,
    growth: g.growth,
    activeExpeditions: activeExpeditions(g).map((e) => expeditionView(g, e)),
    incoming,
    history: g.done ? g.history : g.history.filter((h) => !h.trueEvent),
    overtakes: visibleOvertakes(g),
    evolvedReceived: g.evolvedReceived,
    done: g.done,
    won: g.won,
    victoryRoute: g.victoryRoute,
  };
}
