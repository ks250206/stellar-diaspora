import { useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { archetypeLabels, catalog, tagLabels } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import {
  MIN_DECK_FLOOR,
  resolveOutcomeReason,
  type EvolvedGift,
  type GameState,
  type PendingOutcome,
} from "../../domain/game.ts";

const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function OutcomeView({
  g,
  outcome,
  onResolve,
}: {
  g: GameState;
  outcome: PendingOutcome;
  onResolve: (rewardIndex: number, plantCardId?: number) => void;
}) {
  const [rewardIdx, setRewardIdx] = useState(0);
  const [plantId, setPlantId] = useState<number | undefined>(undefined);

  useEffect(() => {
    setRewardIdx(0);
    setPlantId(undefined);
  }, [outcome.id]);

  const star = g.stars[outcome.starId]!;
  const deckTotal = g.hand.length + g.deck.length + g.discard.length + g.transit.length;
  const atDeckFloor = deckTotal - 1 < MIN_DECK_FLOOR;
  const err = resolveOutcomeReason(g, outcome.id, rewardIdx, plantId);

  return (
    <div className="outcome-modal">
      <div className="outcome-meta">
        <em>{star.name} · 探査報告</em>
        <span className={"badge " + (outcome.outcome === "success" ? "ok" : "warn")}>
          {outcome.outcome === "success" ? ja.builder.success : ja.builder.partial}
        </span>
        {outcome.overtook && <span className="badge ok">後発先着</span>}
      </div>
      <h3>{outcome.storyTitle}</h3>
      <p>{outcome.storyBody}</p>
      <p className="outcome-summary">{outcome.summary}</p>

      <h4>{ja.builder.reward}（1 枚を選択）</h4>
      <div className="reward-list" role="radiogroup" aria-label={ja.builder.reward}>
        {outcome.rewardOptions.map((key, idx) => {
          const def = catalog[key];
          return (
            <button
              type="button"
              role="radio"
              aria-checked={rewardIdx === idx}
              key={`${key}-${idx}`}
              className={"choice" + (rewardIdx === idx ? " selected" : "")}
              onClick={() => setRewardIdx(idx)}
            >
              <span className="choice-copy">
                <strong>
                  {def.name} · I{def.stats.industry} S{def.stats.science} H{def.stats.habitat}
                  {def.flex > 0 ? ` 任+${def.flex}` : ""}
                  {def.speedBonus > 0 ? ` +${def.speedBonus}c` : ""}
                </strong>
                <small>
                  {def.text}
                  {def.tags.length > 0 ? ` [${def.tags.map((t) => tagLabels[t]).join("・")}]` : ""}
                </small>
              </span>
            </button>
          );
        })}
      </div>

      {outcome.canPlant && outcome.plantableCards.length > 0 && (
        <div className="plant-section">
          <h4>{ja.builder.plant}（任意）</h4>
          <p className="policy-help">
            {atDeckFloor
              ? ja.errors.deckFloor
              : star.archetype
                ? `既存の${archetypeLabels[star.archetype].name}へ技術タグを追加します（この1枚はデッキを永久に離れます）。`
                : `${ja.builder.plantHint} 数世紀後、独自の進化技術が地球へ届きます。`}
          </p>
          <div className="plant-list" role="radiogroup" aria-label={ja.builder.plant}>
            <button
              type="button"
              role="radio"
              aria-checked={plantId === undefined}
              className={"chip" + (plantId === undefined ? " active" : "")}
              onClick={() => setPlantId(undefined)}
            >
              {ja.builder.keep}
            </button>
            {outcome.plantableCards.map((c) => {
              const def = catalog[c.key];
              const destLabel = star.archetype
                ? `${archetypeLabels[star.archetype].name}へ追加`
                : `${archetypeLabels[def.seedTrait].name}を設立`;
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={plantId === c.id}
                  key={c.id}
                  disabled={atDeckFloor}
                  className={"chip" + (plantId === c.id ? " active" : "")}
                  onClick={() => setPlantId(c.id)}
                >
                  {def.name} → {destLabel}
                  {def.tags.length > 0 ? ` (${def.tags.map((t) => tagLabels[t]).join("・")})` : ""}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        className="primary full-confirm"
        disabled={!!err}
        onClick={() => onResolve(rewardIdx, plantId)}
      >
        {ja.actions.resolveOutcome}
        <ArrowRight size={15} />
      </button>
    </div>
  );
}

export function GiftView({
  g,
  gift,
  onAck,
}: {
  g: GameState;
  gift: EvolvedGift;
  onAck: (accept: boolean) => void;
}) {
  const star = g.stars[gift.fromStar]!;
  const def = catalog[gift.cardKey];
  return (
    <div className="outcome-modal">
      <div className="outcome-meta">
        <em>
          {star.name} · {archetypeLabels[gift.archetype].name}
        </em>
        <span className="badge ok">
          送信 {formatYear(gift.sentYear)} CE → 受信 {formatYear(gift.receivedYear)} CE
        </span>
      </div>
      <h3>{gift.title}</h3>
      <p>{gift.body}</p>
      <div className="policy-box">
        <strong>
          <Sparkles size={13} /> 進化技術: {def.name} ({def.en})
        </strong>
        <p>
          工業 {def.stats.industry} · 科学 {def.stats.science} · 居住 {def.stats.habitat}
          {def.flex > 0 ? ` · 任意 +${def.flex}` : ""}
          {def.speedBonus > 0 ? ` · +${def.speedBonus} c` : ""}
          {def.hazardShield > 0 ? ` · 防護 ${def.hazardShield}` : ""} · 質量 {def.mass}
        </p>
        <p>{def.text}</p>
        {def.tags.length > 0 && (
          <p className="codex-tags">タグ: {def.tags.map((t) => tagLabels[t]).join("・")}</p>
        )}
      </div>
      <div className="gift-actions">
        <button type="button" className="primary" onClick={() => onAck(true)}>
          {ja.actions.acceptGift}
          <ArrowRight size={15} />
        </button>
        <button type="button" onClick={() => onAck(false)}>
          {ja.actions.declineGift}
        </button>
      </div>
    </div>
  );
}
