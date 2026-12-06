import { newGame, reduce, type State, type Cmd } from "../domain/game";
import { catalog } from "../content/catalog";
// Commands are the authority. Replaying verifies costs, targets, phase and instance ownership.
export function encode(g: State) {
  return JSON.stringify({
    version: 1,
    ruleset: "hard-sf",
    seed: g.seed,
    commands: g.commands,
    snapshot: { turn: g.turn, year: g.year, rng: g.rng },
  });
}
export function decode(raw: string) {
  if (raw.length > 512000) throw Error("ファイルの上限は 512 KB です");
  const v = JSON.parse(raw);
  if (v.version === 0 && Array.isArray(v.log)) {
    v.commands = v.log;
    v.version = 1;
    v.ruleset = "hard-sf";
  }
  if (
    v.version !== 1 ||
    v.ruleset !== "hard-sf" ||
    !Number.isInteger(v.seed) ||
    v.seed < 0 ||
    v.seed > 0xffffffff ||
    !Array.isArray(v.commands) ||
    v.commands.length > 1400
  )
    throw Error("未対応または破損したセーブです");
  let g = newGame(v.seed);
  for (const c of v.commands) {
    if (
      !c ||
      !["end", "choice", "buy", "play", "command", "retire"].includes(c.kind) ||
      (c.kind === "buy" && !Object.hasOwn(catalog, c.key)) ||
      (["play", "command"].includes(c.kind) &&
        (!Number.isInteger(c.target) || !g.stars[c.target])) ||
      (["play", "retire"].includes(c.kind) && !Number.isInteger(c.id))
    )
      throw Error("無効な操作記録です");
    g = reduce(g, c as Cmd);
  }
  if (v.snapshot && ["turn", "year", "rng"].some((k) => v.snapshot[k] !== g[k as keyof State]))
    throw Error("保存内容が記録と一致しません");
  return g;
}
let db: Promise<IDBDatabase> | undefined;
function open() {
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
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function save(g: State, slot = "auto") {
  const d = await open();
  return new Promise<void>((res, rej) => {
    const tx = d.transaction("slots", "readwrite");
    tx.objectStore("slots").put(encode(g), slot);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
