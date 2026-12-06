/**
 * Headless strategy bots for balance simulation (DESIGN.md §11). Bots only issue public
 * commands and read the command post's knowledge, like a player would.
 */
import { catalog, type Key } from "../src/content/catalog.ts";
import { discoveryStories } from "../src/content/events.ts";
import {
  buyReason,
  distance,
  goals,
  independent,
  nextFloat,
  newGame,
  ownedCount,
  playReason,
  policyReason,
  reduce,
  seedRng,
  type Cmd,
  type GameState,
  type PolicyMode,
  type RngState,
  type Star,
} from "../src/domain/game.ts";

export type Strategy = "replication" | "industrial" | "scientific" | "frontier" | "random";
export const STRATEGIES: readonly Strategy[] = [
  "replication",
  "industrial",
  "scientific",
  "frontier",
  "random",
];

interface Plan {
  /** Purchase priority with the maximum number of owned instances. */
  readonly buys: readonly (readonly [Key, number])[];
  /** Policies for the command post once it can hold them. */
  readonly home: readonly PolicyMode[];
  /** Policies for settled civ-0 colonies that are not yet self-sustaining. */
  readonly colony: readonly PolicyMode[];
  /** Preferred discovery option index per reward kind. */
  readonly pick: (options: readonly string[]) => number;
}

const pickCard =
  (order: readonly string[]) =>
  (options: readonly string[]): number => {
    for (const want of order) {
      const i = options.indexOf(want);
      if (i >= 0) return i;
    }
    return 0;
  };

const PLANS: Record<Exclude<Strategy, "random">, Plan> = {
  replication: {
    buys: [
      ["fusion", 1],
      ["factory", 1],
      ["yard", 1],
      ["scope", 1],
      ["probe", 2],
      ["industry3", 1],
      ["directive", 1],
      ["charter", 2],
      ["probe", 3],
      ["laser", 1],
      ["antimatter", 1],
      ["industry3", 2],
      ["probe", 4],
      ["factory", 2],
      ["archive", 1],
    ],
    home: ["expand", "build"],
    colony: ["archive", "habitat"],
    pick: pickCard(["industry3", "scout", "science2", "resource"]),
  },
  industrial: {
    buys: [
      ["mine", 1],
      ["factory", 1],
      ["fusion", 1],
      ["industry3", 2],
      ["yard", 1],
      ["scope", 1],
      ["probe", 2],
      ["charter", 2],
      ["swarm", 1],
      ["directive", 1],
      ["factory", 2],
      ["mine", 2],
      ["probe", 4],
      ["moon", 2],
    ],
    home: ["expand", "build"],
    colony: ["archive", "habitat"],
    pick: pickCard(["industry3", "resource", "scout", "science2"]),
  },
  scientific: {
    buys: [
      ["fusion", 1],
      ["lab", 1],
      ["science2", 2],
      ["laser", 1],
      ["factory", 1],
      ["laser_sail", 1],
      ["scout", 2],
      ["antimatter", 1],
      ["yard", 1],
      ["probe", 1],
      ["charter", 2],
      ["archive", 2],
      ["scope", 1],
    ],
    home: ["research"],
    colony: ["archive"],
    pick: pickCard(["science2", "resource", "archive", "scout"]),
  },
  frontier: {
    buys: [
      ["fusion", 1],
      ["factory", 1],
      ["scout", 2],
      ["colony", 2],
      ["yard", 1],
      ["probe", 2],
      ["habitat", 2],
      ["charter", 2],
      ["laser_sail", 1],
      ["moon", 2],
      ["archive", 2],
      ["directive", 1],
      ["antimatter", 1],
      ["probe", 3],
    ],
    home: ["expand", "archive"],
    colony: ["archive", "habitat"],
    pick: pickCard(["scout", "industry3", "resource", "archive"]),
  },
};

function botRng(seed: number, strategy: Strategy): { next: () => number } {
  let s: RngState = seedRng((seed * 31 + strategy.length * 7919 + strategy.charCodeAt(0)) >>> 0);
  return {
    next: () => {
      const r = nextFloat(s);
      s = r.next;
      return r.value;
    },
  };
}

export interface SimResult {
  readonly g: GameState;
  readonly firstMission: number;
  readonly firstSettlement: number;
  readonly firstIndependent: number;
}

export function simulate(seed: number, strategy: Strategy = "replication"): SimResult {
  let g = newGame(seed);
  const rng = botRng(seed, strategy);
  let firstMission = 0;
  let firstSettlement = 0;
  let firstIndependent = 0;
  const send = (cmd: Cmd): boolean => {
    try {
      g = reduce(g, cmd);
      return true;
    } catch {
      return false;
    }
  };
  const plan = strategy === "random" ? null : PLANS[strategy];
  const byHome = (): Star[] => {
    const home = g.stars[g.command]!;
    return g.stars.slice().sort((a, b) => distance(home, a) - distance(home, b) || a.id - b.id);
  };

  while (!g.done) {
    // 1. Discovery reports.
    while (g.choices.length) {
      const story = discoveryStories[g.stars[g.choices[0]!]!.signal]!;
      const tags = story.options.map((o) =>
        o.reward.kind === "card"
          ? o.reward.key
          : o.reward.kind === "resource"
            ? "resource"
            : "other",
      );
      const n = plan ? plan.pick(tags) : Math.floor(rng.next() * 3);
      if (!send({ kind: "choice", n })) break;
    }

    // 2. Policies.
    if (plan) setPolicies(plan);
    else if (rng.next() < 0.15) {
      const settled = g.stars.filter((s) => s.known.hab && s.known.civ === 0);
      const t = settled[Math.floor(rng.next() * settled.length)];
      const modes: PolicyMode[] = ["expand", "research", "habitat", "build", "archive"];
      const m = modes[Math.floor(rng.next() * modes.length)]!;
      if (t && !policyReason(g, t.id, [m])) send({ kind: "policy", target: t.id, policies: [m] });
    }

    // 3. Play the hand (resources and research first so later cards can use them).
    const order = (k: Key) => {
      const kind = catalog[k].kind;
      return kind === "resource" ? 0 : kind === "research" ? 1 : 2;
    };
    for (const c of g.hand.slice().sort((a, b) => order(a.key) - order(b.key))) {
      if (!plan) {
        if (rng.next() < 0.2) continue;
        const valid = g.stars.filter((s) => !playReason(g, c, s.id));
        const t = valid[Math.floor(rng.next() * valid.length)];
        if (t && send({ kind: "play", id: c.id, target: t.id }) && t.id !== g.command) {
          if (!firstMission && catalog[c.key].kind === "ship") firstMission = g.turn;
        }
        continue;
      }
      const t = chooseTarget(c.key);
      if (t !== undefined && send({ kind: "play", id: c.id, target: t })) {
        if (!firstMission && catalog[c.key].kind === "ship" && t !== g.command)
          firstMission = g.turn;
      }
    }

    // 4. Purchases.
    for (let i = 0; i < 2; i++) {
      let k: Key | undefined;
      if (!plan) {
        const options = [
          ...new Set([...g.market.filter((x): x is Key => !!x), "industry", "science"] as Key[]),
        ].filter((x) => !buyReason(g, x));
        k = options[Math.floor(rng.next() * options.length)];
        if (rng.next() < 0.25) k = undefined;
      } else {
        k = plan.buys.find(
          ([key, max]) => ownedCount(g, key) < max && !buyReason(g, key) && worthBuying(key),
        )?.[0];
      }
      if (!k || !send({ kind: "buy", key: k })) break;
    }

    // Random bot occasionally retires a card from hand (technology renewal).
    if (!plan && g.hand.length && rng.next() < 0.1)
      send({ kind: "retire", id: g.hand[Math.floor(rng.next() * g.hand.length)]!.id });

    if (!firstSettlement && g.stars.some((s) => s.id !== 0 && s.site.hab)) firstSettlement = g.turn;
    if (!firstIndependent && goals(g)[0]! > 0) firstIndependent = g.turn;
    send({ kind: "end" });
  }
  return { g, firstMission, firstSettlement, firstIndependent };

  /** Intentional bots only buy charters once a self-sustaining civ-0 base exists to branch. */
  function worthBuying(key: Key): boolean {
    if (key !== "charter") return true;
    return g.stars.some((s) => s.id !== 0 && s.known.civ === 0 && independent(s.known));
  }

  function setPolicies(plan: Plan): void {
    const home = g.stars[g.command]!;
    const wantHome = plan.home.slice(0, home.known.policyCapacity);
    // The command post adopts its expansion policy once a shipyard exists.
    if (home.known.yard || plan.home[0] !== "expand") {
      if (!same(home.known.policies, wantHome) && !policyReason(g, home.id, wantHome))
        send({ kind: "policy", target: home.id, policies: wantHome });
    }
    for (const s of g.stars) {
      if (s.id === home.id || !s.known.hab || s.known.civ !== 0 || s.known.rep) continue;
      const want = plan.colony.slice(0, s.known.policyCapacity);
      const pending = g.queue.some((e) => e.kind === "policy" && e.to === s.id);
      if (!pending && !same(s.known.policies, want) && !policyReason(g, s.id, want))
        send({ kind: "policy", target: s.id, policies: want });
    }
  }

  function chooseTarget(key: Key): number | undefined {
    const home = g.stars[g.command]!;
    const ok = (s: Star) => !playReason(g, { key }, s.id);
    const near = byHome();
    const kind = catalog[key].kind;
    if (kind === "resource" || kind === "research") return ok(home) ? home.id : undefined;
    switch (key) {
      case "probe": {
        // Replicators need local materials: prefer systems known to be rich.
        const richness = (s: Star) => (s.known.observed || s.known.survey ? s.rich : 1.5);
        const c = near.filter((s) => s.id !== home.id && ok(s));
        c.sort((a, b) => distance(home, a) / richness(a) - distance(home, b) / richness(b));
        return c[0]?.id;
      }
      case "shuttle":
      case "scout":
      case "colony":
      case "habitat":
        return near.find((s) => s.id !== home.id && ok(s))?.id ?? (ok(home) ? home.id : undefined);
      case "charter": {
        // Keep the strongest civ-0 replicator plant in the home lineage and branch the
        // runner-up, so that three expanding lineages coexist.
        const base = g.stars.filter((s) => s.id !== 0 && s.known.civ === 0 && independent(s.known));
        if (base.length < 2) return undefined;
        const strength = (s: Star) => Number(s.known.rep) * 10 + s.rich;
        const c = near.filter((s) => ok(s)).sort((a, b) => strength(b) - strength(a));
        const best = base.slice().sort((a, b) => strength(b) - strength(a))[0]!;
        return (c.find((s) => s.id !== best.id) ?? c[0])?.id;
      }
      case "scope":
        return ok(home) ? home.id : undefined;
      case "archive":
        return near.find((s) => s.id !== 0 && ok(s))?.id ?? (ok(home) ? home.id : undefined);
      case "factory":
      case "moon": {
        const needy = near.find(
          (s) => s.id !== home.id && s.known.hab && s.known.industry < 1 && ok(s),
        );
        return needy?.id ?? (ok(home) ? home.id : near.find(ok)?.id);
      }
      case "directive":
        return ok(home) ? home.id : near.find(ok)?.id;
      default:
        return ok(home) ? home.id : near.find(ok)?.id;
    }
  }
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Compact metrics for the balance report. */
export function summarize(r: SimResult) {
  const { g } = r;
  return {
    goals: goals(g),
    independent: g.stars.filter((s) => s.id !== 0 && independent(s.site)).length,
    settled: g.stars.filter((s) => s.id !== 0 && s.site.hab).length,
    actions: g.commands.length,
    purchases: g.commands.filter((c) => c.kind === "buy").length,
    policies: g.commands.filter((c) => c.kind === "policy").length,
    overtakes: g.overtakes,
  };
}
