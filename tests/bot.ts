import {
  newGame,
  reduce,
  playReason,
  buyReason,
  goals,
  distance,
  type Cmd,
} from "../src/domain/game.ts";
import { catalog, type Key } from "../src/content/catalog.ts";
export type Strategy = "replication" | "industrial" | "scientific" | "frontier" | "random";
export function simulate(seed: number, strategy: Strategy = "replication") {
  let g = newGame(seed);
  let firstMission = 0,
    firstSettlement = 0;
  const send = (cmd: Cmd) => {
    g = reduce(g, cmd);
  };
  const priority: Key[] = ["fusion", "factory", "lab", "yard", "probe", "charter"];
  if (strategy === "scientific") priority.unshift("lab", "science2");
  if (strategy === "industrial") priority.unshift("mine", "industry3");
  if (strategy === "frontier") priority.splice(2, 0, "scout", "colony");
  while (!g.done) {
    for (const c of g.hand.slice()) {
      const list = g.stars
        .slice()
        .sort((a, b) => distance(g.stars[0]!, a) - distance(g.stars[0]!, b));
      const t = list.find((b) => !playReason(g, c, b.id));
      if (t) {
        send({ kind: "play", id: c.id, target: t.id });
        if (!firstMission && catalog[c.key].kind === "ship" && t.id) firstMission = g.turn;
      }
    }
    for (let i = 0; i < 2; i++) {
      const owns = (k: Key) =>
        [...g.deck, ...g.hand, ...g.discard, ...g.permanent, ...g.transit, ...g.played].filter(
          (c) => c.key === k,
        ).length;
      const options =
        strategy === "random"
          ? g.market
              .filter((k): k is Key => k !== null)
              .sort((a, b) => ((a.charCodeAt(1) * g.rng) % 31) - ((b.charCodeAt(1) * g.rng) % 31))
          : priority;
      const k = options.find(
        (k) => owns(k) < (k === "charter" ? 2 : k === "probe" ? 2 : 1) && !buyReason(g, k),
      );
      if (k) send({ kind: "buy", key: k });
    }
    if (!firstSettlement && goals(g)[0]) firstSettlement = g.turn;
    send({ kind: "end" });
  }
  return { g, firstMission, firstSettlement };
}
