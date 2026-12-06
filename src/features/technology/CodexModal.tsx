import { catalog, kinds, policyLabels } from "../../content/catalog.ts";
import { HULLS, PROPULSIONS } from "../../domain/physics/physics.ts";

export function CodexView() {
  return (
    <div className="codex">
      <h3>カード図鑑（全 {Object.keys(catalog).length} 種）</h3>
      {Object.entries(catalog).map(([k, c]) => (
        <article key={k}>
          <strong>{c.name}</strong>
          <small>
            {kinds[c.kind]} · {c.cost[0]} I / {c.cost[1]} S
          </small>
          <p>{c.text}</p>
        </article>
      ))}
      <h3>推進方式 × 船体互換表</h3>
      {Object.values(PROPULSIONS).map((p) => (
        <article key={p.id}>
          <strong>{p.name}</strong>
          <small>{p.solarOnly ? "太陽系内" : `${p.beta} c`}</small>
          <p>対応船体: {p.compatibleHulls.map((h) => HULLS[h].name).join("・")}</p>
        </article>
      ))}
      <h3>拠点政策</h3>
      {Object.entries(policyLabels).map(([id, p]) => (
        <article key={id}>
          <strong>{p.name}</strong>
          <p>{p.desc}</p>
        </article>
      ))}
    </div>
  );
}
