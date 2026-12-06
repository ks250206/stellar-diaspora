/**
 * Save format v2 (DESIGN.md §10 Save / replay): seed + command log + snapshot.
 * Commands are the authority — loading replays them through the reducer, so costs,
 * targets, phases and card ownership are re-verified. The snapshot (turn, year,
 * RNG tuple and a state hash) detects tampering. Older formats are migrated:
 * v0 (`log`) and v1 (`commands`, LCG snapshot) replay under the current rules and keep
 * the longest valid prefix instead of failing on the first command the new rules reject.
 */
import {
  cmdShapeReason,
  newGame,
  reduceTransition,
  rngEquals,
  type Cmd,
  type GameState,
  type RngState,
} from "../domain/game.ts";

export const SAVE_VERSION = 2;
export const MAX_SAVE_BYTES = 512_000;
export const MAX_COMMANDS = 6000;
export const SCENARIO_ID = "earthless-humanity";
export const RULESET = "hard-sf";

export interface SaveSnapshot {
  readonly turn: number;
  readonly year: number;
  readonly rng: RngState;
  readonly hash: string;
}

export interface SaveFile {
  readonly version: 2;
  readonly scenarioId: typeof SCENARIO_ID;
  readonly ruleset: typeof RULESET;
  readonly seed: number;
  readonly commands: readonly Cmd[];
  readonly snapshot: SaveSnapshot;
}

export interface DecodeReport {
  readonly state: GameState;
  readonly migratedFrom: 0 | 1 | 2;
  /** Legacy commands that the current ruleset rejected (and every command after them). */
  readonly dropped: number;
}

const CORRUPT = "未対応または破損したセーブです";
const INVALID_COMMAND = "無効な操作記録です";
const MISMATCH = "保存内容が記録と一致しません";

/** FNV-1a 32-bit over the rule-relevant state (history text excluded). */
export function stateHash(g: GameState): string {
  const text = JSON.stringify([
    g.turn,
    g.year,
    g.rng,
    g.serial,
    g.hand,
    g.deck,
    g.discard,
    g.played,
    g.permanent,
    g.retired,
    g.transit,
    g.market,
    g.buys,
    g.stars.map((s) => [s.site, s.known]),
    g.queue,
    g.waiting,
    g.reserved,
    g.choices,
    g.lineages,
    g.command,
    g.chain,
    g.done,
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function encode(g: GameState): string {
  const file: SaveFile = {
    version: SAVE_VERSION,
    scenarioId: SCENARIO_ID,
    ruleset: RULESET,
    seed: g.seed,
    commands: g.commands,
    snapshot: { turn: g.turn, year: g.year, rng: g.rng, hash: stateHash(g) },
  };
  return JSON.stringify(file);
}

const isSeed = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const isRng = (r: unknown): r is RngState =>
  Array.isArray(r) &&
  r.length === 4 &&
  r.every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 0xffffffff);

export function decodeWithReport(raw: string): DecodeReport {
  if (typeof raw !== "string") throw Error(CORRUPT);
  if (raw.length > MAX_SAVE_BYTES) throw Error("ファイルの上限は 512 KB です");
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw Error(CORRUPT);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error(CORRUPT);
  const o = v as Record<string, unknown>;
  let commands: unknown;
  let migratedFrom: 0 | 1 | 2;
  if (o["version"] === 0) {
    commands = o["log"];
    migratedFrom = 0;
  } else if (o["version"] === 1) {
    if (o["ruleset"] !== undefined && o["ruleset"] !== RULESET) throw Error(CORRUPT);
    commands = o["commands"];
    migratedFrom = 1;
  } else if (o["version"] === SAVE_VERSION) {
    if (o["scenarioId"] !== SCENARIO_ID || o["ruleset"] !== RULESET) throw Error(CORRUPT);
    const snap = o["snapshot"] as Record<string, unknown> | undefined;
    if (
      !snap ||
      typeof snap !== "object" ||
      !Number.isInteger(snap["turn"]) ||
      typeof snap["year"] !== "number" ||
      !isRng(snap["rng"]) ||
      typeof snap["hash"] !== "string"
    )
      throw Error(CORRUPT);
    commands = o["commands"];
    migratedFrom = 2;
  } else throw Error(CORRUPT);
  if (!isSeed(o["seed"]) || !Array.isArray(commands) || commands.length > MAX_COMMANDS)
    throw Error(CORRUPT);

  let g = newGame(o["seed"]);
  let applied = 0;
  for (const c of commands) {
    const shape = cmdShapeReason(c, g.stars.length);
    const t = shape ? null : reduceTransition(g, c as Cmd);
    if (!t || !t.ok) {
      if (migratedFrom === 2) throw Error(INVALID_COMMAND);
      break;
    }
    g = t.state;
    applied++;
  }
  if (migratedFrom === 2) {
    const snap = o["snapshot"] as unknown as SaveSnapshot;
    if (
      snap.turn !== g.turn ||
      snap.year !== g.year ||
      !rngEquals(snap.rng, g.rng) ||
      snap.hash !== stateHash(g)
    )
      throw Error(MISMATCH);
  }
  return { state: g, migratedFrom, dropped: commands.length - applied };
}

/** Restores a game from a save string, migrating legacy formats. */
export function decode(raw: string): GameState {
  return decodeWithReport(raw).state;
}

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("stellar-diaspora", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("slots");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

export async function read(slot = "auto"): Promise<string | undefined> {
  const d = await open();
  return new Promise((res, rej) => {
    const r = d.transaction("slots").objectStore("slots").get(slot);
    r.onsuccess = () => res(r.result as string | undefined);
    r.onerror = () => rej(r.error);
  });
}

export async function save(g: GameState, slot = "auto"): Promise<void> {
  const d = await open();
  return new Promise<void>((res, rej) => {
    const tx = d.transaction("slots", "readwrite");
    tx.objectStore("slots").put(encode(g), slot);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
