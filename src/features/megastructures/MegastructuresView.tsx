import type { MegastructureView } from "../../application/selectors.ts";
import type { GameState } from "../../domain/game.ts";
import { MegastructurePlate } from "../../rendering/MegastructureArt.tsx";

export function MegastructuresView({
  g,
  items,
  onSelectStar,
}: {
  g: GameState;
  items: readonly MegastructureView[];
  onSelectStar: (id: number) => void;
}) {
  return (
    <div className="mega-list">
      <p className="mega-guide">
        探査成功時に星系へ永久配置した装備の<strong>タグ組み合わせ</strong>
        が揃うと、巨大構造物の建設が自動で開始されます。
      </p>
      {items.map((m) => {
        const activeRec = m.records[0];
        const progress = activeRec?.progress ?? 0;
        const star = activeRec
          ? g.stars[activeRec.starId]
          : m.focusStar
            ? g.stars[m.focusStar.id]
            : undefined;
        const pct = Math.round(progress * 100);
        return (
          <article className={"mega-card " + m.status} key={m.id}>
            <MegastructurePlate id={m.id} progress={progress} starType={star?.type ?? "G"} />
            <div className="mega-meta">
              <div className="mega-head">
                <strong>
                  {m.name}
                  <span className={"badge " + (m.status === "completed" ? "ok" : "")}>
                    {m.status === "completed"
                      ? "完成"
                      : m.status === "in-progress"
                        ? `建造中 ${pct}%`
                        : "未着工"}
                  </span>
                </strong>
                {star && (
                  <button type="button" onClick={() => onSelectStar(star.id)}>
                    {star.name} を表示
                  </button>
                )}
              </div>
              <p>{m.description}</p>
              <div className="mega-reqs">
                {m.requiresMegaName && (
                  <span className={"req-pill " + (m.requiresMegaMet ? "ok" : "")}>
                    前提: {m.requiresMegaName}
                  </span>
                )}
                {m.groups.map((grp, i) => (
                  <span className={"req-pill " + (grp.satisfied ? "ok" : "")} key={i}>
                    {grp.labels.join(" / ")}
                  </span>
                ))}
                {m.networkWide && (
                  <span className={"req-pill " + (m.qualifyingStars >= m.minStars ? "ok" : "")}>
                    星系網 {m.qualifyingStars}/{m.minStars}
                  </span>
                )}
              </div>
              {activeRec && (
                <div className="track">
                  <i style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
