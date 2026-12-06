import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Target } from "lucide-react";
import { policyLabels } from "../../content/catalog.ts";
import { ja } from "../../content/ja.ts";
import { POLICY_MODES, policyReason, type GameState, type PolicyMode } from "../../domain/game.ts";
import type { StarView } from "../../application/selectors.ts";
import { PanelTitle, StarPlate } from "../shared/Chrome.tsx";

const two = (n: number) => String(n).padStart(2, "0");
const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function SystemInspector({
  view,
  open,
  onOpenDetail,
}: {
  view: StarView;
  open: boolean;
  onOpenDetail: () => void;
}) {
  const { star, site } = view;
  return (
    <aside className={"rightcol panel " + (open ? "mobile-open" : "")}>
      <PanelTitle icon={<Target size={15} />} code="INSPECTOR">
        {ja.status.inspectorTitle}
      </PanelTitle>
      <div className="inspect">
        <div className="syscode">
          <span>SYS / {String(star.id).padStart(3, "0")}</span>
          <span className={"badge" + (site.stagnant ? " warn" : "")}>
            {view.isCommand ? ja.status.commandPost : view.stage}
          </span>
        </div>
        <h2>{star.name}</h2>
        <em>{star.en.toUpperCase()} SYSTEM</em>
        <StarPlate home={star.id === 0} type={view.characterized ? star.type : "?"} />
        <div className="stat">
          <span>{ja.status.spectral}</span>
          <b>{view.characterized ? `${star.type} 型` : ja.status.unobserved}</b>
        </div>
        <div className="stat">
          <span>{ja.status.distanceFromCommand}</span>
          <b>{view.distance.toFixed(2)} ly</b>
        </div>
        <div className="stat">
          <span>{ja.status.stage}</span>
          <b>{view.stage}</b>
        </div>
        {site.hab && (
          <div className="stat">
            <span>方針</span>
            <b>
              {site.policies.length
                ? site.policies.map((m) => policyLabels[m].name).join("・")
                : "未設定"}
            </b>
          </div>
        )}
        <button className="full-button" onClick={onOpenDetail}>
          {ja.status.detailsButton} <ChevronRight size={14} />
        </button>
      </div>
    </aside>
  );
}

export function SystemDetailView({
  g,
  view,
  picker,
  onTransferCommand,
  onSetPolicies,
}: {
  g: GameState;
  view: StarView;
  picker: ReactNode;
  onTransferCommand: (target: number) => void;
  onSetPolicies: (target: number, policies: readonly PolicyMode[]) => void;
}) {
  const { star, site } = view;
  const [draft, setDraft] = useState<PolicyMode[]>(() => [...site.policies]);

  useEffect(() => {
    setDraft([...site.policies]);
  }, [star.id, site.policies]);

  const togglePolicy = (mode: PolicyMode) => {
    setDraft((prev) => {
      if (prev.includes(mode)) return prev.filter((m) => m !== mode);
      if (prev.length >= site.policyCapacity) return [...prev.slice(1), mode];
      return [...prev, mode];
    });
  };

  const pReason = policyReason(g, star.id, draft);
  const unchanged =
    draft.length === site.policies.length && draft.every((m, i) => m === site.policies[i]);

  return (
    <>
      {picker}
      <h3>
        {star.name} · {view.stage}
        {site.stagnant && <span className="badge warn"> {ja.status.stagnant}</span>}
      </h3>
      <p>
        最終受信 {formatYear(view.received)} CE ／ 現地予算 {site.i} I · {site.s} S
        {!view.isCommand && ` ／ 片道通信 ${view.messageYears.toFixed(2)} 年`}
      </p>
      <p>
        資源量 {view.characterized ? star.rich : "未知"} ／ 居住適性{" "}
        {view.characterized ? (star.habitable ? "適" : "人工居住区が必要") : "未知"}
      </p>
      <p>
        現地生産 {site.industry} I · {site.research} S ／ 建設枠 {site.slots} / 8
      </p>
      <p>
        施設{"　"}
        {[
          site.factory && "軌道工場",
          site.yard && "自動造船所",
          site.hab && (site.artificialHab ? "オニール居住区" : "居住設備"),
          site.archive && "知識庫",
          site.rep && "複製網",
          !site.rep && site.repStage > 0 && `複製展開 ${site.repStage}/3`,
        ]
          .filter(Boolean)
          .join("・") || "なし"}
      </p>
      <p>
        恒星捕集率 {Math.round(site.swarm * 100)}% ／ 系統 {two(site.civ)}
      </p>

      {site.hab && (
        <div className="policy-box">
          <strong>
            拠点方針（枠 {draft.length} / {site.policyCapacity}）
          </strong>
          {site.civ !== 0 ? (
            <p>独立系統のため自律方針で運用中（直接変更不可）。</p>
          ) : (
            <>
              <div className="policy-chips">
                {POLICY_MODES.map((mode) => {
                  const active = draft.includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={"chip" + (active ? " active" : "")}
                      title={policyLabels[mode].desc}
                      onClick={() => togglePolicy(mode)}
                    >
                      {policyLabels[mode].name}
                    </button>
                  );
                })}
              </div>
              <p className="policy-help">
                {draft.length
                  ? draft
                      .map((m) => `${policyLabels[m].name}: ${policyLabels[m].desc}`)
                      .join(" ／ ")
                  : "方針を選択すると自動造船所・現地予算の配分が変わります。"}
              </p>
              <button
                type="button"
                disabled={unchanged || !!pReason}
                title={pReason || undefined}
                onClick={() => onSetPolicies(star.id, draft)}
              >
                {ja.actions.applyPolicies}
                {!view.isCommand && `（${view.messageYears.toFixed(1)} 年後に到着）`}
              </button>
            </>
          )}
        </div>
      )}

      {view.orders.length > 0 && (
        <p>
          進行中の指令:{" "}
          {view.orders
            .map((o) => `${o.name} (${o.waiting ? "現地予算待ち" : `${formatYear(o.at)} CE`})`)
            .join("、")}
        </p>
      )}

      {!view.isCommand && view.propulsion.some((x) => x.beta !== null) && (
        <div className="propulsion-list">
          <strong>到達予測（指令拠点の推進技術）</strong>
          {view.propulsion
            .filter((x) => x.beta !== null)
            .map((x) => (
              <p key={x.hull}>
                {x.hullName}: {x.beta} c · 到着 {formatYear(x.arrival!)} CE · 船内{" "}
                {x.properYears!.toFixed(1)} 年
              </p>
            ))}
        </div>
      )}

      <button
        disabled={view.isCommand || !site.hab || site.civ !== 0}
        onClick={() => onTransferCommand(star.id)}
      >
        {ja.actions.transferCommand}
      </button>
      <p>
        地球外の居住設備の維持費は毎ターン 1
        I。維持費不足の拠点は停滞し、自立星系に含まれません。移民団による補給または現地工業で回復できます。
      </p>
      <p>巡航計算は加減速・重力・燃料質量を省略。通信は光速以下で伝播します。</p>
    </>
  );
}
