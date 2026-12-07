import type { ReactNode } from "react";
import { ChevronRight, Target } from "lucide-react";
import { ja } from "../../content/ja.ts";
import type { StarView } from "../../application/selectors.ts";
import { PanelTitle, StarPlate } from "../shared/Chrome.tsx";

const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");
const formatRange = (min: number, max: number) => (min === max ? String(min) : `${min}–${max}`);

export function SystemInspector({
  view,
  open,
  onOpenDetail,
}: {
  view: StarView;
  open: boolean;
  onOpenDetail: () => void;
}) {
  return (
    <aside className={"rightcol panel " + (open ? "mobile-open" : "")}>
      <PanelTitle icon={<Target size={15} />} code="INSPECTOR">
        {ja.status.inspectorTitle}
      </PanelTitle>
      <div className="inspect">
        <div className="syscode">
          <span>SYS / {String(view.id).padStart(3, "0")}</span>
          <span className="badge">{view.isSol ? ja.status.commandPost : view.statusLabel}</span>
        </div>
        <h2>{view.name}</h2>
        <em>{view.en.toUpperCase()} SYSTEM</em>
        <StarPlate home={view.isSol} type={view.type} />
        <div className="stat">
          <span>{ja.status.distanceFromCommand}</span>
          <b>{view.distance.toFixed(2)} ly</b>
        </div>
        <div className="stat">
          <span>最終受信</span>
          <b>{formatYear(view.lastReceived)} CE</b>
        </div>
        {!view.isSol && (
          <>
            <div className="stat">
              <span>観測精度</span>
              <b>
                Lv {view.scanLevel} / 2 (
                {view.reqConfirmed ? ja.builder.confirmed : ja.builder.estimated})
              </b>
            </div>
            <div className="stat">
              <span>{ja.builder.required}</span>
              <b>
                {view.reqRange
                  ? `工${formatRange(view.reqRange.min.industry, view.reqRange.max.industry)} 科${formatRange(view.reqRange.min.science, view.reqRange.max.science)} 居${formatRange(view.reqRange.min.habitat, view.reqRange.max.habitat)}`
                  : `工${view.estimatedReq.industry} 科${view.estimatedReq.science} 居${view.estimatedReq.habitat}`}
              </b>
            </div>
            {view.autoSeeded && (
              <div className="stat">
                <span>開拓由来</span>
                <b>自己複製網による自律開拓</b>
              </div>
            )}
            <div className="hyp-list">
              {view.hypotheses.map((h) => (
                <div className="hyp-row" key={h.phenomenon}>
                  <span>{h.label}</span>
                  <b>{h.probability}%</b>
                  <div className="track">
                    <i style={{ width: `${h.probability}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        {view.tags.length > 0 && (
          <div className="card-tags">
            {view.tags.map((t) => (
              <span key={t.tag}>{t.label}</span>
            ))}
          </div>
        )}
        <button className="full-button" onClick={onOpenDetail}>
          {ja.status.detailsButton} <ChevronRight size={14} />
        </button>
      </div>
    </aside>
  );
}

export function SystemDetailView({ view, picker }: { view: StarView; picker: ReactNode }) {
  return (
    <>
      {picker}
      <h3>
        {view.name} · {view.statusLabel}
      </h3>
      <p>
        スペクトル {view.type} 型 ／ 距離 {view.distance.toFixed(2)} ly ／ 片道通信{" "}
        {view.commDelay.toFixed(2)} 年 ／ 基礎航行 {view.baseTravelYears.toFixed(1)} 年
      </p>
      {!view.isSol && (
        <>
          <p>
            観測精度 Lv {view.scanLevel} / 2 ／ {ja.builder.required}（
            {view.reqConfirmed ? ja.builder.confirmed : ja.builder.estimated}）: 工業{" "}
            {view.estimatedReq.industry} · 科学 {view.estimatedReq.science} · 居住{" "}
            {view.estimatedReq.habitat}
          </p>
          <p>
            危険度:{" "}
            {view.hazard
              ? `${view.hazard.label} (Lv ${view.hazard.level}) — ${view.hazard.desc}`
              : view.estimatedHazardLevel > 0
                ? `推定危険度 Lv ${view.estimatedHazardLevel}（追加観測で特定可能）`
                : "特段の危険兆候なし"}
          </p>
          <div className="policy-box">
            <strong>{ja.builder.hypotheses}</strong>
            {view.hypotheses.map((h) => (
              <div className="hyp-row" key={h.phenomenon}>
                <span>{h.label}</span>
                <b>{h.probability}%</b>
                <div className="track">
                  <i style={{ width: `${h.probability}%` }} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {view.civilization && (
        <div className="policy-box">
          <strong>
            独立文明: {view.civilization.archetypeName}（{formatYear(view.civilization.foundedYear)}{" "}
            CE 設立）
          </strong>
          <p>{view.civilization.archetypeDesc}</p>
          <p>
            種カード: {view.civilization.seedCardName} ／ 進化送信 {view.civilization.evolvedSent}{" "}
            回 ／ 自律拡大 {view.civilization.autonomyCount} 星系
          </p>
        </div>
      )}
      <p>
        現地に永久配置された装備:{" "}
        {view.plantedCards.length ? view.plantedCards.map((c) => c.name).join("・") : "なし"}
      </p>
      <p>蓄積タグ: {view.tags.length ? view.tags.map((t) => t.label).join("・") : "なし"}</p>
      {view.megastructures.length > 0 && (
        <p>
          巨大構造物:{" "}
          {view.megastructures
            .map((m) => `${m.name} (${Math.round(m.progress * 100)}%)`)
            .join("・")}
        </p>
      )}
      {view.expeditions.length > 0 && (
        <div className="policy-box">
          <strong>進行中の遠征</strong>
          {view.expeditions.map((e) => (
            <p key={e.id}>
              {e.cards.map((c) => c.name).join("＋")} · {e.beta.toFixed(2)} c · 到着{" "}
              {formatYear(e.arrival)} CE ／ 報告 {formatYear(e.report)} CE
            </p>
          ))}
        </div>
      )}
      <p>巡航計算は加減速・重力・燃料質量を省略。通信は光速以下で伝播します。</p>
    </>
  );
}
