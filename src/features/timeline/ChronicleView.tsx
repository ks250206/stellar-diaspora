import { catalog } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { goals, limits, win, type GameState } from "../../domain/game.ts";
import type { Chronicle, Summary } from "../../application/selectors.ts";

const two = (n: number) => String(n).padStart(2, "0");
const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function ChronicleView({
  g,
  chronicle,
  summary,
}: {
  g: GameState;
  chronicle: Chronicle;
  summary: Summary;
}) {
  return (
    <>
      {g.done && (
        <>
          <h3>{win(g) ? "勝利 · 文明は地球を越えて存続します" : "期限到達 · 文明の記録"}</h3>
          <p>{ja.goals.map((s, i) => `${s} ${goals(g)[i]}/${limits[i]}`).join(" ｜ ")}</p>
        </>
      )}
      <h3>文明系統樹</h3>
      {chronicle.lineages.map((l) => (
        <p key={l.id}>
          {l.id ? `└ 系統 ${two(l.id)} · ${g.stars[l.home]!.name}` : "太陽系文明"}
          {"　"}
          {formatYear(l.year)} CE
        </p>
      ))}
      <p>
        最遠到達 {chronicle.farthest.toFixed(2)} ly · K{" "}
        {summary.kardashev === null ? ja.status.undefinedValue : summary.kardashev.toFixed(2)}
        {chronicle.overtakes > 0 && ` · 後発先着 ${chronicle.overtakes} 回`}
        {chronicle.truth && " · 真値表示"}
      </p>
      <h3>自立拠点の推移（対数目盛）</h3>
      <div className="growth">
        {chronicle.growth.map((n, i) => (
          <i key={i} title={`${n} 星系`} style={{ height: 8 + Math.log2(Math.max(1, n)) * 9 }} />
        ))}
      </div>
      <h3>航行・通信予定</h3>
      {chronicle.flights.map((f) => (
        <p key={f.id}>
          {catalog[f.key].name} ({f.beta} c) → {g.stars[f.to]!.name} · 到着予定{" "}
          {formatYear(f.arrival)} CE ／ 報告予定 {formatYear(f.report)} CE
        </p>
      ))}
      {chronicle.queue
        .filter((e) => e.kind !== "arrival")
        .map((e, i) => (
          <p key={`${e.kind}-${e.at}-${i}`}>
            {formatYear(e.at)} CE · {e.name}
          </p>
        ))}
      {!chronicle.flights.length && !chronicle.queue.length && (
        <p>進行中の航行・通信はありません。</p>
      )}
      <h3>記録</h3>
      {chronicle.history.toReversed().map((l, i) => (
        <p key={i}>
          <time>{formatYear(l.year)} CE</time>
          {"　"}
          {l.text}
        </p>
      ))}
    </>
  );
}
