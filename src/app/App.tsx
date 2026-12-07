import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ChevronRight,
  CircleHelp,
  Command,
  Compass,
  Database,
  Flag,
  History,
  Library,
  Menu,
  Orbit,
  Radio,
  Redo2,
  Rocket,
  Save,
  Settings2,
  Sparkles,
  Sun,
} from "lucide-react";
import { catalog, victoryRouteLabels } from "../content/catalog.ts";
import { ja } from "../content/ja.ts";
import {
  advanceReason,
  newGame,
  reduceTransition,
  solDistance,
  START_YEAR,
  type Cmd,
  type GameState,
  type ResearchTrack,
} from "../domain/game.ts";
import {
  selectChronicle,
  selectExpeditionPreview,
  selectFeaturedTargets,
  selectHand,
  selectMegastructures,
  selectStarView,
  selectSummary,
} from "../application/selectors.ts";
import { decodeWithReport, encode, MAX_SAVE_BYTES, read, save } from "../persistence/save.ts";
import { Galaxy } from "../rendering/Map.tsx";
import { Modal, PanelTitle } from "../features/shared/Chrome.tsx";
import { DeckPanel } from "../features/hand/DeckPanel.tsx";
import {
  SystemDetailView,
  SystemInspector,
} from "../features/system-inspector/SystemInspector.tsx";
import { CodexView } from "../features/technology/CodexModal.tsx";
import { MegastructuresView } from "../features/megastructures/MegastructuresView.tsx";
import { ChronicleView } from "../features/timeline/ChronicleView.tsx";
import { GiftView, OutcomeView } from "../features/modals/OutcomeModals.tsx";

const two = (n: number) => String(n).padStart(2, "0");
const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");

export function App() {
  const [g, setGame] = useState<GameState>(() => newGame());
  const [saveBlocked, setSaveBlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [selection, selectStar] = useState<number>(() => newGame().featuredTargets[0] ?? 1);
  const [selectedCardIds, setSelectedCardIds] = useState<number[]>([]);
  const [tab, setTab] = useState(0);
  const [modal, setModal] = useState("");
  const [message, notify] = useState("");
  const [storage, setStorage] = useState<string>(ja.storage.saving);
  const [details, setDetails] = useState(false);
  const [seed, setSeed] = useState("2050");
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    read()
      .then((raw) => {
        if (raw) {
          const report = decodeWithReport(raw);
          setGame(report.state);
          selectStar(report.state.featuredTargets[0] ?? 1);
        }
        setReady(true);
      })
      .catch(() => {
        notify(ja.storage.loadFailed);
        setReady(true);
        setStorage(ja.storage.unverified);
        setSaveBlocked(true);
      });
  }, []);

  useEffect(() => {
    if (!ready || saveBlocked) return;
    let live = true;
    setStorage(ja.storage.saving);
    save(g)
      .then(() => {
        if (live) setStorage(ja.storage.saved);
      })
      .catch(() => setStorage(ja.storage.unavailable));
    return () => {
      live = false;
    };
  }, [g, ready, saveBlocked]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => notify(""), 4500);
    return () => clearTimeout(t);
  }, [message]);

  // Prune any selected card IDs no longer present in hand
  useEffect(() => {
    const handIds = new Set<number>(g.hand.map((c) => c.id));
    setSelectedCardIds((prev) => {
      const next = prev.filter((id) => handIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [g.hand]);

  const send = (cmd: Cmd) => {
    if (!ready) return false;
    const tr = reduceTransition(g, cmd);
    if (!tr.ok) {
      notify(tr.reason);
      return false;
    }
    setGame(tr.state);
    if (cmd.kind === "launch") {
      setSelectedCardIds([]);
      notify(`${g.stars[cmd.target]!.name} へ遠征船を発射しました`);
    } else if (cmd.kind === "observe") {
      notify(`${g.stars[cmd.target]!.name} の観測精度が上がりました`);
    } else if (cmd.kind === "research") {
      notify("研究を進めました");
    } else if (cmd.kind === "advance") {
      setSelectedCardIds([]);
      setTab(0);
      if (tr.state.done) setModal("航海結果");
      else if (tr.state.pendingOutcomes.length) setModal("探査報告");
      else if (tr.state.pendingGifts.length) setModal("独立文明からの通信");
    } else if (cmd.kind === "resolveOutcome" || cmd.kind === "ackGift") {
      if (tr.state.done) setModal("航海結果");
      else if (tr.state.pendingOutcomes.length) setModal("探査報告");
      else if (tr.state.pendingGifts.length) setModal("独立文明からの通信");
      else setModal("");
    }
    return true;
  };

  const summary = useMemo(() => selectSummary(g), [g]);
  const featured = useMemo(() => selectFeaturedTargets(g), [g]);
  const hand = useMemo(() => selectHand(g), [g]);
  const preview = useMemo(
    () => selectExpeditionPreview(g, selectedCardIds, selection),
    [g, selectedCardIds, selection],
  );
  const megastructures = useMemo(() => selectMegastructures(g, selection), [g, selection]);
  const chronicle = useMemo(() => selectChronicle(g), [g]);
  const starView = useMemo(
    () => selectStarView(g, selection) ?? selectStarView(g, 0)!,
    [g, selection],
  );

  const latestLog = chronicle.history.at(-1) ?? g.history.at(-1)!;
  const elapsedPct = Math.min(
    100,
    Math.max(0, ((summary.year - START_YEAR) / (summary.deadlineYear - START_YEAR)) * 100),
  );

  const toggleCard = (id: number) => {
    setSelectedCardIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < summary.maxShipCards
          ? [...prev, id]
          : prev,
    );
  };

  const picker = (
    <select aria-label="星系を選択" value={selection} onChange={(e) => selectStar(+e.target.value)}>
      {g.stars.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} · {solDistance(s).toFixed(1)} ly
        </option>
      ))}
    </select>
  );

  const primaryAction = () => {
    if (g.done) {
      setModal("航海結果");
      return;
    }
    if (g.pendingOutcomes.length) {
      setModal("探査報告");
      return;
    }
    if (g.pendingGifts.length) {
      setModal("独立文明からの通信");
      return;
    }
    send({ kind: "advance" });
  };

  const primaryLabel = g.done
    ? ja.actions.showResult
    : g.pendingOutcomes.length
      ? `探査報告 (${g.pendingOutcomes.length})`
      : g.pendingGifts.length
        ? `進化通信 (${g.pendingGifts.length})`
        : ja.actions.advance;

  const restore = (n: GameState) => {
    setSaveBlocked(false);
    setGame(n);
    selectStar(n.featuredTargets[0] ?? 1);
    setSelectedCardIds([]);
    setModal("");
    setTab(0);
    notify(ja.storage.restored);
  };

  return (
    <>
      <header>
        <div className="brand">
          <img src={import.meta.env.BASE_URL + "mark.svg"} alt="" />
          <span>
            STELLAR <b>DIASPORA</b>
          </span>
        </div>
        <nav>
          <button
            className={!modal ? "current" : ""}
            onClick={() => {
              setModal("");
              window.scrollTo(0, 0);
            }}
          >
            <Command />
            {ja.nav.control}
          </button>
          <button
            className={modal === "技術図鑑" ? "current" : ""}
            onClick={() => setModal("技術図鑑")}
          >
            <Library />
            {ja.nav.codex}
          </button>
          <button
            className={modal === "巨大構造物" ? "current" : ""}
            onClick={() => setModal("巨大構造物")}
          >
            <Sun />
            {ja.nav.megastructures}
          </button>
          <button
            className={modal === "文明年表" ? "current" : ""}
            onClick={() => setModal("文明年表")}
          >
            <History />
            {ja.nav.timeline}
          </button>
        </nav>
        <div className="head-right">
          <span className="online">
            <i /> {storage}
          </span>
          <button aria-label={ja.nav.guide} onClick={() => setModal("プレイガイド")}>
            <CircleHelp size={17} />
          </button>
          <button aria-label={ja.nav.settings} onClick={() => setModal("セーブと設定")}>
            <Settings2 size={17} />
          </button>
        </div>
      </header>

      <main>
        <div className="mast">
          <div>
            <div className="eyebrow">
              <i /> MISSION CONTROL · 2.0
            </div>
            <h1>
              {ja.appTitle}
              <span className="slash">/</span>
              <small>{ja.scenarioTitle}</small>
            </h1>
          </div>
          <div className="clock">
            <div>
              <label>YEAR</label>
              <strong>
                {formatYear(summary.year)}
                <small> CE</small>
              </strong>
            </div>
            <div>
              <label>DEADLINE</label>
              <strong>
                {formatYear(summary.yearsRemaining)}
                <small> 年残</small>
              </strong>
            </div>
            <div>
              <label>CYCLE</label>
              <strong>{two(summary.cycle)}</strong>
            </div>
            <button
              className="primary"
              disabled={
                !ready ||
                (!g.done &&
                  !g.pendingOutcomes.length &&
                  !g.pendingGifts.length &&
                  !!advanceReason(g))
              }
              onClick={primaryAction}
            >
              {primaryLabel}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>

        <div className="timeline-bar">
          <div className="timeline-info">
            <span>
              {ja.time.year} {formatYear(summary.year)} CE → {ja.time.deadlineYear}
            </span>
            <span>
              次の計画時点: <b>{formatYear(summary.nextPlanYear)} CE</b>
              {summary.nextEvent
                ? ` ／ ${ja.time.next}: ${summary.nextEvent.starName} (${formatYear(summary.nextEvent.at)} CE)`
                : "（進行中の遠征なし）"}
            </span>
            <span>
              遠征枠 <b>{summary.activeExpeditions}</b>/{summary.maxExpeditions} · 推進 Lv
              {summary.research.propulsion} · 船体 Lv{summary.research.hull} · 通信 Lv
              {summary.research.comms}
            </span>
          </div>
          <div className="track">
            <i style={{ width: `${elapsedPct}%` }} />
          </div>
        </div>

        <div className={"command-grid " + (details ? "show-details" : "")}>
          <aside className="leftcol">
            <section className="panel">
              <PanelTitle icon={<Activity />} code="STATUS">
                {ja.status.panelTitle}
              </PanelTitle>
              <div className="side-pad">
                <div className="stat">
                  <span>{ja.status.expeditions}</span>
                  <b>
                    {summary.activeExpeditions} <small>/ {summary.maxExpeditions}</small>
                  </b>
                </div>
                <div className="stat">
                  <span>地球外の自立星系</span>
                  <b>
                    {two(summary.selfSustaining)} <small>星系</small>
                  </b>
                </div>
                <div className="stat">
                  <span>{ja.status.civilizations}</span>
                  <b>
                    {two(summary.civilizationsCount)} <small>系統</small>
                  </b>
                </div>
                <div className="stat">
                  <span>{ja.status.evolvedReceived}</span>
                  <b>{two(summary.evolvedReceived)}</b>
                </div>
                <div className="stat">
                  <span>{ja.status.kardashev}</span>
                  <b>
                    {summary.kardashev === null
                      ? ja.status.undefinedValue
                      : summary.kardashev.toFixed(2)}
                  </b>
                </div>
              </div>
            </section>
            <section className="panel">
              <PanelTitle icon={<Flag />} code="ROUTES">
                {ja.status.objectivesTitle}
              </PanelTitle>
              <div className="goals">
                {summary.routeProgress.map((r) => {
                  const label = victoryRouteLabels[r.route];
                  const pct = Math.min(
                    100,
                    Math.round(
                      (r.metrics.reduce(
                        (a, m) => a + Math.min(1, m.current / Math.max(1, m.target)),
                        0,
                      ) /
                        Math.max(1, r.metrics.length)) *
                        100,
                    ),
                  );
                  return (
                    <div key={r.route} title={label.goal}>
                      <label>
                        {label.name}
                        <b>{r.metrics.map((m) => `${m.current}/${m.target}`).join(" · ")}</b>
                      </label>
                      <div className="track">
                        <i style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </aside>

          <Galaxy
            g={g}
            selected={selection}
            onSelect={(id) => {
              selectStar(id);
              setDetails(true);
            }}
          />

          <SystemInspector
            view={starView}
            open={details}
            onOpenDetail={() => setModal("星系詳細")}
          />
        </div>

        <section className="featured-strip" aria-label={ja.builder.featured}>
          <div className="featured-head">
            <span>
              <Compass size={14} /> {ja.builder.featured}
            </span>
            <small>クリックで目的地に設定（星図の任意星系も選択可）</small>
          </div>
          <div className="featured-grid">
            {featured.map((t, idx) => {
              const topHyp = t.hypotheses[0];
              const matchPrev =
                selectedCardIds.length > 0
                  ? selectExpeditionPreview(g, selectedCardIds, t.id)
                  : null;
              return (
                <button
                  type="button"
                  key={t.id}
                  className={"featured-card" + (selection === t.id ? " active" : "")}
                  onClick={() => selectStar(t.id)}
                >
                  <div className="featured-top">
                    <strong>
                      [{idx + 1}] {t.name}
                    </strong>
                    <small>{t.distance.toFixed(1)} ly</small>
                  </div>
                  <div className="featured-mid">
                    <span>
                      {topHyp ? `${topHyp.label} ${topHyp.probability}%` : "観測中"} · Lv
                      {t.scanLevel}
                    </span>
                    <b>
                      工{t.estimatedReq.industry} 科{t.estimatedReq.science} 居
                      {t.estimatedReq.habitat}
                    </b>
                  </div>
                  <div className="featured-bot">
                    <span>
                      {t.activeExpedition
                        ? `遠征中 · 報告 ${formatYear(t.activeExpedition.report)} CE`
                        : `基礎航行 ~${Math.round(t.baseTravelYears)} 年`}
                    </span>
                    {matchPrev?.matchStatus && (
                      <em className={"mini-badge " + matchPrev.matchStatus}>
                        {matchPrev.matchStatus === "ready"
                          ? `達成 ${matchPrev.successChance}%`
                          : matchPrev.matchStatus === "risky"
                            ? `強行 ${matchPrev.successChance}%`
                            : `不足 ${matchPrev.successChance}%`}
                      </em>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <button className="mobile-details" onClick={() => setDetails(!details)}>
          <Menu size={15} />
          {ja.status.mobileDetails}
        </button>

        <DeckPanel
          g={g}
          tab={tab}
          hand={hand}
          selectedCardIds={selectedCardIds}
          targetId={selection}
          targetName={starView.name}
          preview={preview}
          picker={picker}
          onTab={(i) => setTab(i)}
          onToggleCard={toggleCard}
          onClearSelection={() => setSelectedCardIds([])}
          onLaunch={() => send({ kind: "launch", cardIds: selectedCardIds, target: selection })}
          onObserve={(cardId) => send({ kind: "observe", cardId, target: selection })}
          onResearch={(cardId: number, track: ResearchTrack) =>
            send({ kind: "research", cardId, track })
          }
          onHold={(cardId) => send({ kind: "hold", cardId })}
        />

        <div className="log-strip">
          <Radio size={15} />
          <b>通信ログ</b>
          <time>{formatYear(latestLog.year)} CE</time>
          <span>{latestLog.text}</span>
          <button onClick={() => setModal("文明年表")} aria-label="年表を開く">
            <ChevronRight size={16} />
          </button>
        </div>

        <footer>
          <span>
            <Orbit size={13} /> STELLAR DIASPORA 2.0
          </span>
          <span>
            SEED {g.seed} <i /> HARD SF · EVENT-DRIVEN
          </span>
        </footer>
      </main>

      {!g.done && g.pendingOutcomes.length > 0 && !modal && (
        <button className="report" onClick={() => setModal("探査報告")}>
          <Radio size={16} />
          未読の探査報告 {g.pendingOutcomes.length}
        </button>
      )}
      {!g.done && g.pendingOutcomes.length === 0 && g.pendingGifts.length > 0 && !modal && (
        <button className="report" onClick={() => setModal("独立文明からの通信")}>
          <Sparkles size={16} />
          独立文明からの進化通信 {g.pendingGifts.length}
        </button>
      )}

      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}

      {modal && (
        <Modal key={modal} title={modal} close={() => setModal("")}>
          {message && <p role="status">{message}</p>}
          {modal === "プレイガイド" && (
            <ol>
              {ja.guide.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          {modal === "技術図鑑" && <CodexView />}
          {modal === "巨大構造物" && (
            <MegastructuresView
              g={g}
              items={megastructures}
              onSelectStar={(id) => {
                selectStar(id);
                setModal("星系詳細");
              }}
            />
          )}
          {(modal === "文明年表" || modal === "航海結果") && (
            <ChronicleView chronicle={chronicle} summary={summary} />
          )}
          {modal === "星系詳細" && <SystemDetailView view={starView} picker={picker} />}
          {modal === "探査報告" && g.pendingOutcomes[0] && (
            <OutcomeView
              g={g}
              outcome={g.pendingOutcomes[0]}
              onResolve={(rewardIndex, plantCardId) => {
                const outcome = g.pendingOutcomes[0]!;
                send(
                  plantCardId !== undefined
                    ? {
                        kind: "resolveOutcome",
                        outcomeId: outcome.id,
                        rewardIndex,
                        plantCardId,
                      }
                    : { kind: "resolveOutcome", outcomeId: outcome.id, rewardIndex },
                );
              }}
            />
          )}
          {modal === "独立文明からの通信" && g.pendingGifts[0] && (
            <GiftView
              g={g}
              gift={g.pendingGifts[0]}
              onAck={(accept) => {
                const gift = g.pendingGifts[0]!;
                if (send({ kind: "ackGift", giftId: gift.id, accept }) && accept) {
                  notify(`${catalog[gift.cardKey].name} をデッキへ編入しました`);
                }
              }}
            />
          )}
          {modal === "セーブと設定" && (
            <div className="settings">
              <p>操作ごとにこの端末へ自動保存します（セーブ形式 v3）。</p>
              <button
                onClick={async () => {
                  try {
                    await save(g, "manual");
                    notify(ja.storage.manualSaved);
                  } catch {
                    notify(ja.storage.saveError);
                  }
                }}
              >
                <Save />
                {ja.actions.saveManual}
              </button>
              <button
                onClick={async () => {
                  try {
                    const raw = await read("manual");
                    if (!raw) throw Error(ja.storage.manualEmpty);
                    restore(decodeWithReport(raw).state);
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
              >
                <Redo2 />
                {ja.actions.loadManual}
              </button>
              <button
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([encode(g)], { type: "application/json" }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "stellar-diaspora-" + g.seed + ".json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                <ArrowDownToLine />
                {ja.actions.exportJson}
              </button>
              <button onClick={() => file.current?.click()}>
                <Database />
                {ja.actions.importJson}
              </button>
              <input
                type="file"
                accept=".json,application/json"
                hidden
                ref={file}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    if (f.size > MAX_SAVE_BYTES) throw Error("ファイルの上限は 512 KB です");
                    restore(decodeWithReport(await f.text()).state);
                  } catch (err) {
                    notify((err as Error).message);
                  }
                  e.target.value = "";
                }}
              />
              <button onClick={() => setModal("新しい航海")}>
                <Rocket />
                {ja.actions.newVoyage}
              </button>
            </div>
          )}
          {modal === "新しい航海" && (
            <>
              <p>現在の自動セーブを新しい航海に置き換えます。</p>
              <label>
                星図のシード{" "}
                <input
                  value={seed}
                  type="number"
                  min="0"
                  max="4294967295"
                  onChange={(e) => setSeed(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!/^\d+$/.test(seed) || +seed > 4294967295}
                onClick={() => restore(newGame(+seed))}
              >
                {ja.actions.startVoyage}
              </button>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
