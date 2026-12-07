import { victoryRouteLabels } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import type { Chronicle, Summary } from "../../application/selectors.ts";

const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function ChronicleView({ chronicle, summary }: { chronicle: Chronicle; summary: Summary }) {
  const routeInfo = chronicle.victoryRoute ? victoryRouteLabels[chronicle.victoryRoute] : null;
  return (
    <>
      {chronicle.done && (
        <div className="victory-banner">
          <h3>
            {chronicle.won && routeInfo
              ? `勝利 · ${routeInfo.name} — 「${routeInfo.title}」`
              : "期限到達 · 地球依存を脱却できませんでした"}
          </h3>
          <p>
            到達年 {formatYear(summary.year)} CE ／ 判断回数 {summary.cycle} 回 ／ 自立星系{" "}
            {summary.selfSustaining} ／ 独立文明 {summary.civilizationsCount} ／ 進化受信{" "}
            {summary.evolvedReceived}
          </p>
        </div>
      )}
      <h3>独立文明の系統樹</h3>
      <p>太陽系文明 · 2050 CE（出発点）</p>
      {chronicle.civilizations.length ? (
        chronicle.civilizations.map((c) => (
          <p key={c.id}>
            └ {c.archetypeName} · {c.homeName}（{formatYear(c.foundedYear)} CE · 種:{" "}
            {c.seedCardName}
            {c.evolved ? " · 進化済" : ""}
            {c.systems.length > 1 ? ` · 拡大 ${c.systems.length} 星系` : ""}）
          </p>
        ))
      ) : (
        <p>地球外の独立文明はまだ生まれていません。</p>
      )}
      <p>
        最遠到達 {chronicle.farthestLy.toFixed(2)} ly · K{" "}
        {summary.kardashev === null ? ja.status.undefinedValue : summary.kardashev.toFixed(2)}
        {chronicle.overtakes > 0 && ` · 後発先着 ${chronicle.overtakes} 回`}
      </p>
      <h3>自立拠点の推移</h3>
      <div className="growth">
        {chronicle.growth.map((pt, i) => (
          <i
            key={i}
            title={`${formatYear(pt.year)} CE: ${pt.count} 星系`}
            style={{ height: 8 + Math.log2(Math.max(1, pt.count)) * 12 }}
          />
        ))}
      </div>
      <h3>進行中の遠征・通信</h3>
      {chronicle.activeExpeditions.map((e) => (
        <p key={e.id}>
          {e.starName} ({e.beta.toFixed(2)} c) · 到着 {formatYear(e.arrival)} CE ／ 報告{" "}
          {formatYear(e.report)} CE {e.risky ? "· 強行" : ""}
        </p>
      ))}
      {chronicle.incoming.map((inc, i) => (
        <p key={`${inc.kind}-${inc.at}-${i}`}>
          {formatYear(inc.at)} CE · {inc.starName} からの
          {inc.kind === "evolution" ? "進化通信" : "探査報告"}
        </p>
      ))}
      {!chronicle.activeExpeditions.length && !chronicle.incoming.length && (
        <p>進行中の遠征・通信はありません。</p>
      )}
      <h3>航海記録</h3>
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
