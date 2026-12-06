import { simulate, summarize, STRATEGIES } from "./bot.ts";
import { win } from "../src/domain/game.ts";

const seeds = process.argv.slice(2).map(Number).filter(Number.isInteger);
const wins: Record<string, number> = {};
const runs = seeds.length ? seeds : [2050, 42, 17];
for (const seed of runs)
  for (const strategy of STRATEGIES) {
    const r = simulate(seed, strategy);
    const won = win(r.g);
    wins[strategy] = (wins[strategy] ?? 0) + Number(won);
    console.log(
      JSON.stringify({
        seed,
        strategy,
        firstMission: r.firstMission,
        firstSettlement: r.firstSettlement,
        firstIndependent: r.firstIndependent,
        ...summarize(r),
        won,
        growth: r.g.growth,
      }),
    );
  }
console.log(
  JSON.stringify({
    winRate: Object.fromEntries(Object.entries(wins).map(([k, v]) => [k, v + "/" + runs.length])),
  }),
);
