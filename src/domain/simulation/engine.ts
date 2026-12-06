/**
 * Pure deterministic reducer (DESIGN.md §10): `reduceTransition(state, cmd)` never mutates
 * its input and returns either the next state with the domain facts it produced, or a
 * refusal reason. Events resolve in (atYear, kindPriority, seq) order up to each turn
 * boundary; reports, orders, research and policies travel at light speed.
 */
import { catalog } from "../../content/catalog.ts";
import { discoveryStories } from "../../content/events.ts";
import { ja } from "../../content/ja.ts";
import { buyReason, effectOf, fillMarket, playReason, rotateMarket } from "../cards/cards.ts";
import {
  advanceSwarms,
  applyCharter,
  applyDirective,
  automate,
  buildHabitat,
  install,
  LOCAL_BUILD_COST,
  MAX_SLOTS,
  POLICY_MODES,
  policyReason,
  probeArrival,
  produce,
  receivePolicyOrder,
  replicatorStage,
  setLocalPolicies,
  settleColony,
} from "../civilization/civilization.ts";
import { generateGalaxy, START_YEAR } from "../galaxy/galaxy.ts";
import { distance, flight, selectInterstellarPropulsion } from "../physics/physics.ts";
import { era, MAX_TURNS, stepYears, win } from "../scenarios/earthless.ts";
import {
  asBeta,
  asCardInstanceId,
  asCivId,
  asSystemId,
  asYear,
  type CardInstance,
  type CardKey,
  type Cmd,
  type DomainEvent,
  type GameState,
  type PolicyMode,
  type ScheduledEvent,
  type Star,
  type TechId,
  type Transition,
} from "../types.ts";
import {
  createCard,
  dock,
  forecastReport,
  launch,
  log,
  messageAt,
  MISSION_KEYS,
  notice,
  release,
  reserve,
  retireTransit,
  schedule,
  shuffle,
  SURVEY_KEYS,
  union,
  type Ctx,
} from "./kernel.ts";
import { seedRng } from "./rng.ts";

export const HAND_SIZE = 5;
/** Upper bound on events resolved in one turn; exceeding it signals a runaway loop. */
export const MAX_EVENTS_PER_TURN = 50_000;
export const INITIAL_MARKET: readonly CardKey[] = ["fusion", "factory", "lab", "scope", "moon"];

export function newGame(seed = 2050): GameState {
  const galaxy = generateGalaxy(seedRng(seed));
  const g: GameState = {
    version: 2,
    scenarioId: "earthless-humanity",
    ruleset: "hard-sf",
    seed,
    rng: galaxy.rng,
    turn: 1,
    year: asYear(START_YEAR),
    serial: 0,
    hand: [],
    deck: [],
    discard: [],
    played: [],
    permanent: [],
    retired: [],
    transit: [],
    market: [...INITIAL_MARKET],
    buys: 0,
    retiredThisTurn: false,
    stars: galaxy.stars,
    queue: [],
    reserved: [],
    flights: [],
    waiting: [],
    choices: [],
    history: [],
    commands: [],
    chain: false,
    lineages: [
      { id: asCivId(0), parent: asCivId(-1), year: asYear(START_YEAR), home: asSystemId(0) },
    ],
    command: asSystemId(0),
    done: false,
    growth: [1],
    overtakes: 0,
  };
  const start: CardKey[] = ["industry", "science", "shuttle", "industry", "science"];
  g.hand = start.map((k) => createCard(g, k));
  const deck: CardKey[] = ["industry", "industry", "industry", "science", "science"];
  g.deck = deck.map((k) => createCard(g, k));
  shuffle(g, g.deck);
  log(g, "太陽系から星間文明の記録を開始。");
  return g;
}

// ---------------------------------------------------------------------------
// Command validation
// ---------------------------------------------------------------------------

const CMD_KINDS = ["play", "buy", "retire", "choice", "policy", "end", "command"] as const;

/** Runtime shape check for untrusted commands (saves, UI). "" when well-formed. */
export function cmdShapeReason(cmd: unknown, starCount: number): string {
  if (!cmd || typeof cmd !== "object") return ja.errors.unknownCommand;
  const c = cmd as Record<string, unknown>;
  if (!CMD_KINDS.includes(c["kind"] as (typeof CMD_KINDS)[number])) return ja.errors.unknownCommand;
  const int = (v: unknown) => typeof v === "number" && Number.isInteger(v);
  const star = (v: unknown) => int(v) && (v as number) >= 0 && (v as number) < starCount;
  switch (c["kind"]) {
    case "play":
      return int(c["id"]) && star(c["target"]) ? "" : ja.errors.unknownCommand;
    case "retire":
      return int(c["id"]) ? "" : ja.errors.unknownCommand;
    case "buy":
      return typeof c["key"] === "string" && Object.hasOwn(catalog, c["key"])
        ? ""
        : ja.errors.unknownCommand;
    case "choice":
      return int(c["n"]) ? "" : ja.errors.invalidChoice;
    case "command":
      return star(c["target"]) ? "" : ja.errors.unknownCommand;
    case "policy": {
      const p = c["policies"];
      return star(c["target"]) &&
        Array.isArray(p) &&
        p.length <= 2 &&
        p.every((m) => POLICY_MODES.includes(m as PolicyMode))
        ? ""
        : ja.errors.unknownCommand;
    }
    default:
      return "";
  }
}

function cloneCmd(cmd: Cmd): Cmd {
  switch (cmd.kind) {
    case "play":
      return { kind: "play", id: cmd.id, target: cmd.target };
    case "buy":
      return { kind: "buy", key: cmd.key };
    case "retire":
      return { kind: "retire", id: cmd.id };
    case "choice":
      return { kind: "choice", n: cmd.n };
    case "policy":
      return { kind: "policy", target: cmd.target, policies: [...cmd.policies] };
    case "command":
      return { kind: "command", target: cmd.target };
    case "end":
      return { kind: "end" };
  }
}

// ---------------------------------------------------------------------------
// Card effects
// ---------------------------------------------------------------------------

function research(c: Ctx, card: CardInstance, techId: TechId): void {
  const { g } = c;
  const home = g.stars[g.command]!;
  if (!home.site.tech.includes(techId)) home.site.tech.push(techId);
  g.permanent.push(card);
  c.ev.push({ kind: "tech_researched", year: g.year, techId, atSystem: home.id });
  log(g, catalog[card.key].name + "の研究が" + home.name + "で完了。");
  for (const s of g.stars) {
    if (s.id === home.id || !(s.site.hab || s.site.repStage > 0)) continue;
    schedule(g, {
      kind: "tech",
      at: messageAt(g, home.id, s.id),
      from: home.id,
      to: s.id,
      key: card.key,
      card: card.id,
      auto: false,
      parent: home.site.civ,
    });
  }
}

/** Light-speed construction or policy order; materials are drawn on arrival. */
function sendOrder(c: Ctx, card: CardInstance, b: Star): void {
  const { g } = c;
  const home = g.stars[g.command]!;
  g.transit.push(card);
  schedule(g, {
    kind: "order",
    at: messageAt(g, home.id, b.id),
    from: home.id,
    to: b.id,
    key: card.key,
    card: card.id,
    auto: false,
    parent: home.site.civ,
  });
  c.ev.push({ kind: "order_queued", year: g.year, to: b.id, key: card.key });
  log(g, b.name + "へ" + catalog[card.key].name + "の指令を送信。");
}

/** O'Neill cylinder crew: one order travelling at colony-ship cruise speed. */
function sendHabitat(c: Ctx, card: CardInstance, b: Star): void {
  const { g } = c;
  const home = g.stars[g.command]!;
  const spec = selectInterstellarPropulsion(home.site.tech, "colony")!;
  const f = flight(distance(home, b), spec.beta);
  g.transit.push(card);
  reserve(g, b.id);
  const e = schedule(g, {
    kind: "order",
    at: g.year + f.years,
    from: home.id,
    to: b.id,
    key: card.key,
    card: card.id,
    auto: false,
    parent: home.site.civ,
    beta: spec.beta,
  });
  e.cargoTech = [...home.site.tech];
  g.flights.push({
    id: e.seq,
    from: home.id,
    to: b.id,
    key: card.key,
    hull: "colony",
    propulsion: spec.id,
    beta: spec.beta,
    departure: g.year,
    arrival: e.at,
    report: forecastReport(g, e.at, b.id, e.cargoTech),
    properYears: f.proper,
  });
  c.ev.push({ kind: "order_queued", year: g.year, to: b.id, key: card.key });
  c.ev.push({
    kind: "mission_launched",
    year: g.year,
    from: home.id,
    to: b.id,
    key: card.key,
    beta: spec.beta,
    auto: false,
  });
  log(g, b.name + "へオニールシリンダー建設団を派遣。");
}

function play(c: Ctx, cmd: Cmd & { kind: "play" }): string {
  const { g } = c;
  const i = g.hand.findIndex((x) => x.id === cmd.id);
  if (i < 0) return ja.errors.notInHand;
  const card = g.hand[i]!;
  const reason = playReason(g, card, cmd.target);
  if (reason) return reason;
  g.hand.splice(i, 1);
  const home = g.stars[g.command]!;
  const b = g.stars[cmd.target]!;
  const local = b.id === home.id;
  const effect = effectOf(card.key);
  c.ev.push({ kind: "card_played", year: g.year, cardId: card.id, key: card.key, target: b.id });
  switch (effect.kind) {
    case "gain":
      home.site.i += effect.resource.industry;
      home.site.s += effect.resource.science;
      g.played.push(card);
      break;
    case "unlock":
      research(c, card, effect.techId);
      break;
    case "launch":
      if (local) {
        const bonus = effect.solarSurveyBonus ?? { industry: 0, science: 0 };
        home.site.i += bonus.industry;
        home.site.s += bonus.science;
        g.played.push(card);
        log(g, home.name + "内を調査し、工業力 " + bonus.industry + " を回収。");
      } else {
        g.transit.push(card);
        launch(c, home.id, b.id, card.key, effect.hullId, {
          card: card.id,
          auto: false,
          policies: home.site.policies,
        });
        log(g, b.name + "へ" + catalog[card.key].name + "を派遣。");
      }
      break;
    case "install":
      if (effect.facilityId === "habitat") sendHabitat(c, card, b);
      else if (local) {
        install(c, b.id, card.key);
        g.permanent.push(card);
      } else sendOrder(c, card, b);
      break;
    case "setPolicy":
      if (effect.policyKind === "directive" && local) {
        applyDirective(c, b.id);
        g.permanent.push(card);
        notice(c, b.id, card.key);
      } else sendOrder(c, card, b);
      break;
    case "startProject":
      if (local) {
        install(c, b.id, card.key);
        g.permanent.push(card);
      } else sendOrder(c, card, b);
      break;
  }
  return "";
}

function buy(c: Ctx, key: CardKey): string {
  const { g } = c;
  const reason = buyReason(g, key);
  if (reason) return reason;
  const p = g.stars[g.command]!.site;
  const [ci, cs] = catalog[key].cost;
  p.i -= ci;
  p.s -= cs;
  g.buys++;
  const idx = g.market.indexOf(key);
  if (idx >= 0) g.market[idx] = null;
  g.discard.push(createCard(g, key));
  c.ev.push({ kind: "card_bought", year: g.year, key });
  return "";
}

function choose(c: Ctx, n: number): string {
  const { g } = c;
  const id = g.choices[0];
  if (id === undefined || !Number.isInteger(n) || n < 0 || n > 2) return ja.errors.invalidChoice;
  g.choices.shift();
  const star = g.stars[id]!;
  const story = discoveryStories[star.signal]!;
  const option = story.options[n as 0 | 1 | 2];
  const home = g.stars[g.command]!.site;
  const r = option.reward;
  switch (r.kind) {
    case "card":
      g.discard.push(createCard(g, r.key));
      break;
    case "resource":
      home.i += r.industry;
      home.s += r.science;
      break;
    case "card_and_resource":
      g.discard.push(createCard(g, r.key));
      home.i += r.industry;
      home.s += r.science;
      break;
    case "local_boost":
      home.industry += r.industryDelta;
      home.research += r.researchDelta;
      if (r.archive) home.archive = true;
      break;
  }
  c.ev.push({ kind: "discovery_resolved", year: g.year, systemId: id, choiceIndex: n });
  log(g, star.name + "の発見「" + story.title + "」— " + option.label + "。");
  return "";
}

function retire(c: Ctx, id: number): string {
  const { g } = c;
  const i = g.hand.findIndex((x) => x.id === id);
  const p = g.stars[g.command]!.site;
  if (i < 0) return ja.errors.notInHand;
  if (g.retiredThisTurn || p.s < 1) return ja.errors.retireLimit;
  p.s--;
  g.retiredThisTurn = true;
  const [card] = g.hand.splice(i, 1);
  g.retired.push(card!);
  c.ev.push({ kind: "card_retired", year: g.year, cardId: card!.id, key: card!.key });
  return "";
}

function policy(c: Ctx, cmd: Cmd & { kind: "policy" }): string {
  const { g } = c;
  const reason = policyReason(g, cmd.target, cmd.policies);
  if (reason) return reason;
  const home = g.stars[g.command]!;
  const b = g.stars[cmd.target]!;
  if (b.id === home.id) {
    setLocalPolicies(c, b.id, cmd.policies);
    log(g, b.name + "の方針を即時更新。");
    return "";
  }
  schedule(g, {
    kind: "policy",
    at: messageAt(g, home.id, b.id),
    from: home.id,
    to: b.id,
    key: "directive",
    card: asCardInstanceId(0),
    auto: false,
    parent: home.site.civ,
    policies: [...cmd.policies],
  });
  c.ev.push({ kind: "order_queued", year: g.year, to: b.id, key: "directive" });
  log(g, b.name + "へ方針指令を光速で送信。");
  return "";
}

function transfer(c: Ctx, target: number): string {
  const { g } = c;
  const home = g.stars[g.command]!;
  const b = g.stars[target];
  if (
    !b ||
    !b.known.hab ||
    b.known.civ !== 0 ||
    b.known.stagnant ||
    b.id === home.id ||
    g.queue.some((e) => e.kind === "transfer")
  )
    return ja.errors.cannotTransfer;
  schedule(g, {
    kind: "transfer",
    at: messageAt(g, home.id, b.id),
    from: home.id,
    to: b.id,
    key: "shuttle",
    card: asCardInstanceId(0),
    auto: false,
    parent: home.site.civ,
  });
  log(g, b.name + "へ指令拠点の移転を送信。");
  return "";
}

// ---------------------------------------------------------------------------
// Event processing
// ---------------------------------------------------------------------------

function arrival(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  const name = catalog[e.key].name;
  if (SURVEY_KEYS.includes(e.key) && p.survey) {
    // A later, faster ship already surveyed this system: dock the records, no new rewards.
    p.tech = union(p.tech, e.cargoTech);
    c.ev.push({ kind: "mission_arrived", year: g.year, to: b.id, key: e.key, overtaken: true });
    log(g, b.name + "に" + name + "が遅れて到着。先着した後発船の記録と照合して退役。", true);
    retireTransit(c, e.card);
    notice(c, b.id, e.key, { card: e.card, flight: e.seq });
    return;
  }
  if (g.queue.some((x) => x.kind === "arrival" && x.to === e.to && x.seq < e.seq)) {
    g.overtakes++;
    c.ev.push({
      kind: "overtake_arrived",
      year: g.year,
      to: b.id,
      key: e.key,
      beta: e.beta ?? asBeta(0),
    });
    log(g, "後発先着: " + name + "が先行船を追い越して" + b.name + "に到着。", true);
  }
  c.ev.push({ kind: "mission_arrived", year: g.year, to: b.id, key: e.key, overtaken: false });
  if (e.key === "colony") return settleColony(c, e);
  if (e.key === "probe") return probeArrival(c, e);
  p.survey = true;
  p.tech = union(p.tech, e.cargoTech);
  dock(g, e.card);
  log(g, b.name + "に" + name + "が到着し調査を開始。", true);
  notice(c, b.id, e.key, { card: e.card, flight: e.seq });
}

function receiveTech(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const effect = effectOf(e.key);
  if (effect.kind !== "unlock") return;
  const p = g.stars[e.to]!.site;
  if (!p.tech.includes(effect.techId)) {
    p.tech.push(effect.techId);
    c.ev.push({ kind: "tech_received", year: g.year, techId: effect.techId, atSystem: e.to });
  }
  notice(c, e.to, e.key);
}

function receiveOrder(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  const p = b.site;
  const effect = effectOf(e.key);
  if (effect.kind === "install" && effect.facilityId === "habitat") return buildHabitat(c, e);
  if (effect.kind === "setPolicy") {
    if (effect.policyKind === "charter") applyCharter(c, b.id);
    else applyDirective(c, b.id);
    dock(g, e.card);
    notice(c, b.id, e.key);
    return;
  }
  if (!p.hab || p.civ !== e.parent) {
    log(g, b.name + "は" + catalog[e.key].name + "の指令を実行できなかった。", true);
    retireTransit(c, e.card);
    notice(c, b.id, e.key);
    return;
  }
  if (p.i < LOCAL_BUILD_COST || p.slots >= MAX_SLOTS) {
    if (!g.waiting.includes(e)) g.waiting.push(e);
    return;
  }
  p.i -= LOCAL_BUILD_COST;
  install(c, b.id, e.key);
  dock(g, e.card);
}

function receiveTransfer(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const b = g.stars[e.to]!;
  if (b.site.civ !== 0 || !b.site.hab || b.site.stagnant) {
    log(g, b.name + "への指令拠点移転は成立しなかった。", true);
    return;
  }
  g.command = b.id;
  b.known = structuredClone(b.site);
  b.received = g.year;
  fillMarket(g);
  c.ev.push({ kind: "command_transferred", year: g.year, to: b.id });
  log(g, "指令拠点が" + b.name + "へ移転。", true);
}

/** Whether the discovery story of a star was already reported through another star. */
function storyTaken(g: GameState, star: Star): boolean {
  return g.stars.some(
    (s) => s.id !== 0 && s.id !== star.id && s.signal === star.signal && s.known.survey,
  );
}

function receiveNotice(c: Ctx, e: ScheduledEvent): void {
  const { g } = c;
  const star = g.stars[e.from]!;
  // Older reports from the same system still in flight are superseded by this one.
  for (const q of g.queue)
    if (q.kind === "notice" && q.from === e.from && q.seq < e.seq && q.data) delete q.data;
  if (e.data && e.from !== g.command) {
    const old = star.known;
    const data = e.data;
    if (!old.survey && data.survey && !storyTaken(g, star)) {
      g.choices.push(star.id);
      c.ev.push({
        kind: "discovery_received",
        year: g.year,
        systemId: star.id,
        storyIndex: star.signal,
      });
    }
    star.known = data;
    star.received = g.year;
    if (!old.survey && data.survey) log(g, star.name + "から初の探査報告を受信。");
    if (!old.hab && data.hab) log(g, star.name + "の居住拠点開設を確認。");
    if (old.civ !== data.civ) log(g, star.name + "の独立を確認。");
    if (!old.rep && data.rep) log(g, star.name + "の自律工場が稼働。");
    if (!old.stagnant && data.stagnant) log(g, star.name + "の停滞を確認。");
  }
  for (const id of e.observedIds ?? []) g.stars[id]!.known.observed = true;
  if (MISSION_KEYS.includes(e.key)) {
    release(g, star.id);
    g.flights = g.flights.filter((f) => !(f.to === star.id && f.report <= g.year));
  }
}

function process(c: Ctx, e: ScheduledEvent): void {
  switch (e.kind) {
    case "arrival":
      return arrival(c, e);
    case "build":
      replicatorStage(c, e);
      return;
    case "tech":
      return receiveTech(c, e);
    case "order":
      return receiveOrder(c, e);
    case "policy":
      return receivePolicyOrder(c, e);
    case "transfer":
      return receiveTransfer(c, e);
    case "notice":
      return receiveNotice(c, e);
  }
}

function syncCommand(g: GameState): void {
  const home = g.stars[g.command]!;
  home.known = structuredClone(home.site);
  home.received = g.year;
}

function draw(g: GameState): void {
  while (g.hand.length < HAND_SIZE) {
    if (!g.deck.length) {
      if (!g.discard.length) break;
      g.deck = g.discard.splice(0);
      shuffle(g, g.deck);
    }
    g.hand.push(g.deck.pop()!);
  }
}

/** Resolves one turn: events → production/upkeep → swarms → waiting orders → automation. */
function tick(c: Ctx): void {
  const { g } = c;
  const end = g.year + stepYears(g.turn);
  let guard = 0;
  while (g.queue.length && g.queue[0]!.at <= end) {
    if (++guard > MAX_EVENTS_PER_TURN) throw Error("イベント処理が上限を超えました");
    const e = g.queue.shift()!;
    g.year = e.at;
    process(c, e);
  }
  g.year = asYear(end);
  produce(c);
  advanceSwarms(c);
  for (const e of g.waiting.splice(0)) process(c, e);
  automate(c);
  syncCommand(g);
  g.growth.push(g.stars.filter((s) => s.known.hab).length);
  c.ev.push({ kind: "turn_ended", year: g.year, turn: g.turn });
  const extinct = !g.stars.some((s) => s.site.hab && (s.site.i > 0 || s.site.industry > 0));
  if (g.turn >= MAX_TURNS || extinct) {
    g.done = true;
    const won = !extinct && win(g);
    log(
      g,
      won ? "地球を除く存続条件を達成。" : extinct ? "全拠点が失われた。" : "最終確認期間が終了。",
      true,
    );
    c.ev.push({ kind: "game_ended", year: g.year, won });
    return;
  }
  const prevEra = era(g.turn);
  g.turn++;
  if (era(g.turn) !== prevEra)
    log(g, ["太陽系開拓", "恒星間航行", "星間文明"][era(g.turn)] + "の時代へ。");
  g.buys = 0;
  g.retiredThisTurn = false;
  g.discard.push(...g.hand, ...g.played);
  g.hand = [];
  g.played = [];
  draw(g);
  rotateMarket(g);
  fillMarket(g);
}

function apply(c: Ctx, cmd: Cmd): string {
  switch (cmd.kind) {
    case "end":
      tick(c);
      return "";
    case "buy":
      return buy(c, cmd.key);
    case "play":
      return play(c, cmd);
    case "retire":
      return retire(c, cmd.id);
    case "choice":
      return choose(c, cmd.n);
    case "policy":
      return policy(c, cmd);
    case "command":
      return transfer(c, cmd.target);
  }
}

/** Pure transition: the input state is never mutated. */
export function reduceTransition(state: GameState, cmd: Cmd): Transition {
  if (state.done) return { ok: false, reason: ja.errors.gameOver };
  const shape = cmdShapeReason(cmd, state.stars.length);
  if (shape) return { ok: false, reason: shape };
  const g = structuredClone(state) as GameState;
  const ev: DomainEvent[] = [];
  let reason: string;
  try {
    reason = apply({ g, ev }, cmd);
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
  if (reason) return { ok: false, reason };
  syncCommand(g);
  g.commands.push(cloneCmd(cmd));
  return { ok: true, state: g, events: ev };
}

/** Convenience wrapper that throws the refusal reason. */
export function reduce(state: GameState, cmd: Cmd): GameState {
  const t = reduceTransition(state, cmd);
  if (!t.ok) throw Error(t.reason);
  return t.state;
}
