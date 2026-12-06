import type { Megastructure } from "../../application/selectors.ts";
import type { GameState } from "../../domain/game.ts";
import { DysonSwarmPlate, OneillPlate } from "../../rendering/MegastructureArt.tsx";

const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function MegastructuresView({
  g,
  items,
  onSelectStar,
}: {
  g: GameState;
  items: readonly Megastructure[];
  onSelectStar: (id: number) => void;
}) {
  if (!items.length) {
    return (
      <div className="mega-empty">
        <p>稼働中または着工済みの巨大構造物はまだありません。</p>
        <p>
          <strong>オニールシリンダー</strong>は不毛星系でも居住基盤を築けます。
          <strong>ダイソンスウォーム計画</strong>は自動造船所から多段階（1% → 10% → 50% →
          100%）で恒星光を捕集し、工業力とカルダシェフ指数を大きく引き上げます。
        </p>
      </div>
    );
  }
  return (
    <div className="mega-list">
      {items.map((m) => {
        const star = g.stars[m.id]!;
        const pct = Math.round(m.progress * 100);
        return (
          <article className="mega-card" key={`${m.kind}-${m.id}`}>
            {m.kind === "swarm" ? (
              <DysonSwarmPlate capture={m.progress} starType={star.type} />
            ) : (
              <OneillPlate stagnant={!m.active} />
            )}
            <div className="mega-meta">
              <div className="mega-head">
                <strong>
                  {m.name} · {m.kind === "swarm" ? "ダイソンスウォーム" : "オニールシリンダー"}
                </strong>
                <button type="button" onClick={() => onSelectStar(m.id)}>
                  星系を表示
                </button>
              </div>
              <p>
                {m.kind === "swarm"
                  ? `段階 ${m.stage} / ${m.stages} · 捕集率 ${pct}% · ${m.active ? "建設進行中" : pct >= 100 ? "目標達成" : "待機中"}`
                  : m.active
                    ? "回転居住区 稼働中"
                    : "維持費不足により停滞中"}
                {" ／ "}最終確認 {formatYear(m.received)} CE
              </p>
              <div className="track">
                <i style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
