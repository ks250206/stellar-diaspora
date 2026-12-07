import {
  Atom,
  Bookmark,
  Database,
  Eye,
  Factory,
  FlaskConical,
  Globe2,
  Layers,
  Rocket,
  Shield,
  Sparkles,
  Zap,
} from "lucide-react";
import { catalog, originLabels, researchTrackLabels, tagLabels } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import {
  holdReason,
  observeReason,
  PROPULSION_BETA,
  RESEARCH_MAX,
  RESEARCH_TRACKS,
  researchReason,
  researchThreshold,
  type CardDefinition,
  type GameState,
  type ResearchTrack,
} from "../../domain/game.ts";
import type { ExpeditionPreview, HandCardView } from "../../application/selectors.ts";
import { Art } from "../../rendering/Art.tsx";

const two = (n: number) => String(n).padStart(2, "0");
const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

const cardIcon = (c: CardDefinition) =>
  c.art === "industry"
    ? Factory
    : c.art === "science"
      ? Atom
      : c.art === "ship"
        ? Rocket
        : c.art === "drive"
          ? Zap
          : Globe2;

export function DeckPanel({
  g,
  tab,
  hand,
  selectedCardIds,
  targetId,
  targetName,
  preview,
  picker,
  onTab,
  onToggleCard,
  onClearSelection,
  onLaunch,
  onObserve,
  onResearch,
  onHold,
}: {
  g: GameState;
  tab: number;
  hand: readonly HandCardView[];
  selectedCardIds: readonly number[];
  targetId: number;
  targetName: string;
  preview: ExpeditionPreview;
  picker: React.ReactNode;
  onTab: (i: number) => void;
  onToggleCard: (id: number) => void;
  onClearSelection: () => void;
  onLaunch: () => void;
  onObserve: (cardId: number) => void;
  onResearch: (cardId: number, track: ResearchTrack) => void;
  onHold: (cardId: number) => void;
}) {
  const matchBadge =
    preview.matchStatus === "ready"
      ? { cls: "ok", text: `条件達成 (${preview.successChance}%)` }
      : preview.matchStatus === "risky"
        ? { cls: "warn", text: `強行リスク (${preview.successChance}%)` }
        : preview.matchStatus === "weak"
          ? { cls: "danger", text: `能力不足 (${preview.successChance}%)` }
          : null;

  return (
    <section className="panel deck-panel">
      <div className="deck-head">
        <div className="tabs">
          {[
            [ja.builder.title, Layers, g.hand.length],
            [ja.actions.research, FlaskConical, null],
            ["デッキ", Database, null],
          ].map(([label, IconComp, count], i) => {
            const I = IconComp as typeof Layers;
            return (
              <button
                className={tab === i ? "selected" : ""}
                key={String(label)}
                onClick={() => onTab(i)}
              >
                <I size={15} />
                {String(label)}
                {count !== null && <b>{count as number}</b>}
              </button>
            );
          })}
        </div>
        <span className="zone-totals">
          {ja.zones.deck} <b>{two(g.deck.length)}</b> <i /> {ja.zones.discard}{" "}
          <b>{two(g.discard.length)}</b> <i /> {ja.zones.transit} <b>{two(g.transit.length)}</b>{" "}
          <i /> {ja.zones.planted} <b>{two(g.planted.length)}</b>
        </span>
      </div>

      {tab === 0 ? (
        <>
          <div className="builder-bar">
            <div className="builder-target">
              <label>{ja.builder.destination}</label>
              {picker}
              <span className="slot-pill">
                {ja.builder.slots} <b>{preview.cards.length}</b> / {preview.maxShipCards}
              </span>
            </div>

            <div className="builder-stats">
              <span className="stat-chip ind">
                <Factory size={12} /> 工業 <b>{preview.stats.industry}</b>
              </span>
              <span className="stat-chip sci">
                <Atom size={12} /> 科学 <b>{preview.stats.science}</b>
              </span>
              <span className="stat-chip hab">
                <Globe2 size={12} /> 居住 <b>{preview.stats.habitat}</b>
              </span>
              {preview.flex > 0 && (
                <span className="stat-chip flex">
                  <Sparkles size={12} /> 任意 <b>+{preview.flex}</b>
                </span>
              )}
              {preview.hazardShield > 0 && (
                <span className="stat-chip shield">
                  <Shield size={12} /> 防護 <b>{preview.hazardShield}</b>
                </span>
              )}
              <span className="stat-chip">
                質量 <b>{preview.mass}</b> · <b>{preview.beta.toFixed(2)} c</b>
              </span>
            </div>

            <div className="builder-schedule">
              {preview.targetId !== null &&
              preview.arrivalYear !== null &&
              preview.reportYear !== null ? (
                <>
                  <span>
                    {targetName} ({preview.distance!.toFixed(1)} ly) · 到着{" "}
                    <b>{formatYear(preview.arrivalYear)} CE</b> · 報告{" "}
                    <b>{formatYear(preview.reportYear)} CE</b> · 船内{" "}
                    {preview.properYears!.toFixed(1)} 年
                  </span>
                  {preview.overtakes && <span className="badge ok">後発先着</span>}
                  {preview.revisit && <span className="badge">追加植民・再訪</span>}
                  {preview.arrivalPastDeadline ? (
                    <span className="badge warn">期限後到着</span>
                  ) : (
                    preview.pastDeadline && <span className="badge warn">報告が期限後</span>
                  )}
                  {matchBadge && (
                    <span className={"badge " + matchBadge.cls}>{matchBadge.text}</span>
                  )}
                </>
              ) : (
                <span>
                  {ja.builder.selectCards}（太陽系以外の星系を星図または注目候補から選択）
                </span>
              )}
            </div>

            <div className="builder-actions">
              <button
                type="button"
                className="primary"
                disabled={!!preview.launchReason}
                title={preview.launchReason || undefined}
                onClick={onLaunch}
              >
                <Rocket size={14} />
                {ja.actions.launch}
              </button>
              {selectedCardIds.length > 0 && (
                <button type="button" onClick={onClearSelection}>
                  選択解除
                </button>
              )}
              {preview.launchReason && selectedCardIds.length > 0 && (
                <small className="reason-note">{preview.launchReason}</small>
              )}
            </div>
          </div>

          <div className="card-grid">
            {hand.map((item) => {
              const { def } = item;
              const Icon = cardIcon(def);
              const slotted = selectedCardIds.includes(item.id);
              const obsErr = observeReason(g, item.id, targetId);
              const hErr = holdReason(g, item.id);
              const canResAny = RESEARCH_TRACKS.some((tr) => !researchReason(g, item.id, tr));
              return (
                <div
                  key={item.id}
                  className={
                    "game-card " +
                    def.art +
                    (slotted ? " active" : "") +
                    (item.held ? " held" : "") +
                    (def.origin === "evolved" ? " evolved" : "")
                  }
                >
                  <button
                    type="button"
                    className="card-select-area"
                    disabled={
                      g.done || (!slotted && selectedCardIds.length >= preview.maxShipCards)
                    }
                    onClick={() => onToggleCard(item.id)}
                  >
                    <div className="card-top">
                      <span>
                        <Icon size={12} />
                        {originLabels[def.origin]}
                      </span>
                      <small>
                        {slotted ? "搭載中" : item.held ? "保持中" : `質量 ${def.mass}`}
                      </small>
                    </div>
                    <Art type={def.art} />
                    <div className="card-copy">
                      <h3>{def.name}</h3>
                      <em>{def.en.toUpperCase()}</em>
                      <div className="card-pills">
                        {def.stats.industry > 0 && (
                          <b className="pill-ind">工{def.stats.industry}</b>
                        )}
                        {def.stats.science > 0 && <b className="pill-sci">科{def.stats.science}</b>}
                        {def.stats.habitat > 0 && <b className="pill-hab">居{def.stats.habitat}</b>}
                        {def.flex > 0 && <b className="pill-flex">任+{def.flex}</b>}
                        {def.speedBonus > 0 && <b className="pill-spd">+{def.speedBonus}c</b>}
                        {def.hazardShield > 0 && <b className="pill-shd">防{def.hazardShield}</b>}
                      </div>
                      <p>{def.text}</p>
                      {def.tags.length > 0 && (
                        <div className="card-tags">
                          {def.tags.map((t) => (
                            <span key={t}>{tagLabels[t]}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                  <div className="card-foot-actions">
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={!!obsErr}
                      title={obsErr || `${targetName}を追加観測 (+${def.scanBonus})`}
                      onClick={() => onObserve(item.id)}
                    >
                      <Eye size={11} /> 観測
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={!canResAny}
                      title={
                        canResAny
                          ? `研究タブを開いて推進・船体・通信へ投入 (+${def.researchBonus} XP)`
                          : "研究不可"
                      }
                      onClick={() => onTab(1)}
                    >
                      <FlaskConical size={11} /> 研究へ
                    </button>
                    <button
                      type="button"
                      className={"mini-btn" + (item.held ? " on" : "")}
                      disabled={!!hErr}
                      title={hErr || (item.held ? ja.actions.unhold : ja.actions.hold)}
                      onClick={() => onHold(item.id)}
                    >
                      <Bookmark size={11} /> {item.held ? "解除" : "保持"}
                    </button>
                  </div>
                </div>
              );
            })}
            {!hand.length && (
              <p className="empty-hand-msg">
                手札を使い切りました。「{ja.actions.advance}
                」で次の出来事へ進み、新しい手札を引きます。
              </p>
            )}
          </div>
        </>
      ) : tab === 1 ? (
        <div className="research-panel">
          <p className="research-intro">
            科学・研究値を持つ手札を投入して、推進速度・船体搭載枠・光速通信精度を恒久強化します。
          </p>
          <div className="research-grid">
            {RESEARCH_TRACKS.map((track) => {
              const lvl =
                track === "propulsion"
                  ? g.research.propulsion
                  : track === "hull"
                    ? g.research.hull
                    : g.research.comms;
              const xp =
                track === "propulsion"
                  ? g.research.propulsionXp
                  : track === "hull"
                    ? g.research.hullXp
                    : g.research.commsXp;
              const max = RESEARCH_MAX[track];
              const need = lvl < max ? researchThreshold(lvl) : 0;
              const info = researchTrackLabels[track];
              const eligible = hand.filter((c) => !researchReason(g, c.id, track));
              return (
                <article className="research-card" key={track}>
                  <div className="research-head">
                    <strong>{info.name}</strong>
                    <span className="badge">
                      Lv {lvl} / {max}
                    </span>
                  </div>
                  <p>{info.desc}</p>
                  <p className="research-meta">
                    {track === "propulsion"
                      ? `基礎巡航: ${PROPULSION_BETA[lvl]!.toFixed(2)} c`
                      : track === "hull"
                        ? `最大搭載: ${3 + lvl} 枚 · 同時遠征: ${lvl >= 2 ? 3 : 2} 枠`
                        : `通信処理待ち: ${[2.0, 0.5, 0.1][lvl]} 年`}
                  </p>
                  {lvl < max ? (
                    <>
                      <div className="track">
                        <i style={{ width: `${Math.min(100, (xp / Math.max(1, need)) * 100)}%` }} />
                      </div>
                      <small>
                        XP {xp} / {need}
                      </small>
                      <div className="research-spend">
                        {eligible.length ? (
                          eligible.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => onResearch(c.id, track)}
                            >
                              {c.def.name} (+{c.def.researchBonus} XP)
                            </button>
                          ))
                        ) : (
                          <small>投入可能な手札なし</small>
                        )}
                      </div>
                    </>
                  ) : (
                    <small>最高段階に到達済み</small>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="zone-list">
          {(
            [
              [ja.zones.deck, g.deck],
              [ja.zones.discard, g.discard],
              [ja.zones.transit, g.transit],
              [ja.zones.planted, g.planted],
            ] as const
          ).map(([label, list]) => (
            <div key={label}>
              <b>
                {label} · {list.length}
              </b>
              <span>
                {list.length
                  ? [...list]
                      .sort((a, b) => a.key.localeCompare(b.key))
                      .map((c) => catalog[c.key].name)
                      .join("、")
                  : ja.zones.none}
              </span>
            </div>
          ))}
          <small className="deck-floor-note">
            デッキ枯渇防止のため、手札・山札・捨て札・遠征中の合計は最低 6 枚に保護されます。
          </small>
        </div>
      )}
    </section>
  );
}
