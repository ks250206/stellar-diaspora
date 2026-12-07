/**
 * Save format v3 (DESIGN.md §10 セーブ): schema version, scenario, ruleset, seed, the
 * command log and a snapshot (cycle, year, RNG tuple, state hash). Commands are the
 * authority: loading validates each one's shape and replays it through the reducer, so
 * card ownership, targets and timing are re-verified. The snapshot detects tampering.
 * Saves from earlier rulesets (v0–v2) are refused with an explicit reason instead of
 * being silently reinterpreted; raw JSON is never executed or merged into state. The
 * state hash covers the command log itself, and `save` refuses to write anything that
 * `decode` would reject, so a valid slot is never overwritten by an unloadable save.
 */
import {
  cmdShapeReason,
  newGame,
  reduceTransition,
  RULESET,
  rngEquals,
  SCENARIO_ID,
  type Cmd,
  type GameState,
  type RngState,
} from "../domain/game.ts";

export const SAVE_VERSION = 3;
export const MAX_SAVE_BYTES = 512 * 1024;
export const MAX_COMMANDS = 6000;
export { SCENARIO_ID, RULESET };

export interface SaveSnapshot {
  readonly cycle: number;
  readonly year: number;
  readonly rng: RngState;
  readonly hash: string;
}

export interface SaveFile {
  readonly version: typeof SAVE_VERSION;
  readonly scenarioId: typeof SCENARIO_ID;
  readonly ruleset: typeof RULESET;
  readonly seed: number;
  readonly commands: readonly Cmd[];
  readonly snapshot: SaveSnapshot;
}

export interface DecodeReport {
  readonly state: GameState;
  readonly version: typeof SAVE_VERSION;
  readonly commands: number;
}

export const SAVE_ERRORS = {
  corrupt: "未対応または破損したセーブです",
  tooLarge: "ファイルの上限は 512 KB です",
  legacy: "旧版（地球なき人類 1.x）のセーブは 2.0 のルールでは再生できません",
  scenario: "別のシナリオまたはルールセットのセーブです",
  invalidCommand: "無効な操作記録です",
  mismatch: "保存内容が記録と一致しません",
  tooManyCommands: "操作記録が上限（6000件）を超えたため保存できません",
} as const;

/** FNV-1a 32-bit over the rule-relevant state and the command log (history text excluded). */
export function stateHash(g: GameState): string {
  const text = JSON.stringify([
    g.commands,
    g.cycle,
    g.year,
    g.rng,
    g.serial,
    g.hand,
    g.heldIds,
    g.deck,
    g.discard,
    g.transit,
    g.planted,
    g.stars.map((s) => [
      s.scanLevel,
      s.hypotheses,
      s.status,
      s.plantedCards,
      s.tags,
      s.civId,
      s.selfSustaining,
      s.autoSeeded,
      s.received,
    ]),
    g.featuredTargets,
    g.expeditions,
    g.queue,
    g.pendingOutcomes.map((o) => [o.id, o.rewardOptions, o.plantableCards, o.canPlant]),
    g.pendingGifts.map((x) => [x.id, x.cardKey, x.sentYear, x.receivedYear]),
    g.civilizations,
    g.megastructures,
    g.research,
    g.evolvedReceived,
    g.overtakes,
    g.done,
    g.won,
    g.victoryRoute,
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
    snapshot: { cycle: g.cycle, year: g.year, rng: g.rng, hash: stateHash(g) },
  };
  return JSON.stringify(file);
}

const isSeed = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const isRng = (r: unknown): r is RngState =>
  Array.isArray(r) &&
  r.length === 4 &&
  r.every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 0xffffffff);

function byteLength(raw: string): number {
  return new TextEncoder().encode(raw).length;
}

/**
 * Encodes a state for storage, refusing (with a Japanese reason) anything `decode` would
 * reject for its size or command count.
 */
export function encodeForSave(g: GameState): string {
  if (g.commands.length > MAX_COMMANDS) throw Error(SAVE_ERRORS.tooManyCommands);
  const raw = encode(g);
  if (raw.length > MAX_SAVE_BYTES || byteLength(raw) > MAX_SAVE_BYTES)
    throw Error(SAVE_ERRORS.tooLarge);
  return raw;
}

function parseSnapshot(v: unknown): SaveSnapshot {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error(SAVE_ERRORS.corrupt);
  const s = v as Record<string, unknown>;
  if (
    !Number.isInteger(s["cycle"]) ||
    typeof s["year"] !== "number" ||
    !Number.isFinite(s["year"]) ||
    !isRng(s["rng"]) ||
    typeof s["hash"] !== "string" ||
    !/^[0-9a-f]{8}$/.test(s["hash"])
  )
    throw Error(SAVE_ERRORS.corrupt);
  return { cycle: s["cycle"] as number, year: s["year"], rng: s["rng"], hash: s["hash"] };
}

/**
 * Validates and replays a save. Throws a Japanese reason on oversized, corrupt, legacy,
 * foreign, invalid or tampered input; never returns a partially trusted state.
 */
export function decodeWithReport(raw: string): DecodeReport {
  if (typeof raw !== "string") throw Error(SAVE_ERRORS.corrupt);
  if (raw.length > MAX_SAVE_BYTES || byteLength(raw) > MAX_SAVE_BYTES)
    throw Error(SAVE_ERRORS.tooLarge);
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw Error(SAVE_ERRORS.corrupt);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error(SAVE_ERRORS.corrupt);
  const o = v as Record<string, unknown>;
  const version = o["version"];
  if (version === 0 || version === 1 || version === 2) throw Error(SAVE_ERRORS.legacy);
  if (version !== SAVE_VERSION) throw Error(SAVE_ERRORS.corrupt);
  if (o["scenarioId"] !== SCENARIO_ID || o["ruleset"] !== RULESET)
    throw Error(SAVE_ERRORS.scenario);
  const seed = o["seed"];
  const commands = o["commands"];
  if (!isSeed(seed) || !Array.isArray(commands) || commands.length > MAX_COMMANDS)
    throw Error(SAVE_ERRORS.corrupt);
  const snap = parseSnapshot(o["snapshot"]);

  let g = newGame(seed);
  for (const c of commands) {
    if (cmdShapeReason(c, g.stars.length)) throw Error(SAVE_ERRORS.invalidCommand);
    const t = reduceTransition(g, c as Cmd);
    if (!t.ok) throw Error(SAVE_ERRORS.invalidCommand);
    g = t.state;
  }
  // Replay must reproduce the stored log (e.g. no extra hold toggles folded away).
  if (
    g.commands.length !== commands.length ||
    snap.cycle !== g.cycle ||
    snap.year !== g.year ||
    !rngEquals(snap.rng, g.rng) ||
    snap.hash !== stateHash(g)
  )
    throw Error(SAVE_ERRORS.mismatch);
  return { state: g, version: SAVE_VERSION, commands: commands.length };
}

/** Restores a game from a save string. */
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

/** Writes a save slot; validates size and command count before opening IndexedDB. */
export async function save(g: GameState, slot = "auto"): Promise<void> {
  const raw = encodeForSave(g);
  const d = await open();
  return new Promise<void>((res, rej) => {
    const tx = d.transaction("slots", "readwrite");
    tx.objectStore("slots").put(raw, slot);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
