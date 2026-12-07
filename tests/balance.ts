/**
 * Balance simulation (DESIGN.md §11): `pnpm simulate [seeds...]` plays every strategy bot on
 * each seed and prints one JSON line per run plus win rates, route counts and the opening
 * tradeoff (first launch/report years, partial-outcome rate, plantings, first evolution).
 * `pnpm simulate --sweep N` adds N extra consecutive seeds after the defaults.
 */
import { INTENDED, simulate, STRATEGIES, summarize, type Strategy } from "./bot.ts";

const args = process.argv.slice(2);
const sweepAt = args.indexOf("--sweep");
const sweep = sweepAt >= 0 ? Number(args[sweepAt + 1] ?? 0) : 0;
const quiet = args.includes("--quiet");
const explicit = args
  .filter((a, i) => i !== sweepAt + 1 || sweepAt < 0)
  .map(Number)
  .filter(Number.isInteger);
const seeds = explicit.length ? explicit : [2050, 42, 17];
for (let i = 0; i < sweep; i++) seeds.push(1000 + i);

interface Tally {
  runs: number;
  wins: number;
  intended: number;
  routes: Record<string, number>;
  years: number[];
  cycles: number[];
  firstLaunch: number[];
  firstReport: number[];
  firstEvolved: number[];
  reports: number;
  partials: number;
  plants: number[];
  openingObservations: number[];
}
const tally = new Map<Strategy, Tally>();
for (const s of STRATEGIES)
  tally.set(s, {
    runs: 0,
    wins: 0,
    intended: 0,
    routes: {},
    years: [],
    cycles: [],
    firstLaunch: [],
    firstReport: [],
    firstEvolved: [],
    reports: 0,
    partials: 0,
    plants: [],
    openingObservations: [],
  });

for (const seed of seeds)
  for (const strategy of STRATEGIES) {
    const r = simulate(seed, strategy);
    const sum = summarize(r);
    const t = tally.get(strategy)!;
    t.runs++;
    if (sum.won) {
      t.wins++;
      t.routes[sum.route!] = (t.routes[sum.route!] ?? 0) + 1;
      t.years.push(sum.year);
      t.cycles.push(sum.cycles);
      if (strategy in INTENDED && sum.route === INTENDED[strategy as keyof typeof INTENDED])
        t.intended++;
    }
    if (r.firstLaunch !== null) t.firstLaunch.push(r.firstLaunch);
    if (r.firstReport !== null) t.firstReport.push(r.firstReport);
    if (r.firstEvolved !== null) t.firstEvolved.push(r.firstEvolved);
    t.reports += r.successes + r.partials;
    t.partials += r.partials;
    t.plants.push(r.plants);
    t.openingObservations.push(r.openingObservations);
    if (!quiet)
      console.log(
        JSON.stringify({
          seed,
          strategy,
          firstLaunch: r.firstLaunch,
          firstReport: r.firstReport,
          firstPlant: r.firstPlant,
          firstEvolved: r.firstEvolved,
          ...sum,
        }),
      );
  }

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};
console.log(
  JSON.stringify(
    {
      seeds: seeds.length,
      results: Object.fromEntries(
        [...tally].map(([k, t]) => [
          k,
          {
            winRate: t.wins + "/" + t.runs,
            intendedRoute: k in INTENDED ? t.intended + "/" + t.runs : undefined,
            routes: t.routes,
            medianWinYear: median(t.years),
            winYearRange: t.years.length ? [Math.min(...t.years), Math.max(...t.years)] : null,
            medianCycles: median(t.cycles),
            cycleRange: t.cycles.length ? [Math.min(...t.cycles), Math.max(...t.cycles)] : null,
            medianFirstLaunch: median(t.firstLaunch),
            medianFirstReport: median(t.firstReport),
            medianFirstEvolved: median(t.firstEvolved),
            partialRate: t.reports ? Math.round((t.partials / t.reports) * 100) / 100 : null,
            medianPlants: median(t.plants),
            medianOpeningObservations: median(t.openingObservations),
          },
        ]),
      ),
    },
    null,
    1,
  ),
);
