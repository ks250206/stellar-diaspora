import { catalog, stories, type Key } from "../content/catalog.ts";
export interface Instance {
  id: number;
  key: Key;
}
export interface Site {
  i: number;
  s: number;
  hab: boolean;
  archive: boolean;
  industry: number;
  research: number;
  survey: boolean;
  observed: boolean;
  factory: boolean;
  yard: boolean;
  rep: boolean;
  nextGeneration: boolean;
  civ: number;
  cool: number;
  swarm: number;
  project: boolean;
  tech: Key[];
  slots: number;
}
export interface Star {
  id: number;
  name: string;
  en: string;
  xyz: [number, number, number];
  type: string;
  rich: number;
  habitable: boolean;
  signal: number;
  site: Site;
  known: Site;
  received: number;
}
type EventKind = "arrival" | "build" | "notice" | "tech" | "order" | "transfer";
export interface Event {
  kind: EventKind;
  at: number;
  seq: number;
  from: number;
  to: number;
  key: Key;
  card: number;
  data?: Site;
  cargoTech?: Key[];
  auto: boolean;
  parent: number;
}
export interface Line {
  year: number;
  text: string;
}
export type Cmd =
  | { kind: "play"; id: number; target: number }
  | { kind: "buy"; key: Key }
  | { kind: "retire"; id: number }
  | { kind: "choice"; n: number }
  | { kind: "end" }
  | { kind: "command"; target: number };
export interface State {
  version: 1;
  seed: number;
  rng: number;
  turn: number;
  year: number;
  serial: number;
  hand: Instance[];
  deck: Instance[];
  discard: Instance[];
  played: Instance[];
  permanent: Instance[];
  retired: Instance[];
  transit: Instance[];
  market: (Key | null)[];
  buys: number;
  retiredThisTurn: boolean;
  stars: Star[];
  queue: Event[];
  reserved: number[];
  // Flight plans remain visible to the issuing station until its receipt arrives.
  flights: {
    from: number;
    to: number;
    key: Key;
    departure: number;
    arrival: number;
    report: number;
  }[];
  waiting: Event[];
  choices: number[];
  history: Line[];
  commands: Cmd[];
  chain: boolean;
  lineages: { id: number; parent: number; year: number; home: number }[];
  command: number;
  done: boolean;
  growth: number[];
}
export const era = (turn: number) => (turn <= 10 ? 0 : turn <= 20 ? 1 : 2);
export const stepYears = (turn: number) => [25, 500, 10000][era(turn)]!;
const emptySite = (): Site => ({
  i: 0,
  s: 0,
  hab: false,
  archive: false,
  industry: 0,
  research: 0,
  survey: false,
  observed: false,
  factory: false,
  yard: false,
  rep: false,
  nextGeneration: false,
  civ: 0,
  cool: 0,
  swarm: 0,
  project: false,
  tech: [],
  slots: 0,
});
export const independent = (p: Site) => p.hab && p.archive && p.industry >= 1 && p.research >= 1;
export function goals(g: State, known = false) {
  const sites = g.stars.slice(1).map((s) => (known ? s.known : s.site));
  return [
    sites.filter(independent).length,
    new Set(sites.filter(independent).map((p) => p.civ)).size,
    sites.filter((p) => p.archive).length,
    Number(known ? sites.some((s) => s.nextGeneration) : g.chain),
  ];
}
export const limits = [20, 3, 5, 1];
export const win = (g: State) => goals(g).every((n, i) => n >= limits[i]!);
export const stages = (p: Site) =>
  independent(p) ? "自立" : p.hab ? "拠点" : p.survey ? "調査済" : p.observed ? "観測済" : "未探査";
export function distance(a: Star, b: Star) {
  return Math.hypot(...a.xyz.map((x, i) => x - b.xyz[i]!));
}
export function flight(d: number, beta: number) {
  if (beta <= 0 || beta >= 1 || !Number.isFinite(beta) || d < 0 || !Number.isFinite(d))
    throw Error("航行値が範囲外です");
  return { years: d / beta, proper: (d / beta) * Math.sqrt(1 - beta * beta) };
}
function random(g: State) {
  g.rng = (Math.imul(1664525, g.rng) + 1013904223) >>> 0;
  return g.rng / 4294967296;
}
function shuffle<T>(g: State, a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random(g) * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
}
function log(g: State, text: string) {
  g.history.push({ year: g.year, text });
}
function create(g: State, key: Key) {
  return { id: ++g.serial, key };
}
const fixed: [string, string, number, number, number][] = [
  ["太陽系", "Sol", 0, 0, 0],
  ["ケンタウルス座α星", "Alpha Centauri", -3.7, 1.8, 1.47],
  ["バーナード星", "Barnard’s Star", 2.5, 4.6, -2.82],
  ["ウォルフ359", "Wolf 359", 3.8, -6.2, 2.79],
  ["ラランド21185", "Lalande 21185", -4.1, -6.8, -2.5],
  ["シリウス", "Sirius", 7.7, 0.9, 3.8],
  ["ルイテン726-8", "Luyten 726-8", -7.7, 2.95, -3.5],
  ["ロス154", "Ross 154", -1.3, 9.3, 2.65],
  ["エリダヌス座ε星", "Epsilon Eridani", -0.9, -10, 2.9],
  ["プロキオン", "Procyon", 9.5, 5.5, -3.1],
  ["くじら座τ星", "Tau Ceti", -9, -6.3, -4.6],
];
export function newGame(seed = 2050): State {
  const g: State = {
    version: 1,
    seed,
    rng: seed >>> 0,
    turn: 1,
    year: 2050,
    serial: 0,
    hand: [],
    deck: [],
    discard: [],
    played: [],
    permanent: [],
    retired: [],
    transit: [],
    market: ["fusion", "factory", "lab", "scope", "moon"],
    buys: 0,
    retiredThisTurn: false,
    stars: [],
    queue: [],
    reserved: [],
    flights: [],
    waiting: [],
    choices: [],
    history: [],
    commands: [],
    chain: false,
    lineages: [{ id: 0, parent: -1, year: 2050, home: 0 }],
    command: 0,
    done: false,
    growth: [1],
  };
  for (let id = 0; id < 96; id++) {
    const f = fixed[id],
      r = 12 + random(g) * 65,
      az = random(g) * 2 * Math.PI,
      z = 2 * random(g) - 1,
      h = Math.sqrt(1 - z * z);
    const xyz: Star["xyz"] = f
      ? [f[2], f[3], f[4]]
      : [r * h * Math.cos(az), r * h * Math.sin(az), r * z];
    const p = emptySite();
    if (!id) Object.assign(p, { survey: true, hab: true, archive: true, industry: 1, research: 1 });
    g.stars.push({
      id,
      name: f?.[0] ?? "カタログ星 " + (100 + id),
      en: f?.[1] ?? "SD " + (100 + id),
      xyz,
      type: id ? ["M", "K", "G", "F", "A"][Math.floor(random(g) * 5)]! : "G",
      rich: 1 + Math.floor(random(g) * 3),
      habitable: id < 4 || random(g) > 0.45,
      signal: Math.floor(random(g) * stories.length),
      site: p,
      known: { ...p },
      received: 2050,
    });
  }
  const start: Key[] = ["industry", "science", "shuttle", "industry", "science"];
  g.hand = start.map((k) => create(g, k));
  g.deck = (["industry", "industry", "industry", "science", "science"] as Key[]).map((k) =>
    create(g, k),
  );
  shuffle(g, g.deck);
  log(g, "太陽系から星間文明の記録を開始。");
  return g;
}
const byDistance = (g: State, from: number) =>
  g.stars.slice(1).sort((a, b) => distance(g.stars[from]!, a) - distance(g.stars[from]!, b));
const hasCard = (g: State, k: Key) =>
  [...g.hand, ...g.deck, ...g.discard, ...g.permanent, ...g.transit].some((c) => c.key === k);
function unlocked(p: Site, k: Key) {
  const n = catalog[k].needs;
  return n === "yard" ? p.yard : n === "factory" ? p.factory : !n || p.tech.includes(n as Key);
}
export function buyReason(g: State, k: Key) {
  const p = g.stars[g.command]!.site,
    c = catalog[k];
  if (g.done) return "航海終了";
  if (g.buys >= 2) return "購入上限 2 枚";
  if (k !== "industry" && k !== "science" && !g.market.includes(k)) return "市場にありません";
  if (!unlocked(p, k)) return "前提技術が必要";
  if (c.kind === "research" && hasCard(g, k)) return "取得済み";
  if (c.cost[0] > p.i || c.cost[1] > p.s) return "資源不足";
  return "";
}
function fillMarket(g: State) {
  const p = g.stars[g.command]!.site;
  const eligible = (Object.keys(catalog) as Key[]).filter(
    (k) =>
      !["industry", "science", "shuttle"].includes(k) &&
      unlocked(p, k) &&
      !(catalog[k].kind === "research" && hasCard(g, k)),
  );
  shuffle(g, eligible);
  const priority: Key[] = ["fusion", "factory", "yard", "probe", "charter", "lab"];
  const next = priority.find(
    (k) =>
      eligible.includes(k) &&
      (!hasCard(g, k) ||
        (k === "charter" &&
          g.lineages.length < 3 &&
          !g.hand.concat(g.deck, g.discard, g.transit).some((c) => c.key === k))),
  );
  g.market = g.market.map((k) => (k && eligible.includes(k) ? k : null));
  if (next && !g.market.includes(next))
    g.market[g.market.includes(null) ? g.market.indexOf(null) : 4] = next;
  for (let i = 0; i < 5; i++)
    if (!g.market[i]) g.market[i] = eligible.find((k) => !g.market.includes(k)) ?? null;
}
export function playReason(g: State, c: Instance, t: number) {
  const a = g.stars[g.command]!,
    b = g.stars[t];
  if (g.done) return "航海終了";
  if (!b) return "対象を選択";
  const k = c.key,
    p = b.known,
    local = t === a.id;
  if (catalog[k].kind === "resource" || catalog[k].kind === "research") return "";
  if (!local && !a.site.tech.includes("fusion")) return "核融合推進の研究が必要";
  if (k === "shuttle" && local && t === 0) return "";
  if (["shuttle", "scout", "probe", "colony"].includes(k)) {
    if (local) return "出発地以外を選択";
    if (g.reserved.includes(t)) return "遠征予約済み";
    if (k === "colony" && (!p.survey || !b.habitable || p.hab))
      return "調査済みの居住可能星系を選択";
    if (k === "probe" && (!a.site.yard || p.hab)) return "造船所から未開拓星系を選択";
    if ((k === "scout" || k === "shuttle") && p.survey) return "未調査の星系を選択";
    return "";
  }
  if (k === "charter") {
    if (!t || local || !independent(p) || p.civ !== 0 || g.lineages.length >= 3)
      return "地球外の未分岐自立拠点が必要";
    if ([...g.queue, ...g.waiting].some((e) => e.key === k && e.kind === "order" && e.to === t))
      return "憲章は送信済み";
    return "";
  }
  if (!local && p.civ !== 0) return "独立系統への直接指令は不可";
  const reservations = [...g.queue, ...g.waiting].filter(
    (e) => e.kind === "order" && e.to === t && e.key !== "charter",
  );
  if (p.slots + reservations.length >= 8) return "建設枠が満杯";
  if (k === "habitat" && g.reserved.includes(t)) return "遠征予約済み";
  if (k === "moon" && t !== 0) return "太陽系専用";
  if (k === "habitat" && !p.survey) return "調査済みの星系が必要";
  if (!p.hab && k !== "habitat") return "居住拠点が必要";
  if (k === "yard" && !p.factory) return "現地に軌道工場が必要";
  if (k === "swarm" && (!p.yard || p.project)) return "未着工の造船所が必要";
  if (k === "archive" && (p.research === 0 || p.archive)) return "研究班と未設置の知識庫が必要";
  return "";
}
const order: EventKind[] = ["arrival", "tech", "order", "build", "transfer", "notice"];
function schedule(
  g: State,
  kind: EventKind,
  at: number,
  from: number,
  to: number,
  key: Key,
  card = 0,
  auto = false,
  parent = 0,
) {
  const e: Event = { kind, at, seq: ++g.serial, from, to, key, card, auto, parent };
  g.queue.push(e);
  return e;
}
function notice(g: State, id: number, key: Key) {
  const s = g.stars[id]!;
  if (id === g.command) {
    s.known = structuredClone(s.site);
    s.received = g.year;
    return;
  }
  const delay = distance(s, g.stars[g.command]!) + (s.site.tech.includes("laser") ? 0.25 : 2);
  schedule(g, "notice", g.year + delay, id, g.command, key).data = structuredClone(s.site);
}
function dock(g: State, id: number) {
  const i = g.transit.findIndex((c) => c.id === id);
  if (i >= 0) g.permanent.push(...g.transit.splice(i, 1));
}
function install(g: State, id: number, k: Key) {
  const p = g.stars[id]!.site;
  if (k === "charter") {
    if (independent(p) && p.civ === 0 && g.lineages.length < 3) {
      p.civ = g.lineages.length;
      g.lineages.push({ id: p.civ, parent: 0, year: g.year, home: id });
    }
  } else {
    p.slots++;
    if (k === "factory") p.factory = true;
    if (k === "factory" || k === "mine") p.industry += 2;
    if (k === "moon") p.industry++;
    if (k === "lab") p.research++;
    if (k === "archive") p.archive = true;
    if (k === "habitat") {
      p.hab = true;
      p.research = Math.max(1, p.research);
    }
    if (k === "yard") p.yard = true;
    if (k === "swarm") p.project = true;
    if (k === "scope") {
      for (const s of byDistance(g, id)
        .filter((s) => !s.known.observed && !s.known.survey)
        .slice(0, 2)) {
        s.known.observed = true;
        s.site.observed = true;
      }
    }
  }
  notice(g, id, k);
}
function launch(g: State, from: number, to: number, k: Key, card: number, auto = false) {
  const d = distance(g.stars[from]!, g.stars[to]!);
  g.reserved.push(to);
  const arrival = schedule(
    g,
    "arrival",
    g.year + flight(d, 0.1).years,
    from,
    to,
    k,
    card,
    auto,
    g.stars[from]!.site.civ,
  );
  arrival.cargoTech = [...g.stars[from]!.site.tech];
  if (from === g.command)
    g.flights.push({
      from,
      to,
      key: k,
      departure: g.year,
      arrival: arrival.at,
      report:
        arrival.at +
        (k === "probe" ? 12 : 0) +
        distance(g.stars[to]!, g.stars[g.command]!) +
        (arrival.cargoTech.includes("laser") ? 0.25 : 2),
    });
}
function process(g: State, e: Event) {
  const b = g.stars[e.to]!,
    p = b.site;
  switch (e.kind) {
    case "arrival":
      p.survey = true;
      if (e.key === "probe") {
        schedule(g, "build", g.year + 12, e.from, e.to, e.key, e.card, e.auto, e.parent);
        break;
      }
      if (e.key === "colony") {
        p.hab = true;
        p.research = 1;
        p.i += 6;
        p.s += 3;
        p.civ = e.parent;
        p.tech = [...new Set([...p.tech, ...(e.cargoTech ?? [])])];
      }
      dock(g, e.card);
      notice(g, b.id, e.key);
      break;
    case "build":
      Object.assign(p, {
        survey: true,
        hab: true,
        archive: true,
        factory: true,
        yard: true,
        rep: true,
        industry: b.rich + 2,
        research: 1,
        i: 4,
        s: 2,
        civ: e.parent,
        cool: g.turn + 1,
        tech: [...new Set([...p.tech, "fusion" as Key])],
        slots: 4,
        nextGeneration: e.auto && e.from !== 0,
      });
      if (e.auto && e.from !== 0 && independent(g.stars[e.from]!.site)) g.chain = true;
      dock(g, e.card);
      notice(g, b.id, e.key);
      break;
    case "tech":
      if (!p.tech.includes(e.key)) p.tech.push(e.key);
      notice(g, b.id, e.key);
      break;
    case "order":
      if (e.key !== "charter" && (p.i < 1 || p.slots >= 8)) {
        g.waiting.push(e);
        break;
      }
      if (e.key !== "charter") p.i--;
      install(g, b.id, e.key);
      dock(g, e.card);
      break;
    case "transfer":
      if (p.civ === 0 && p.hab) {
        g.command = b.id;
        b.known = structuredClone(p);
        fillMarket(g);
      }
      break;
    case "notice": {
      const star = g.stars[e.from]!,
        old = star.known;
      if (e.data) {
        star.known = e.data;
        star.received = g.year;
        if (!old.survey && e.data.survey) {
          g.choices.push(star.id);
          log(g, star.name + "から初の探査報告を受信。");
        }
        if (old.civ !== e.data.civ) log(g, star.name + "が独立憲章を批准。");
        if (!old.rep && e.data.rep) log(g, star.name + "の自律工場が稼働。");
      }
      if (["shuttle", "scout", "probe", "colony"].includes(e.key)) {
        g.reserved = g.reserved.filter((n) => n !== e.from);
        g.flights = g.flights.filter((f) => f.to !== e.from);
      }
      break;
    }
  }
}
function tick(g: State) {
  const end = g.year + stepYears(g.turn);
  for (;;) {
    g.queue.sort(
      (a, b) => a.at - b.at || order.indexOf(a.kind) - order.indexOf(b.kind) || a.seq - b.seq,
    );
    if (!g.queue.length || g.queue[0]!.at > end) break;
    const e = g.queue.shift()!;
    g.year = e.at;
    process(g, e);
  }
  g.year = end;
  for (const b of g.stars) {
    const p = b.site;
    if (!p.hab) continue;
    p.i += p.industry;
    if (b.id !== 0) p.i = Math.max(0, p.i - 1);
    p.s += p.research;
    if (p.project && p.i >= 3 && p.swarm < 0.5) {
      p.i -= 3;
      p.swarm = p.swarm === 0 ? 0.01 : p.swarm === 0.01 ? 0.1 : 0.5;
      p.industry += 2;
      notice(g, b.id, "swarm");
    }
    if (b.id === g.command) b.known = structuredClone(p);
  }
  const pending = g.waiting.splice(0);
  for (const e of pending) process(g, e);
  let budget = 8;
  for (const b of g.stars) {
    const p = b.site;
    if (
      !budget ||
      !p.yard ||
      !p.factory ||
      !independent(p) ||
      p.cool > g.turn ||
      p.i < 4 ||
      !p.tech.includes("fusion")
    )
      continue;
    const rep = p.rep;
    const target = byDistance(g, b.id).find(
      (s) => s.id !== b.id && !(rep ? s.site.hab : s.site.survey) && !g.reserved.includes(s.id),
    );
    if (!target) continue;
    p.i -= 3;
    p.cool = g.turn + 2;
    budget--;
    launch(g, b.id, target.id, rep ? "probe" : "scout", 0, true);
  }
  g.growth.push(1 + goals(g, true)[0]!);
  if (g.turn === 30 || !g.stars.some((s) => s.site.hab && (s.site.i > 0 || s.site.industry > 0))) {
    g.done = true;
    log(g, win(g) ? "地球を除く存続条件を達成。" : "最終確認期間が終了。");
    return;
  }
  g.turn++;
  g.buys = 0;
  g.retiredThisTurn = false;
  g.discard.push(...g.hand, ...g.played);
  g.hand = [];
  g.played = [];
  while (g.hand.length < 5) {
    if (!g.deck.length) {
      if (!g.discard.length) break;
      g.deck = g.discard.splice(0);
      shuffle(g, g.deck);
    }
    g.hand.push(g.deck.pop()!);
  }
  fillMarket(g);
}
export function reduce(prev: State, cmd: Cmd): State {
  if (prev.done) throw Error("航海は終了しました");
  const g = structuredClone(prev),
    home = g.stars[g.command]!,
    p = home.site;
  switch (cmd.kind) {
    case "end":
      tick(g);
      break;
    case "buy": {
      const k = cmd.key,
        r = buyReason(g, k);
      if (r) throw Error(r);
      const c = catalog[k];
      p.i -= c.cost[0];
      p.s -= c.cost[1];
      g.buys++;
      const idx = g.market.indexOf(k);
      if (idx >= 0) g.market[idx] = null;
      g.discard.push(create(g, k));
      break;
    }
    case "command": {
      const b = g.stars[cmd.target];
      if (
        !b?.known.hab ||
        b.known.civ ||
        g.command === b.id ||
        g.queue.some((e) => e.kind === "transfer")
      )
        throw Error("指令拠点を移せません");
      schedule(g, "transfer", g.year + distance(home, b), home.id, b.id, "shuttle");
      break;
    }
    case "choice": {
      const id = g.choices.shift();
      if (id === undefined || ![0, 1, 2].includes(cmd.n)) throw Error("選択肢が無効です");
      const k = (["science2", "industry3", "scout"] as const)[cmd.n]!;
      g.discard.push(create(g, k));
      log(g, g.stars[id]!.name + "の発見を記録。" + catalog[k].name + "を獲得。");
      break;
    }
    case "retire": {
      const i = g.hand.findIndex((c) => c.id === cmd.id);
      if (i < 0 || g.retiredThisTurn || p.s < 1)
        throw Error("技術刷新は毎ターン1回、科学力1が必要です");
      p.s--;
      g.retiredThisTurn = true;
      g.retired.push(...g.hand.splice(i, 1));
      break;
    }
    case "play": {
      const i = g.hand.findIndex((c) => c.id === cmd.id);
      if (i < 0) throw Error("手札にありません");
      const c = g.hand[i]!,
        k = c.key,
        r = playReason(g, c, cmd.target);
      if (r) throw Error(r);
      g.hand.splice(i, 1);
      const b = g.stars[cmd.target]!,
        kind = catalog[k].kind;
      if (kind === "resource") {
        if (k === "industry" || k === "industry3") p.i += k === "industry" ? 2 : 3;
        else p.s += k === "science" ? 1 : 2;
        g.played.push(c);
      } else if (kind === "research") {
        p.tech.push(k);
        g.permanent.push(c);
        for (const s of g.stars.filter((s) => s.id !== home.id && s.site.hab))
          schedule(g, "tech", g.year + distance(home, s), home.id, s.id, k);
        log(g, catalog[k].name + "の研究が完了。");
      } else if (kind === "ship") {
        if (k === "shuttle" && b.id === 0 && home.id === 0) {
          p.i += 2;
          g.played.push(c);
          log(g, "太陽系内を調査し、工業力 2 を回収。");
        } else {
          g.transit.push(c);
          launch(g, home.id, b.id, k, c.id);
          log(g, b.name + "へ" + catalog[k].name + "を派遣。");
        }
      } else if (b.id === home.id) {
        install(g, b.id, k);
        g.permanent.push(c);
      } else {
        g.transit.push(c);
        const d = distance(home, b);
        schedule(g, "order", g.year + (k === "habitat" ? d / 0.1 : d), home.id, b.id, k, c.id);
        if (k === "habitat") launch(g, home.id, b.id, "colony", 0);
      }
      break;
    }
    default:
      throw Error("不明な操作です");
  }
  g.stars[g.command]!.known = structuredClone(g.stars[g.command]!.site);
  g.commands.push(cmd);
  return g;
}
