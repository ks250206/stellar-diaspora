import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Atom,
  ChevronRight,
  CircleHelp,
  Command,
  Database,
  Factory,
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
  Sun,
} from "lucide-react";
import { catalog, type Key } from "../content/catalog.ts";
import { ja } from "../content/ja.ts";
import {
  commDelay,
  distance,
  era,
  flight,
  goals,
  limits,
  newGame,
  overtakeAllowed,
  playReason,
  reduceTransition,
  selectInterstellarPropulsion,
  stepYears,
  type CardInstance,
  type Cmd,
  type GameState,
  type PolicyMode,
} from "../domain/game.ts";
import {
  selectChronicle,
  selectMegastructures,
  selectStarView,
  selectSummary,
} from "../application/selectors.ts";
import { decodeWithReport, encode, read, save } from "../persistence/save.ts";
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
import { DiscoveryView } from "../features/modals/DiscoveryView.tsx";

const two = (n: number) => String(n).padStart(2, "0");
const formatYear = (n: number) => Math.round(n).toLocaleString("en-US");
const formatPopulation = (millions: number) =>
  millions >= 1000 ? `${(millions / 1000).toFixed(2)} B` : `${millions.toLocaleString("en-US")} M`;

export function App() {
  const [g, setGame] = useState<GameState>(() => newGame());
  const [saveBlocked, setSaveBlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [selection, selectStar] = useState(0);
  const [tab, setTab] = useState(0);
  const [modal, setModal] = useState("");
  const [pending, setPending] = useState<CardInstance | null>(null);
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
          selectStar(report.state.command);
          if (report.migratedFrom < 2 && report.dropped > 0) {
            notify(`旧セーブを移行しました（非互換操作 ${report.dropped} 件を省略）。`);
          }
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

  const send = (cmd: Cmd) => {
    if (!ready) return false;
    const tr = reduceTransition(g, cmd);
    if (!tr.ok) {
      notify(tr.reason);
      return false;
    }
    setGame(tr.state);
    setPending(null);
    if (cmd.kind === "end") {
      setTab(0);
      if (tr.state.done) setModal("航海結果");
      else if (tr.state.choices.length) setModal("発見報告");
    }
    return true;
  };

  const summary = useMemo(() => selectSummary(g), [g]);
  const megastructures = useMemo(() => selectMegastructures(g), [g]);
  const chronicle = useMemo(() => selectChronicle(g), [g]);
  const starView = useMemo(
    () => selectStarView(g, selection) ?? selectStarView(g, 0)!,
    [g, selection],
  );

  const home = g.stars[g.command]!;
  const b = starView.star;
  const progress = goals(g, !g.done);
  const idx = era(g.turn);
  const latestLog = chronicle.history.at(-1) ?? g.history.at(-1)!;

  const play = (c: CardInstance) => {
    const def = catalog[c.key];
    if (def.effect.kind === "gain" || def.effect.kind === "unlock") {
      if (send({ kind: "play", id: c.id, target: g.command })) {
        notify(`${def.name}を使用しました`);
      }
    } else {
      setPending(c);
      if (!g.stars.some((s) => !playReason(g, c, s.id))) {
        notify("現在は対象がありません。カードは手札に残ります。");
      }
    }
  };

  const doEnd = () => {
    setModal("");
    send({ kind: "end" });
  };

  const buy = (k: Key) => {
    if (send({ kind: "buy", key: k })) notify(`${catalog[k].name}を捨て札に獲得`);
  };

  const picker = (
    <select aria-label="星系を選択" value={selection} onChange={(e) => selectStar(+e.target.value)}>
      {g.stars.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} · {distance(home, s).toFixed(1)} ly
        </option>
      ))}
    </select>
  );

  const pendingVM = () => {
    if (!pending) return "";
    const def = catalog[pending.key];
    const d = distance(home, b);
    if (!d) {
      if (pending.key === "shuttle") return "太陽系内調査 · +2 I";
      return "現地で実行";
    }
    if (def.effect.kind === "launch") {
      const spec = selectInterstellarPropulsion(home.site.tech, def.effect.hullId);
      if (!spec) return ja.errors.needsFusion;
      const f = flight(d, spec.beta);
      const overtake = overtakeAllowed(g, home, b, spec.beta) ? " · 先行船を追越し" : "";
      return `${spec.name} ${spec.beta} c · 到着 ${formatYear(g.year + f.years)} CE · 船内 ${f.proper.toFixed(1)} 年${overtake}`;
    }
    if (pending.key === "habitat") {
      const spec = selectInterstellarPropulsion(home.site.tech, "colony");
      if (!spec) return ja.errors.needsFusion;
      const f = flight(d, spec.beta);
      return `${spec.name} ${spec.beta} c · 到着 ${formatYear(g.year + f.years)} CE · 人工居住区を建設`;
    }
    const delay = commDelay(d, home.site.tech);
    if (pending.key === "charter") {
      return `光速送信 ${delay.toFixed(1)} 年 · 到着 ${formatYear(g.year + delay)} CE · 自治指令`;
    }
    if (pending.key === "directive") {
      return `光速送信 ${delay.toFixed(1)} 年 · 到着 ${formatYear(g.year + delay)} CE · 政策枠 2 へ拡張`;
    }
    return `光速送信 ${delay.toFixed(1)} 年 · 到着 ${formatYear(g.year + delay)} CE · 現地 1 I 必要（不足時は保留）`;
  };

  const restore = (n: GameState, customNotice?: string) => {
    setSaveBlocked(false);
    setGame(n);
    selectStar(n.command);
    setPending(null);
    setModal("");
    setTab(0);
    notify(customNotice ?? ja.storage.restored);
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
              <i /> MISSION CONTROL
            </div>
            <h1>
              {ja.appTitle}
              <span className="slash">/</span>
              <small>{ja.scenarioTitle}</small>
            </h1>
          </div>
          <div className="clock">
            <div>
              <label>TURN</label>
              <strong>
                {two(g.turn)}
                <small> / 30</small>
              </strong>
            </div>
            <div>
              <label>YEAR</label>
              <strong>
                {formatYear(g.year)}
                <small> CE</small>
              </strong>
            </div>
            <button
              className="primary"
              disabled={!ready}
              onClick={() =>
                g.done ? setModal("航海結果") : g.hand.length ? setModal("ターンを終了") : doEnd()
              }
            >
              {g.done ? ja.actions.showResult : ja.actions.endTurn}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
        <div className="era-bar">
          {ja.eras.map((name, i) => (
            <div key={name} className={idx === i ? "now" : idx > i ? "past" : ""}>
              <span>0{i + 1}</span>
              {name}
              <small>
                T{two(i * 10 + 1)} – {two(i * 10 + 10)}
              </small>
            </div>
          ))}
        </div>
        <div className={"command-grid " + (details ? "show-details" : "")}>
          <aside className="leftcol">
            <section className="panel">
              <PanelTitle icon={<Activity />} code="STATUS">
                {ja.status.panelTitle}
              </PanelTitle>
              <div className="side-pad">
                <label className="sub">
                  {ja.status.commandPost} <b>{summary.command.name}</b>
                </label>
                <div className="resource">
                  <Factory />
                  <span>{ja.status.industry}</span>
                  <strong>{summary.command.industry}</strong>
                  <small>I</small>
                </div>
                <div className="resource sci">
                  <Atom />
                  <span>{ja.status.science}</span>
                  <strong>{summary.command.science}</strong>
                  <small>S</small>
                </div>
                <div className="stat">
                  <span>{ja.status.totalProduction}</span>
                  <b>
                    +{summary.production.industry} I / +{summary.production.science} S
                  </b>
                </div>
                <div className="stat">
                  <span>{ja.status.population}</span>
                  <b>{formatPopulation(summary.population)}</b>
                </div>
                <div className="stat">
                  <span>{ja.status.habitats}</span>
                  <b>
                    {two(summary.settled)} <small>星系</small>
                    {summary.stagnant > 0 && (
                      <small className="warn-text"> (停滞{summary.stagnant})</small>
                    )}
                  </b>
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
              <PanelTitle icon={<Flag />} code="OBJECTIVES">
                {ja.status.objectivesTitle}
              </PanelTitle>
              <div className="goals">
                {ja.goals.map((s, i) => (
                  <div key={s}>
                    <label>
                      {s}
                      <b>
                        {progress[i]} <small>/ {limits[i]}</small>
                      </b>
                    </label>
                    <div className="track">
                      <i
                        style={{ width: Math.min(100, (progress[i]! / limits[i]!) * 100) + "%" }}
                      />
                    </div>
                  </div>
                ))}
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
            open={details || !!pending}
            onOpenDetail={() => setModal("星系詳細")}
          />
        </div>
        <button className="mobile-details" onClick={() => setDetails(!details)}>
          <Menu size={15} />
          {ja.status.mobileDetails}
        </button>
        {pending && (
          <div className="target-box">
            <div>
              <strong>{catalog[pending.key].name}</strong>
              <p>{catalog[pending.key].text}</p>
            </div>
            {picker}
            <span>{playReason(g, pending, selection) || pendingVM()}</span>
            <button
              className="primary"
              disabled={!!playReason(g, pending, selection)}
              onClick={() => send({ kind: "play", id: pending.id, target: selection })}
            >
              {ja.actions.execute}
            </button>
            <button onClick={() => setPending(null)}>{ja.actions.cancel}</button>
          </div>
        )}
        <DeckPanel
          g={g}
          tab={tab}
          pending={pending}
          onTab={(i) => {
            setTab(i);
            setPending(null);
          }}
          onPlay={play}
          onBuy={buy}
          onOpenRetire={() => setModal("技術刷新")}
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
            <Orbit size={13} /> STELLAR DIASPORA
          </span>
          <span>
            SEED {g.seed} <i /> HARD SF
          </span>
        </footer>
      </main>
      {g.choices.length > 0 && !modal && (
        <button className="report" onClick={() => setModal("発見報告")}>
          <Radio size={16} />
          未読の発見報告 {g.choices.length}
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
          {modal === "ターンを終了" && (
            <>
              <p>
                手札は残り {g.hand.length} 枚です。未使用カードを捨て札に移し、
                {stepYears(g.turn).toLocaleString()} 年進めます。
              </p>
              <button className="primary" onClick={doEnd}>
                {ja.actions.advanceTurn} <ArrowRight size={15} />
              </button>
            </>
          )}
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
            <ChronicleView g={g} chronicle={chronicle} summary={summary} />
          )}
          {modal === "星系詳細" && (
            <SystemDetailView
              g={g}
              view={starView}
              picker={picker}
              onTransferCommand={(target) => {
                if (send({ kind: "command", target })) setModal("");
              }}
              onSetPolicies={(target: number, policies: readonly PolicyMode[]) => {
                if (send({ kind: "policy", target, policies })) {
                  notify(
                    target === g.command ? "拠点方針を更新しました" : "拠点方針を光速送信しました",
                  );
                }
              }}
            />
          )}
          {modal === "発見報告" && (
            <DiscoveryView
              g={g}
              onChoose={(n) => {
                const remaining = g.choices.length;
                if (send({ kind: "choice", n }) && remaining <= 1) setModal("");
              }}
            />
          )}
          {modal === "技術刷新" && (
            <>
              <p>手札から 1 枚を永久に除去。毎ターン 1 回、科学力 1 を消費。</p>
              {g.hand.map((c) => (
                <button
                  key={c.id}
                  disabled={g.retiredThisTurn || home.site.s < 1}
                  onClick={() => {
                    if (send({ kind: "retire", id: c.id })) setModal("");
                  }}
                >
                  {catalog[c.key].name}
                </button>
              ))}
            </>
          )}
          {modal === "セーブと設定" && (
            <div className="settings">
              <p>操作ごとにこの端末へ自動保存します。</p>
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
                    const rep = decodeWithReport(raw);
                    restore(
                      rep.state,
                      rep.dropped > 0
                        ? `旧セーブを移行しました（非互換操作 ${rep.dropped} 件を省略）`
                        : undefined,
                    );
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
                    if (f.size > 512000) throw Error("512 KB を超えています");
                    const rep = decodeWithReport(await f.text());
                    restore(
                      rep.state,
                      rep.dropped > 0
                        ? `旧セーブを移行しました（非互換操作 ${rep.dropped} 件を省略）`
                        : undefined,
                    );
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
