import {
  ArrowRight,
  Atom,
  Database,
  Factory,
  Globe2,
  Layers,
  Rocket,
  ShoppingBag,
  Zap,
} from "lucide-react";
import { catalog, kinds, type Card, type Key } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { buyReason, type CardInstance, type GameState } from "../../domain/game.ts";
import { Art } from "../../rendering/Art.tsx";

const two = (n: number) => String(n).padStart(2, "0");

const cardIcon = (c: Card) =>
  c.art === "industry"
    ? Factory
    : c.art === "science"
      ? Atom
      : c.art === "ship"
        ? Rocket
        : c.art === "drive"
          ? Zap
          : Globe2;

function actionLabel(k: Key, def: Card): string {
  const eff = def.effect;
  if (eff.kind === "gain") {
    const parts: string[] = [];
    if (eff.resource.industry) parts.push(`+${eff.resource.industry} I`);
    if (eff.resource.science) parts.push(`+${eff.resource.science} S`);
    return parts.join(" / ");
  }
  if (eff.kind === "launch") return ja.actions.chooseDestination;
  return `${catalog[k].kind === "research" ? "研究する" : ja.actions.useCard}`;
}

export function DeckPanel({
  g,
  tab,
  pending,
  onTab,
  onPlay,
  onBuy,
  onOpenRetire,
}: {
  g: GameState;
  tab: number;
  pending: CardInstance | null;
  onTab: (i: number) => void;
  onPlay: (c: CardInstance) => void;
  onBuy: (k: Key) => void;
  onOpenRetire: () => void;
}) {
  const p = g.stars[g.command]!.site;
  const entries = (zone: readonly CardInstance[]) =>
    zone.map((c) => catalog[c.key].name).join("、") || ja.zones.none;

  const cardTile = (k: Key, i: number, c?: CardInstance) => {
    const def = catalog[k];
    const Icon = cardIcon(def);
    const reason = c ? "" : buyReason(g, k);
    return (
      <button
        key={c?.id ?? `${k}-${i}`}
        className={"game-card " + def.art + (pending?.id === c?.id && c ? " active" : "")}
        disabled={g.done || !!reason}
        title={reason || def.text}
        onClick={() => (c ? onPlay(c) : onBuy(k))}
      >
        <div className="card-top">
          <span>
            <Icon size={12} />
            {kinds[def.kind]}
          </span>
          <small>
            {c
              ? "SD–" + String(Object.keys(catalog).indexOf(k) + 1).padStart(3, "0")
              : `${def.cost[0]} I / ${def.cost[1]} S`}
          </small>
        </div>
        <Art type={def.art} />
        <div className="card-copy">
          <h3>{def.name}</h3>
          <em>{def.en.toUpperCase()}</em>
          <p>{def.text}</p>
        </div>
        <div className="card-action">
          {c ? actionLabel(k, def) : reason || ja.actions.buy}
          <ArrowRight size={13} />
        </div>
      </button>
    );
  };

  return (
    <section className="panel deck-panel">
      <div className="deck-head">
        <div className="tabs">
          {ja.tabs.map((t, i) => {
            const I = [Layers, ShoppingBag, Database][i]!;
            return (
              <button className={tab === i ? "selected" : ""} key={t} onClick={() => onTab(i)}>
                <I size={15} />
                {t}
                {i === 0 && <b>{g.hand.length}</b>}
              </button>
            );
          })}
        </div>
        <span className="zone-totals">
          {ja.zones.deck} <b>{two(g.deck.length)}</b> <i /> {ja.zones.discard}{" "}
          <b>{two(g.discard.length)}</b>
        </span>
      </div>
      {tab === 0 ? (
        <>
          <div className="hand-meta">
            <span>
              <i />{" "}
              {g.turn === 1
                ? g.buys
                  ? "ターン終了で次の手札へ"
                  : p.i >= 2 && p.s >= 2
                    ? "市場で核融合推進を購入できます"
                    : "基礎工業・基礎科学を選んで資源を生産"
                : "手札を選択して使用"}
            </span>
            <small>HAND / {two(g.hand.length)}</small>
          </div>
          <div className="card-grid">
            {g.hand.map((c, i) => cardTile(c.key, i, c))}
            {!g.hand.length && (
              <p>手札を使い切りました。市場で購入するか、ターンを終了できます。</p>
            )}
          </div>
        </>
      ) : tab === 1 ? (
        <>
          <div className="hand-meta">
            <span>購入カードは捨て札へ（毎ターン先頭枠が循環）</span>
            <small>購入 {g.buys} / 2</small>
          </div>
          <div className="card-grid">
            {g.market.map((k, i) =>
              k ? (
                cardTile(k, i)
              ) : (
                <div className="empty-card" key={i}>
                  次ターン補充
                </div>
              ),
            )}
          </div>
          <div className="basics">
            常設市場{" "}
            {(["industry", "science"] as Key[]).map((k) => (
              <button key={k} disabled={!!buyReason(g, k)} onClick={() => onBuy(k)}>
                {catalog[k].name} · {k === "industry" ? "1 I" : "1 S"}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="zone-list">
          {(
            [
              [ja.zones.deck, g.deck],
              [ja.zones.discard, g.discard],
              [ja.zones.played, g.played],
              [ja.zones.permanent, g.permanent],
              [ja.zones.transit, g.transit],
              [ja.zones.retired, g.retired],
            ] as const
          ).map(([n, z]) => (
            <div key={n}>
              <b>
                {n} · {z.length}
              </b>
              <span>
                {n === ja.zones.deck
                  ? entries([...z].sort((a, b) => a.key.localeCompare(b.key)))
                  : entries(z)}
              </span>
            </div>
          ))}
          <button onClick={onOpenRetire}>{ja.actions.retireCard}</button>
        </div>
      )}
    </section>
  );
}
