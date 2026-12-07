import {
  archetypeLabels,
  catalog,
  MEGASTRUCTURE_RECIPES,
  originLabels,
  researchTrackLabels,
  tagLabels,
  victoryRouteLabels,
} from "../../content/catalog.ts";

export function CodexView() {
  return (
    <div className="codex">
      <h3>巨大構造物コンボ（タグ条件）</h3>
      {MEGASTRUCTURE_RECIPES.map((r) => (
        <article key={r.id}>
          <strong>{r.name}</strong>
          <small>{r.networkWide ? `複数星系 (${r.minStars ?? 2}+)` : "単一星系"}</small>
          <p>{r.description}</p>
          <p className="codex-tags">
            条件:{" "}
            {r.requiresMega
              ? `[前提: ${MEGASTRUCTURE_RECIPES.find((x) => x.id === r.requiresMega)?.name ?? r.requiresMega}] + `
              : ""}
            {r.requiredTagGroups
              .map((g) => g.map((t) => tagLabels[t]).join(" または "))
              .join(" ＋ ")}
          </p>
        </article>
      ))}

      <h3>勝利経路（いずれか 1 つを西暦 3250 年までに達成）</h3>
      {(
        [
          [
            "diaspora",
            "地球外の自立星系 4 以上 ＆ 独立文明 3 系統以上（異系統 2 種以上、または進化通信 1 件以上受信）",
          ],
          [
            "replicator",
            "自己複製網を完成 ＆ 自己複製による自律開拓 3 星系以上を含む地球外自立星系 6 以上",
          ],
          [
            "megastructure",
            "巨大構造物を 2 基以上完成（恒星規模構造物を含むか、完成 1 基＋ダイソンスウォーム 50% 以上）",
          ],
          [
            "transcendence",
            "星間干渉計 または マトリョーシカ・ブレインを完成 ＆ 進化技術 3 種以上受信",
          ],
        ] as const
      ).map(([id, rule]) => {
        const v = victoryRouteLabels[id];
        return (
          <article key={id}>
            <strong>{v.name}</strong>
            <small>{v.title}</small>
            <p>{v.goal}</p>
            <p className="codex-tags">達成条件: {rule}</p>
          </article>
        );
      })}

      <h3>研究トラック</h3>
      {Object.entries(researchTrackLabels).map(([id, t]) => (
        <article key={id}>
          <strong>{t.name}</strong>
          <p>{t.desc}</p>
        </article>
      ))}

      <h3>独立文明の系統</h3>
      {Object.entries(archetypeLabels).map(([id, a]) => (
        <article key={id}>
          <strong>{a.name}</strong>
          <p>{a.desc}</p>
        </article>
      ))}

      <h3>装備・技術カード図鑑（全 {Object.keys(catalog).length} 種）</h3>
      {Object.values(catalog).map((c) => (
        <article key={c.key}>
          <strong>{c.name}</strong>
          <small>
            {originLabels[c.origin]} · I{c.stats.industry} S{c.stats.science} H{c.stats.habitat}
            {c.flex > 0 ? ` +任意${c.flex}` : ""} · 質量{c.mass}
            {c.speedBonus > 0 ? ` · +${c.speedBonus}c` : ""}
          </small>
          <p>{c.text}</p>
          {c.tags.length > 0 && (
            <p className="codex-tags">タグ: {c.tags.map((t) => tagLabels[t]).join("・")}</p>
          )}
        </article>
      ))}
    </div>
  );
}
