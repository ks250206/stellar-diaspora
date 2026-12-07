/**
 * Pure deterministic reducer of the 2.0 ruleset (DESIGN.md §2, §3, §10).
 * `reduceTransition(state, cmd)` never mutates its input: it returns the next state with
 * the domain facts it produced, or a refusal reason. Time only moves on `advance`, which
 * resolves scheduled events in (at, kindPriority, seq) order until the player has a
 * decision to make, a victory route completes, or the deadline is reached. Victory and
 * defeat are settled only once every received report and transmission is decided.
 */
import { catalog, STARTER_DECK, victoryRouteLabels } from "../../content/catalog.ts";
import { phenomenonInfo } from "../../content/events.ts";
import { ja } from "../../content/ja.ts";
import {
  ackGiftReason,
  activeExpeditions,
  advanceReason,
  defOf,
  HAND_SIZE,
  holdReason,
  IDLE_ADVANCE_YEARS,
  launchReason,
  maxConcurrentExpeditions,
  observeReason,
  RESEARCH_MAX,
  RESEARCH_TRACKS,
  researchReason,
  researchThreshold,
  resolveOutcomeReason,
  scanGain,
  scanPower,
} from "../cards/cards.ts";
import {
  acceptGift,
  advanceMegastructure,
  landAutoSeed,
  plantCardOnStar,
  receiveEvolution,
  receiveIntel,
  revealStar,
} from "../civilization/civilization.ts";
import { buildHypotheses, generateGalaxy, pickFeaturedTargets } from "../galaxy/galaxy.ts";
import { isKnownSettled } from "../knowledge.ts";
import { SALVAGE_REWARDS } from "../galaxy/profiles.ts";
import {
  commDelay,
  computeExpeditionSpec,
  evaluateMatch,
  flight,
  matchAgainst,
  solDistance,
} from "../physics/physics.ts";
import {
  checkVictory,
  DEADLINE_YEAR,
  RULESET,
  SCENARIO_ID,
  START_YEAR,
} from "../scenarios/diaspora2.ts";
import {
  asEventSeq,
  asSystemId,
  asYear,
  type CardKey,
  type Cmd,
  type Expedition,
  type GameState,
  type ResearchProgress,
  type ResearchTrack,
  type ScheduledEvent,
  type Transition,
} from "../types.ts";
import {
  createCard,
  DECISION_KINDS,
  drawTo,
  log,
  nextSeq,
  random,
  recordGrowth,
  schedule,
  shuffle,
  take,
  type Ctx,
} from "./kernel.ts";
import { seedRng } from "./rng.ts";

/** Upper bound on events resolved by one `advance`; exceeding it signals a runaway loop. */
export const MAX_EVENTS_PER_ADVANCE = 10_000;
/** Reward options offered by a successful first survey, a revisit, and a partial outcome. */
export const SUCCESS_REWARD_OPTIONS = 3;
export const REVISIT_REWARD_OPTIONS = 2;
export const PARTIAL_REWARD_OPTIONS = 2;
/** Upper bound on cards in one launch command accepted from untrusted input. */
export const MAX_LAUNCH_IDS = 8;

export function newGame(seed = 2050): GameState {
  const galaxy = generateGalaxy(seedRng(seed));
  const g: GameState = {
    version: 3,
    scenarioId: SCENARIO_ID,
    ruleset: RULESET,
    seed,
    rng: galaxy.rng,
    cycle: 1,
    year: asYear(START_YEAR),
    deadlineYear: asYear(DEADLINE_YEAR),
    serial: 0,
    hand: [],
    heldIds: [],
    deck: [],
    discard: [],
    transit: [],
    planted: [],
    stars: galaxy.stars,
    featuredTargets: [],
    expeditions: [],
    queue: [],
    pendingOutcomes: [],
    pendingGifts: [],
    civilizations: [],
    megastructures: [],
    research: { propulsion: 0, propulsionXp: 0, hull: 0, hullXp: 0, comms: 0, commsXp: 0 },
    evolvedReceived: 0,
    overtakes: 0,
    history: [],
    commands: [],
    growth: [{ year: asYear(START_YEAR), count: 1 }],
    done: false,
    won: false,
    victoryRoute: null,
  };
  g.deck = STARTER_DECK.map((k) => createCard(g, k));
  shuffle(g, g.deck);
  drawTo(g, HAND_SIZE);
  g.featuredTargets = pickFeaturedTargets(g);
  log(g, "西暦2050年、太陽系から最初の恒星間遠征の準備が始まった。");
  return g;
}

// ---------------------------------------------------------------------------
// Command shape and validation
// ---------------------------------------------------------------------------

const CMD_KINDS: readonly Cmd["kind"][] = [
  "launch",
  "observe",
  "research",
  "hold",
  "advance",
  "resolveOutcome",
  "ackGift",
];

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** Runtime shape check for untrusted commands (saves, UI). "" when well-formed. */
export function cmdShapeReason(cmd: unknown, starCount: number): string {
  if (!cmd || typeof cmd !== "object" || Array.isArray(cmd)) return ja.errors.unknownCommand;
  const c = cmd as Record<string, unknown>;
  const kind = c["kind"];
  if (typeof kind !== "string" || !CMD_KINDS.includes(kind as Cmd["kind"]))
    return ja.errors.unknownCommand;
  const star = (v: unknown) => isInt(v) && v >= 0 && v < starCount;
  switch (kind as Cmd["kind"]) {
    case "launch": {
      const ids = c["cardIds"];
      if (!Array.isArray(ids) || ids.length > MAX_LAUNCH_IDS || !ids.every(isInt))
        return ja.errors.unknownCommand;
      return star(c["target"]) ? "" : ja.errors.selectTarget;
    }
    case "observe":
      if (!isInt(c["cardId"])) return ja.errors.unknownCommand;
      return star(c["target"]) ? "" : ja.errors.selectTarget;
    case "research":
      if (!isInt(c["cardId"])) return ja.errors.unknownCommand;
      return RESEARCH_TRACKS.includes(c["track"] as ResearchTrack) ? "" : ja.errors.invalidTrack;
    case "hold":
      return isInt(c["cardId"]) ? "" : ja.errors.unknownCommand;
    case "advance":
      return "";
    case "resolveOutcome":
      if (!isInt(c["outcomeId"]) || !isInt(c["rewardIndex"])) return ja.errors.invalidChoice;
      return c["plantCardId"] === undefined || isInt(c["plantCardId"])
        ? ""
        : ja.errors.invalidPlant;
    case "ackGift":
      return isInt(c["giftId"]) && typeof c["accept"] === "boolean" ? "" : ja.errors.invalidGift;
  }
}

/** Plain-data copy of a well-formed command (drops unknown properties). */
export function cloneCmd(cmd: Cmd): Cmd {
  switch (cmd.kind) {
    case "launch":
      return { kind: "launch", cardIds: [...cmd.cardIds], target: cmd.target };
    case "observe":
      return { kind: "observe", cardId: cmd.cardId, target: cmd.target };
    case "research":
      return { kind: "research", cardId: cmd.cardId, track: cmd.track };
    case "hold":
      return { kind: "hold", cardId: cmd.cardId };
    case "advance":
      return { kind: "advance" };
    case "resolveOutcome":
      return cmd.plantCardId === undefined
        ? { kind: "resolveOutcome", outcomeId: cmd.outcomeId, rewardIndex: cmd.rewardIndex }
        : {
            kind: "resolveOutcome",
            outcomeId: cmd.outcomeId,
            rewardIndex: cmd.rewardIndex,
            plantCardId: cmd.plantCardId,
          };
    case "ackGift":
      return { kind: "ackGift", giftId: cmd.giftId, accept: cmd.accept };
  }
}

/** Rule-level validation of a well-formed command; "" when allowed. */
export function commandReason(g: GameState, cmd: Cmd): string {
  switch (cmd.kind) {
    case "launch":
      return launchReason(g, cmd.cardIds, cmd.target);
    case "observe":
      return observeReason(g, cmd.cardId, cmd.target);
    case "research":
      return researchReason(g, cmd.cardId, cmd.track);
    case "hold":
      return holdReason(g, cmd.cardId);
    case "advance":
      return advanceReason(g);
    case "resolveOutcome":
      return resolveOutcomeReason(g, cmd.outcomeId, cmd.rewardIndex, cmd.plantCardId);
    case "ackGift":
      return ackGiftReason(g, cmd.giftId);
  }
}

// ---------------------------------------------------------------------------
// Player commands
// ---------------------------------------------------------------------------

function launch(c: Ctx, cardIds: readonly number[], target: number): void {
  const { g } = c;
  const cards = cardIds.map((id) => take(g.hand, id)!);
  g.heldIds = g.heldIds.filter((h) => !cardIds.includes(h));
  g.transit.push(...cards);
  const star = g.stars[target]!;
  const spec = computeExpeditionSpec(cards.map(defOf), g.research);
  const d = solDistance(star);
  const f = flight(d, spec.beta);
  const match = evaluateMatch(spec, star);
  const arrival = g.year + f.years;
  const exp: Expedition = {
    id: asEventSeq(nextSeq(g)),
    from: asSystemId(0),
    to: star.id,
    cards: cards.map((x) => ({ id: x.id, key: x.key })),
    stats: spec.stats,
    flex: spec.flex,
    hazardShield: spec.hazardShield,
    beta: spec.beta,
    properYears: f.proper,
    departure: g.year,
    arrival: asYear(arrival),
    report: asYear(arrival + commDelay(d, g.research.comms)),
    risky: match.status !== "ready",
    arrived: false,
    reported: false,
    overtook: false,
    overtaken: false,
  };
  g.expeditions.push(exp);
  // Both times are fixed at departure: the report leaves the star on arrival at light speed.
  schedule(g, { kind: "arrival", at: arrival, starId: star.id, expeditionId: exp.id });
  schedule(g, { kind: "report", at: exp.report, starId: star.id, expeditionId: exp.id });
  c.ev.push({
    kind: "expedition_launched",
    year: g.year,
    expeditionId: exp.id,
    to: star.id,
    beta: spec.beta,
    risky: exp.risky,
  });
  log(
    g,
    star.name +
      "へ遠征船を発射（" +
      cards.map((x) => catalog[x.key].name).join("・") +
      "、" +
      spec.beta.toFixed(2) +
      "c、到着予定" +
      Math.floor(arrival) +
      "年）。",
  );
}

function observe(c: Ctx, cardId: number, target: number): void {
  const { g } = c;
  const card = take(g.hand, cardId)!;
  g.heldIds = g.heldIds.filter((h) => h !== cardId);
  g.discard.push(card);
  const star = g.stars[target]!;
  const gain = scanGain(scanPower(defOf(card), g.research.comms));
  const level = Math.min(2, star.scanLevel + gain) as 0 | 1 | 2;
  const h = buildHypotheses(star.truth, level, g.rng, star.hypotheses);
  g.rng = h.rng;
  star.hypotheses = h.hypotheses;
  star.scanLevel = level;
  star.received = g.year;
  c.ev.push({ kind: "star_observed", year: g.year, starId: star.id, scanLevel: level });
  log(g, catalog[card.key].name + "で" + star.name + "を観測（精度" + level + "）。");
}

const XP_KEY = {
  propulsion: "propulsionXp",
  hull: "hullXp",
  comms: "commsXp",
} as const satisfies Record<ResearchTrack, keyof ResearchProgress>;

const RESEARCH_NAMES: Readonly<Record<ResearchTrack, string>> = {
  propulsion: "推進",
  hull: "船体",
  comms: "通信",
};

function research(c: Ctx, cardId: number, track: ResearchTrack): void {
  const { g } = c;
  const card = take(g.hand, cardId)!;
  g.heldIds = g.heldIds.filter((h) => h !== cardId);
  g.discard.push(card);
  const r = g.research;
  const xpKey = XP_KEY[track];
  r[xpKey] += defOf(card).researchBonus;
  while (r[track] < RESEARCH_MAX[track] && r[xpKey] >= researchThreshold(r[track])) {
    r[xpKey] -= researchThreshold(r[track]);
    r[track]++;
    log(g, RESEARCH_NAMES[track] + "研究が段階" + r[track] + "に到達。");
  }
  if (r[track] >= RESEARCH_MAX[track]) r[xpKey] = 0;
  c.ev.push({ kind: "research_progressed", year: g.year, track, level: r[track] });
}

function hold(c: Ctx, cardId: number): void {
  const { g } = c;
  const card = g.hand.find((x) => x.id === cardId)!;
  // At most one held card: holding another replaces it, holding it again releases it.
  const held = !g.heldIds.includes(card.id);
  g.heldIds = held ? [card.id] : [];
  c.ev.push({ kind: "card_held", year: g.year, cardId: card.id, held });
}

function resolveOutcome(
  c: Ctx,
  outcomeId: number,
  rewardIndex: number,
  plantCardId?: number,
): void {
  const { g } = c;
  const i = g.pendingOutcomes.findIndex((o) => o.id === outcomeId);
  const o = g.pendingOutcomes.splice(i, 1)[0]!;
  const exp = g.expeditions.find((e) => e.id === o.expeditionId);
  const rewardKey = o.rewardOptions[rewardIndex]!;
  g.discard.push(createCard(g, rewardKey));
  let plantedKey: CardKey | undefined;
  if (plantCardId !== undefined) {
    const card = o.plantableCards.find((x) => x.id === plantCardId)!;
    plantCardOnStar(c, o.starId, card);
    plantedKey = card.key;
  }
  for (const card of exp?.cards ?? []) {
    const back = take(g.transit, card.id);
    if (back) g.discard.push(back);
  }
  c.ev.push(
    plantedKey
      ? { kind: "outcome_resolved", year: g.year, starId: o.starId, rewardKey, plantedKey }
      : { kind: "outcome_resolved", year: g.year, starId: o.starId, rewardKey },
  );
  log(g, g.stars[o.starId]!.name + "の報告から「" + catalog[rewardKey].name + "」を受け取った。");
}

function ackGift(c: Ctx, giftId: number, accept: boolean): void {
  const { g } = c;
  const i = g.pendingGifts.findIndex((x) => x.id === giftId);
  const gift = g.pendingGifts.splice(i, 1)[0]!;
  const name = catalog[gift.cardKey].name;
  const when =
    "（" +
    g.stars[gift.fromStar]!.name +
    "、送信" +
    Math.floor(gift.sentYear) +
    "年・受信" +
    Math.floor(gift.receivedYear) +
    "年）";
  if (accept) {
    acceptGift(g, gift.cardKey);
    log(g, "進化技術「" + name + "」をデッキに加えた" + when + "。");
  } else log(g, "進化技術「" + name + "」の受け取りを見送った" + when + "。");
}

// ---------------------------------------------------------------------------
// Scheduled events
// ---------------------------------------------------------------------------

/** True arrival at the star: overtaking, success roll and the light-speed report. */
function arrive(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const exp = g.expeditions.find((x) => x.id === e.expeditionId);
  if (!exp || exp.arrived) return;
  exp.arrived = true;
  const star = g.stars[exp.to]!;
  // Overtaking (後発先着): a ship launched in a strictly earlier year is still in flight.
  const overtaken = g.expeditions.filter(
    (o) => o.to === exp.to && !o.arrived && o.departure < exp.departure,
  );
  if (overtaken.length) {
    exp.overtook = true;
    for (const o of overtaken) o.overtaken = true;
    g.overtakes++;
    c.ev.push({
      kind: "overtake_arrived",
      year: g.year,
      expeditionId: exp.id,
      starId: star.id,
      beta: exp.beta,
    });
    log(g, "後発の遠征船が先行船を追い越して" + star.name + "に到着した。", true);
  }
  // An overtaken ship always finds the site already worked by the faster one and can only
  // salvage, independent of what Earth later chose to plant from that ship's report.
  let succeeded: boolean;
  if (exp.overtaken) succeeded = false;
  else if (star.civId !== null) succeeded = true;
  else {
    const m = matchAgainst(exp, star.truth.req, star.truth.hazardLevel);
    succeeded = random(g) < m.chance;
  }
  exp.succeeded = succeeded;
  c.ev.push({
    kind: "expedition_arrived",
    year: g.year,
    expeditionId: exp.id,
    starId: star.id,
    succeeded,
    overtook: exp.overtook,
  });
  log(g, star.name + "に遠征船が到着（" + (succeeded ? "成功" : "部分成果") + "）。", true);
}

function pickDistinct(g: GameState, keys: readonly CardKey[], n: number): CardKey[] {
  const pool = [...new Set(keys)];
  shuffle(g, pool);
  return pool.slice(0, n);
}

/** Earth receives the report: knowledge of the star and the reward/planting decision. */
function receiveReport(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const exp = g.expeditions.find((x) => x.id === e.expeditionId);
  if (!exp || exp.reported || !exp.arrived) return;
  exp.reported = true;
  const star = g.stars[exp.to]!;
  const truth = star.truth;
  const revisit = star.civId !== null;
  revealStar(star);
  // The report is also how Earth may first learn that a replicator colony is already there.
  if (revisit && !isKnownSettled(star)) {
    star.status = "settled";
    recordGrowth(g);
  } else if (star.status === "unexplored") star.status = "surveyed";
  star.received = g.year;
  const success = exp.succeeded === true;
  const info = phenomenonInfo[truth.phenomenon];
  const rewardOptions = success
    ? pickDistinct(g, truth.rewardPool, revisit ? REVISIT_REWARD_OPTIONS : SUCCESS_REWARD_OPTIONS)
    : pickDistinct(
        g,
        [...SALVAGE_REWARDS, ...truth.rewardPool.filter((k) => catalog[k].mass <= 2)],
        PARTIAL_REWARD_OPTIONS,
      );
  const plantableCards = success ? exp.cards.map((x) => ({ id: x.id, key: x.key })) : [];
  const s = exp.stats;
  const r = truth.req;
  const summary =
    star.name +
    "：" +
    (success ? (revisit ? "入植地への補給" : "探査成功") : "部分成果") +
    "（工業" +
    s.industry +
    "・科学" +
    s.science +
    "・居住" +
    s.habitat +
    " / 要求 工業" +
    r.industry +
    "・科学" +
    r.science +
    "・居住" +
    r.habitat +
    "）";
  g.pendingOutcomes.push({
    id: asEventSeq(nextSeq(g)),
    expeditionId: exp.id,
    starId: star.id,
    outcome: success ? "success" : "partial",
    overtook: exp.overtook,
    storyTitle: success ? info.successTitle : info.partialTitle,
    storyBody: success ? info.successBody : info.partialBody,
    summary,
    rewardOptions,
    plantableCards,
    canPlant: success && plantableCards.length > 0,
  });
  c.ev.push({
    kind: "report_received",
    year: g.year,
    outcomeId: g.pendingOutcomes.at(-1)!.id,
    starId: star.id,
    outcome: success ? "success" : "partial",
  });
  log(g, star.name + "からの報告を受信（" + (success ? "成功" : "部分成果") + "）。");
}

function handle(c: Ctx, e: ScheduledEvent): void {
  switch (e.kind) {
    case "arrival":
      return arrive(c, e);
    case "report":
      return receiveReport(c, e);
    case "evolution":
      return receiveEvolution(c, e);
    case "mega_step":
      return advanceMegastructure(c, e);
    case "auto_seed":
      return landAutoSeed(c, e);
    case "intel":
      return receiveIntel(c, e);
  }
}

// ---------------------------------------------------------------------------
// Time, victory and defeat
// ---------------------------------------------------------------------------

function hasPending(g: GameState): boolean {
  return g.pendingOutcomes.length > 0 || g.pendingGifts.length > 0;
}

function finish(c: Ctx, won: boolean): void {
  const { g } = c;
  g.done = true;
  g.won = won;
  g.victoryRoute = won ? checkVictory(g) : null;
  c.ev.push({ kind: "game_ended", year: g.year, won, route: g.victoryRoute });
  if (won && g.victoryRoute) {
    const label = victoryRouteLabels[g.victoryRoute];
    log(g, label.name + "の経路を達成：「" + label.title + "」");
  } else log(g, ja.time.expired);
}

/**
 * Ends the voyage once no received decision is left open: victory as soon as Earth knows
 * a route is complete, defeat at the deadline once every event due by then is resolved.
 */
function settle(c: Ctx): void {
  const { g } = c;
  if (g.done || hasPending(g)) return;
  if (checkVictory(g)) finish(c, true);
  else if (g.year >= g.deadlineYear && !g.queue.some((e) => e.at <= g.deadlineYear))
    finish(c, false);
}

function refreshHand(g: GameState): void {
  const keep = g.hand.filter((x) => g.heldIds.includes(x.id));
  g.discard.push(...g.hand.filter((x) => !g.heldIds.includes(x.id)));
  g.hand = keep;
  g.heldIds = [];
  drawTo(g, HAND_SIZE);
}

/** Earth-forecastable stop of the next `advance` and whether it waits for a report. */
interface AdvancePlan {
  readonly target: number;
  readonly awaitingReport: boolean;
}

function planAdvance(g: GameState): AdvancePlan {
  // Only Earth's own schedule is forecastable: report and arrival years are fixed at launch.
  const report = g.queue.find((e) => e.kind === "report" && e.at <= g.deadlineYear);
  const arrival = g.queue.find((e) => e.kind === "arrival" && e.at <= g.deadlineYear);
  let target = report ? report.at : arrival ? arrival.at : g.year + IDLE_ADVANCE_YEARS;
  if (activeExpeditions(g).length < maxConcurrentExpeditions(g.research))
    target = Math.min(target, g.year + IDLE_ADVANCE_YEARS);
  target = Math.min(target, g.deadlineYear);
  return { target, awaitingReport: report !== undefined && report.at <= target };
}

/**
 * Year the next `advance` will stop at unless an unannounced transmission (evolved
 * blueprint, news of a replicator landing or construction step) arrives first or Earth
 * learns that a route is complete. Computed from Earth's own schedule only.
 */
export function plannedAdvanceYear(g: GameState): number {
  return g.done ? g.year : planAdvance(g).target;
}

/**
 * Event-driven time jump (DESIGN.md §3 「次の出来事や判断の時点へ進み」). The planned stop
 * is the next report due before the deadline, else the next arrival, else IDLE_ADVANCE_YEARS
 * ahead; an empty expedition slot is itself a decision point, so the jump never exceeds
 * IDLE_ADVANCE_YEARS while one is free. Events resolve in (at, kindPriority, seq) order.
 * The clock stops early when a received report or transmission needs a decision, when
 * Earth learns a route is complete, or — unless a report is already awaited — when news
 * of a local event arrives. Every event sharing the stopping timestamp is resolved before
 * stopping, so simultaneous decisions are presented together. Clamped to the deadline;
 * events after it are never pre-empted.
 */
function advance(c: Ctx): void {
  const { g } = c;
  const from = g.year;
  const plan = planAdvance(g);
  let processed = 0;
  let stopAt: number | null = null;
  while (g.queue.length) {
    const e = g.queue[0]!;
    if (e.at > (stopAt ?? plan.target)) break;
    if (++processed > MAX_EVENTS_PER_ADVANCE) throw Error(ja.errors.eventLimit);
    g.queue.shift();
    g.year = e.at;
    handle(c, e);
    if (stopAt !== null) continue;
    if (
      checkVictory(g) ||
      (DECISION_KINDS.includes(e.kind) && hasPending(g)) ||
      (e.kind === "intel" && !plan.awaitingReport)
    )
      stopAt = e.at;
  }
  g.year = asYear(stopAt ?? Math.max(g.year, plan.target));
  c.ev.push({ kind: "time_jumped", fromYear: from, toYear: g.year });
  g.cycle++;
  refreshHand(g);
  g.featuredTargets = pickFeaturedTargets(g);
  recordGrowth(g);
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function apply(c: Ctx, cmd: Cmd): void {
  switch (cmd.kind) {
    case "launch":
      return launch(c, cmd.cardIds, cmd.target);
    case "observe":
      return observe(c, cmd.cardId, cmd.target);
    case "research":
      return research(c, cmd.cardId, cmd.track);
    case "hold":
      return hold(c, cmd.cardId);
    case "advance":
      return advance(c);
    case "resolveOutcome":
      return resolveOutcome(c, cmd.outcomeId, cmd.rewardIndex, cmd.plantCardId);
    case "ackGift":
      return ackGift(c, cmd.giftId, cmd.accept);
  }
}

/**
 * Pure transition: validates the command, applies it to a deep copy and returns the next
 * state with its domain events, or `{ ok: false, reason }` leaving the input untouched.
 */
export function reduceTransition(state: GameState, cmd: Cmd): Transition {
  const shape = cmdShapeReason(cmd, state.stars.length);
  if (shape) return { ok: false, reason: shape };
  const reason = commandReason(state, cmd);
  if (reason) return { ok: false, reason };
  const g = structuredClone(state);
  const c: Ctx = { g, ev: [] };
  try {
    apply(c, cmd);
    settle(c);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  appendCommand(g, state, cmd);
  return { ok: true, state: g, events: c.ev };
}

/**
 * Held card ids after replaying the hold-relevant effects of `commands` from the last
 * hand refresh (`advance`): holds toggle or replace, spent cards leave the hand.
 */
function replayHeld(commands: readonly Cmd[]): number[] {
  let start = commands.length;
  while (start > 0 && commands[start - 1]!.kind !== "advance") start--;
  let held: number[] = [];
  for (const cmd of commands.slice(start)) {
    if (cmd.kind === "hold") held = held.includes(cmd.cardId) ? [] : [cmd.cardId];
    else if (cmd.kind === "launch") held = held.filter((h) => !cmd.cardIds.includes(h));
    else if (cmd.kind === "observe" || cmd.kind === "research")
      held = held.filter((h) => h !== cmd.cardId);
  }
  return held;
}

const sameIds = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Records an accepted command. Consecutive `hold` commands only change which single card
 * is held, so a run of them is folded into at most one equivalent `hold` (none when the
 * run cancels out). Replaying the compacted log reproduces the same state, and toggling
 * the same card on and off can no longer grow the history without bound.
 */
function appendCommand(g: GameState, before: GameState, cmd: Cmd): void {
  const prev = g.commands.at(-1);
  if (cmd.kind === "hold" && prev?.kind === "hold") {
    const base = replayHeld(g.commands.slice(0, -1));
    // Only fold when the log faithfully explains the held card before this command.
    if (sameIds(replayHeld(g.commands), before.heldIds)) {
      g.commands.pop();
      if (sameIds(base, g.heldIds)) return;
      const id = g.heldIds[0] ?? base[0]!;
      g.commands.push({ kind: "hold", cardId: id });
      return;
    }
  }
  g.commands.push(cloneCmd(cmd));
}

/** Throwing wrapper around `reduceTransition`. */
export function reduce(state: GameState, cmd: Cmd): GameState {
  const t = reduceTransition(state, cmd);
  if (!t.ok) throw Error(t.reason);
  return t.state;
}
