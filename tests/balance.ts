import { simulate, type Strategy } from "./bot.ts";
import { goals, win } from "../src/domain/game.ts";
for (const seed of [2050, 42, 17])
  for (const strategy of [
    "replication",
    "industrial",
    "scientific",
    "frontier",
    "random",
  ] as Strategy[]) {
    const { g, firstMission, firstSettlement } = simulate(seed, strategy);
    console.log(
      JSON.stringify({
        seed,
        strategy,
        firstMission,
        firstSettlement,
        goals: goals(g),
        actions: g.commands.length,
        purchases: g.commands.filter((c) => c.kind === "buy").length,
        won: win(g),
        growth: g.growth,
      }),
    );
  }
