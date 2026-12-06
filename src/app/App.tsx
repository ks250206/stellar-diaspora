import { useEffect, useRef, useState, type ReactNode } from "react";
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
  Globe2,
  History,
  Layers,
  Library,
  Orbit,
  Radio,
  Redo2,
  Rocket,
  Save,
  Settings2,
  ShoppingBag,
  Target,
  X,
  Zap,
  Menu,
} from "lucide-react";
import { catalog, kinds, stories, type Key, type Card } from "../content/catalog";
import { ja } from "../content/ja";
import {
  newGame,
  goals,
  win,
  limits,
  era,
  stepYears,
  stages,
  distance,
  flight,
  playReason,
  buyReason,
  reduce,
  type State,
  type Cmd,
  type Instance,
} from "../domain/game";
import { decode, encode, read, save } from "../persistence/save";
import { Art } from "../rendering/Art";
import { Galaxy } from "../rendering/Map";
const two = (n: number) => String(n).padStart(2, "0");
const year = (n: number) => Math.round(n).toLocaleString("en-US");
const ic = (c: Card) =>
  c.art === "industry"
    ? Factory
    : c.art === "science"
      ? Atom
      : c.art === "ship"
        ? Rocket
        : c.art === "drive"
          ? Zap
          : Globe2;
function PanelTitle({
  icon,
  children,
  code,
}: {
  icon: ReactNode;
  children: ReactNode;
  code: string;
}) {
  return (
    <div className="panel-title">
      <span>
        {icon}
        {children}
      </span>
      <em>{code}</em>
    </div>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    d.current?.showModal();
  }, []);
  return (
    <dialog
      ref={d}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === d.current) close();
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button onClick={close} aria-label="閉じる">
          <X size={17} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
function StarPlate({ home, type }: { home: boolean; type: string }) {
  return (
    <svg className="sunplate" viewBox="0 0 240 90" aria-hidden="true">
      <defs>
        <radialGradient id="glow">
          <stop stopColor="#f5ac5e" stopOpacity=".4" />
          <stop offset="1" stopColor="#da954c" stopOpacity="0" />
        </radialGradient>
        <clipPath id="disc">
          <circle cx="120" cy="46" r="27" />
        </clipPath>
      </defs>
      <path d="M10 46h220m-110 -40v80" stroke="#37332d" strokeDasharray="2 5" />
      <circle cx="120" cy="46" r="51" fill="url(#glow)" />
      <g fill="none" stroke={home ? "#edb477" : "#9ebdca"}>
        <circle cx="120" cy="46" r="27" strokeWidth="1.5" />
        <circle cx="120" cy="46" r="31" opacity=".3" strokeDasharray="1 3" />
        <g clipPath="url(#disc)" transform="rotate(-24 120 46)">
          {Array.from({ length: 30 }, (_, i) => (
            <path
              key={i}
              d={`M85 ${15 + i * 2}q16 ${Math.sin(i / 3) * 9} 28 1t43 -3`}
              strokeWidth={i % 3 === 0 ? 1.5 : 0.6}
            />
          ))}
        </g>
        <ellipse cx="120" cy="46" rx="64" ry="13" transform="rotate(-17 120 46)" opacity=".5" />
      </g>
      <text x="12" y="77" fill="#757c7c" fontSize="8" fontFamily="monospace">
        SPEC. {type}
      </text>
    </svg>
  );
}
export function App() {
  const [g, setGame] = useState<State>(() => newGame()),
    [saveBlocked, setSaveBlocked] = useState(false),
    [ready, setReady] = useState(false),
    [selection, selectStar] = useState(0),
    [tab, setTab] = useState(0),
    [modal, setModal] = useState(""),
    [pending, setPending] = useState<Instance | null>(null),
    [message, notify] = useState(""),
    [storage, setStorage] = useState("保存中"),
    [details, setDetails] = useState(false),
    [seed, setSeed] = useState("2050");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    read()
      .then((raw) => {
        if (raw) {
          const restored = decode(raw);
          setGame(restored);
          selectStar(restored.command);
        }
        setReady(true);
      })
      .catch(() => {
        notify("自動セーブを読み込めません。ファイルの復元が可能です。");
        setReady(true);
        setStorage("保存未確認");
        setSaveBlocked(true);
      });
  }, []);
  useEffect(() => {
    if (!ready || saveBlocked) return;
    let live = true;
    setStorage("保存中");
    save(g)
      .then(() => {
        if (live) setStorage("保存済み");
      })
      .catch(() => setStorage("保存不可"));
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
    try {
      const n = reduce(g, cmd);
      setGame(n);
      setPending(null);
      if (cmd.kind === "end") {
        setTab(0);
        if (n.done) setModal("航海結果");
        else if (n.choices.length) setModal("発見報告");
      }
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
  const home = g.stars[g.command]!,
    p = home.site,
    b = g.stars[selection]!,
    info = b.known,
    progress = goals(g, true),
    idx = era(g.turn),
    sites = g.stars.filter((s) => s.known.hab),
    K =
      (Math.log10(
        sites.reduce((a, s) => a + s.known.industry * 2e13 + s.known.swarm * 3.828e26, 0),
      ) -
        6) /
      10;
  const play = (c: Instance) => {
    if (["resource", "research"].includes(catalog[c.key].kind)) {
      if (send({ kind: "play", id: c.id, target: g.command }))
        notify(catalog[c.key].name + "を使用しました");
    } else {
      setPending(c);
      if (!g.stars.some((s) => !playReason(g, c, s.id)))
        notify("現在は対象がありません。カードは手札に残ります。");
    }
  };
  const doEnd = () => {
    setModal("");
    send({ kind: "end" });
  };
  const buy = (k: Key) => {
    if (send({ kind: "buy", key: k })) notify(catalog[k].name + "を捨て札に獲得");
  };
  const entries = (zone: Instance[]) => zone.map((c) => catalog[c.key].name).join("、") || "なし";
  const picker = (
    <select aria-label="星系を選択" value={selection} onChange={(e) => selectStar(+e.target.value)}>
      {g.stars.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} · {distance(home, s).toFixed(1)} ly
        </option>
      ))}
    </select>
  );
  const cardTile = (k: Key, i: number, c?: Instance) => {
    const def = catalog[k],
      Icon = ic(def),
      reason = c ? "" : buyReason(g, k);
    return (
      <button
        key={c?.id ?? i}
        className={"game-card " + def.art + (pending?.id === c?.id && c ? " active" : "")}
        disabled={g.done || !!reason}
        title={reason || def.text}
        onClick={() => (c ? play(c) : buy(k))}
      >
        <div className="card-top">
          <span>
            <Icon size={12} />
            {kinds[def.kind]}
          </span>
          <small>
            {c
              ? "SD–" + String(Object.keys(catalog).indexOf(k) + 1).padStart(3, "0")
              : def.cost[0] + " I / " + def.cost[1] + " S"}
          </small>
        </div>
        <Art type={def.art} />
        <div className="card-copy">
          <h3>{def.name}</h3>
          <em>{def.en.toUpperCase()}</em>
          <p>{def.text}</p>
        </div>
        <div className="card-action">
          {c
            ? k === "industry"
              ? "+2 I"
              : k === "science"
                ? "+1 S"
                : k === "industry3"
                  ? "+3 I"
                  : k === "science2"
                    ? "+2 S"
                    : def.kind === "ship"
                      ? "派遣先を選択"
                      : "カードを使用"
            : reason || "購入する"}
          <ArrowRight size={13} />
        </div>
      </button>
    );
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
            className="current"
            onClick={() => {
              setModal("");
              window.scrollTo(0, 0);
            }}
          >
            <Command />
            指令室
          </button>
          <button onClick={() => setModal("技術図鑑")}>
            <Library />
            図鑑
          </button>
          <button onClick={() => setModal("文明年表")}>
            <History />
            年表
          </button>
        </nav>
        <div className="head-right">
          <span className="online">
            <i /> {storage}
          </span>
          <button aria-label="プレイガイド" onClick={() => setModal("プレイガイド")}>
            <CircleHelp size={17} />
          </button>
          <button aria-label="セーブと設定" onClick={() => setModal("セーブと設定")}>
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
              文明指令室<span className="slash">/</span>
              <small>地球なき人類</small>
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
                {year(g.year)}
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
              {g.done ? "航海結果" : "ターン終了"}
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
                文明状況
              </PanelTitle>
              <div className="side-pad">
                <label className="sub">
                  指令拠点 <b>{home.name}</b>
                </label>
                <div className="resource">
                  <Factory />
                  <span>工業力</span>
                  <strong>{p.i}</strong>
                  <small>I</small>
                </div>
                <div className="resource sci">
                  <Atom />
                  <span>科学力</span>
                  <strong>{p.s}</strong>
                  <small>S</small>
                </div>
                <div className="stat">
                  <span>居住拠点</span>
                  <b>
                    {two(sites.length)} <small>星系</small>
                  </b>
                </div>
                <div className="stat">
                  <span>カルダシェフ指数</span>
                  <b>{K.toFixed(2)}</b>
                </div>
              </div>
            </section>
            <section className="panel">
              <PanelTitle icon={<Flag />} code="OBJECTIVES">
                存続条件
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
          <aside className={"rightcol panel " + (details || pending ? "mobile-open" : "")}>
            <PanelTitle icon={<CrossIcon />} code="INSPECTOR">
              星系情報
            </PanelTitle>
            <div className="inspect">
              <div className="syscode">
                <span>SYS / {String(selection).padStart(3, "0")}</span>
                <span className="badge">{selection === g.command ? "指令拠点" : stages(info)}</span>
              </div>
              <h2>{b.name}</h2>
              <em>{b.en.toUpperCase()} SYSTEM</em>
              <StarPlate home={!selection} type={info.observed || info.survey ? b.type : "?"} />
              <div className="stat">
                <span>スペクトル型</span>
                <b>{info.observed || info.survey ? b.type + " 型" : "未観測"}</b>
              </div>
              <div className="stat">
                <span>指令拠点から</span>
                <b>{distance(home, b).toFixed(2)} ly</b>
              </div>
              <div className="stat">
                <span>開拓状態</span>
                <b>{stages(info)}</b>
              </div>
              <button className="full-button" onClick={() => setModal("星系詳細")}>
                星系詳細 <ChevronRight size={14} />
              </button>
            </div>
          </aside>
        </div>
        <button className="mobile-details" onClick={() => setDetails(!details)}>
          <Menu size={15} />
          星系情報・文明状況
        </button>
        {pending && (
          <div className="target-box">
            <div>
              <strong>{catalog[pending.key].name}</strong>
              <p>{catalog[pending.key].text}</p>
            </div>
            {picker}
            <span>
              {playReason(g, pending, selection) ||
                (!selection && pending.key === "shuttle" ? "太陽系内調査 · +2 I" : pendingVM())}
            </span>
            <button
              className="primary"
              disabled={!!playReason(g, pending, selection)}
              onClick={() => send({ kind: "play", id: pending.id, target: selection })}
            >
              実行
            </button>
            <button onClick={() => setPending(null)}>キャンセル</button>
          </div>
        )}
        <section className="panel deck-panel">
          <div className="deck-head">
            <div className="tabs">
              {ja.tabs.map((t, i) => {
                const I = [Layers, ShoppingBag, Database][i]!;
                return (
                  <button
                    className={tab === i ? "selected" : ""}
                    key={t}
                    onClick={() => {
                      setTab(i);
                      setPending(null);
                    }}
                  >
                    <I size={15} />
                    {t}
                    {i === 0 && <b>{g.hand.length}</b>}
                  </button>
                );
              })}
            </div>
            <span className="zone-totals">
              山札 <b>{two(g.deck.length)}</b> <i /> 捨て札 <b>{two(g.discard.length)}</b>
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
                <span>購入カードは捨て札へ</span>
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
                  <button key={k} disabled={!!buyReason(g, k)} onClick={() => buy(k)}>
                    {catalog[k].name} · {k === "industry" ? "1 I" : "1 S"}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="zone-list">
              {[
                ["山札", g.deck],
                ["捨て札", g.discard],
                ["使用済み", g.played],
                ["永久配置", g.permanent],
                ["航行・予約中", g.transit],
                ["廃棄", g.retired],
              ].map(([n, z]) => (
                <div key={n as string}>
                  <b>
                    {n as string} · {(z as Instance[]).length}
                  </b>
                  <span>
                    {n === "山札"
                      ? entries([...(z as Instance[])].sort((a, b) => a.key.localeCompare(b.key)))
                      : entries(z as Instance[])}
                  </span>
                </div>
              ))}
              <button onClick={() => setModal("技術刷新")}>技術刷新 · 1 S</button>
            </div>
          )}
        </section>
        <div className="log-strip">
          <Radio size={15} />
          <b>通信ログ</b>
          <time>{year(g.history.at(-1)!.year)} CE</time>
          <span>{g.history.at(-1)!.text}</span>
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
                ターンを進める <ArrowRight size={15} />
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
          {modal === "技術図鑑" && (
            <div className="codex">
              {Object.entries(catalog).map(([k, c]) => (
                <article key={k}>
                  <strong>{c.name}</strong>
                  <small>
                    {kinds[c.kind]} · {c.cost.join(" I / ")} S
                  </small>
                  <p>{c.text}</p>
                </article>
              ))}
            </div>
          )}
          {(modal === "文明年表" || modal === "航海結果") && (
            <>
              {g.done && (
                <>
                  <h3>
                    {win(g) ? "勝利 · 文明は地球を越えて存続します" : "期限到達 · 文明の記録"}
                  </h3>
                  <p>
                    {ja.goals.map((s, i) => s + " " + goals(g)[i] + "/" + limits[i]).join(" ｜ ")}
                  </p>
                </>
              )}
              <h3>文明系統樹</h3>
              {g.lineages
                .filter((l) => g.done || !l.id || g.stars[l.home]!.known.civ === l.id)
                .map((l) => (
                  <p key={l.id}>
                    {l.id ? "└ 系統 " + two(l.id) + " · " + g.stars[l.home]!.name : "太陽系文明"}　
                    {year(l.year)} CE
                  </p>
                ))}
              <p>
                最遠到達{" "}
                {Math.max(
                  ...g.stars.filter((s) => s.known.survey).map((s) => distance(g.stars[0]!, s)),
                ).toFixed(2)}{" "}
                ly · K {K.toFixed(2)}
              </p>
              <h3>自立拠点の推移（対数目盛）</h3>
              <div className="growth">
                {g.growth.map((n, i) => (
                  <i key={i} title={String(n)} style={{ height: 8 + Math.log2(n) * 9 }} />
                ))}
              </div>
              <h3>航行・通信予定</h3>
              {g.flights.map((f) => (
                <p key={f.to}>
                  {catalog[f.key].name} → {g.stars[f.to]!.name} · 到着予定 {year(f.arrival)} CE ／
                  報告予定 {year(f.report)} CE
                </p>
              ))}
              {g.queue
                .filter(
                  (e) => (e.from === g.command && e.kind !== "arrival") || e.kind === "transfer",
                )
                .map((e) => (
                  <p key={e.seq}>
                    {year(e.at)} CE · {g.stars[e.to]!.name} · {catalog[e.key].name}
                  </p>
                ))}
              <h3>記録</h3>
              {g.history.toReversed().map((l, i) => (
                <p key={i}>
                  <time>{year(l.year)} CE</time>　{l.text}
                </p>
              ))}
            </>
          )}
          {modal === "星系詳細" && (
            <>
              {picker}
              <h3>
                {b.name} · {stages(info)}
              </h3>
              <p>
                最終受信 {year(b.received)} CE ／ 現地予算 {info.i} I · {info.s} S
              </p>
              <p>
                資源量 {info.observed || info.survey ? b.rich : "未知"} ／ 居住適性{" "}
                {info.observed || info.survey ? (b.habitable ? "適" : "人工居住区が必要") : "未知"}
              </p>
              <p>
                現地生産 {info.industry} I · {info.research} S ／ 建設枠 {info.slots} / 8
              </p>
              <p>
                施設　
                {[
                  info.factory && "軌道工場",
                  info.yard && "自動造船所",
                  info.hab && "居住設備",
                  info.archive && "知識庫",
                  info.rep && "複製網",
                ]
                  .filter(Boolean)
                  .join("・") || "なし"}
              </p>
              <p>
                恒星捕集率 {info.swarm * 100}% ／ 系統 {two(info.civ)}
              </p>
              <button
                disabled={b.id === home.id || !info.hab || !!info.civ}
                onClick={() => {
                  if (send({ kind: "command", target: b.id })) setModal("");
                }}
              >
                指令拠点の移転を送信
              </button>
              <p>
                地球外の居住設備の維持費は毎ターン 1
                I。現地の工業・居住・研究・知識庫がそろうと自立します。
              </p>
              <p>巡航計算は加減速・重力・燃料質量を省略。通信は光速以下で伝播します。</p>
            </>
          )}
          {modal === "発見報告" &&
            g.choices[0] !== undefined &&
            (() => {
              const s = g.stars[g.choices[0]!]!,
                story = stories[s.signal]!;
              return (
                <>
                  <em>{s.name} · 探査報告</em>
                  <h3>{story[0]}</h3>
                  <p>{story[1]}</p>
                  {[
                    "長期観測 · 高等研究",
                    "資材を回収 · 高効率工業",
                    "追加探査 · 恒星間探査船",
                  ].map((v, i) => (
                    <button
                      className="choice"
                      key={v}
                      onClick={() => {
                        send({ kind: "choice", n: i });
                        if (g.choices.length === 1) setModal("");
                      }}
                    >
                      {v}
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </>
              );
            })()}
          {modal === "技術刷新" && (
            <>
              <p>手札から 1 枚を永久に除去。毎ターン 1 回、科学力 1 を消費。</p>
              {g.hand.map((c) => (
                <button
                  key={c.id}
                  disabled={g.retiredThisTurn || p.s < 1}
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
                    notify("手動スロットに保存しました");
                  } catch {
                    notify("保存できません");
                  }
                }}
              >
                <Save />
                手動スロットに保存
              </button>
              <button
                onClick={async () => {
                  try {
                    const raw = await read("manual");
                    if (!raw) throw Error("手動スロットは空です");
                    restore(decode(raw));
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
              >
                <Redo2 />
                手動スロットから復元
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
                JSON を書き出す
              </button>
              <button onClick={() => file.current?.click()}>
                <Database />
                JSON を読み込む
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
                    restore(decode(await f.text()));
                  } catch (err) {
                    notify((err as Error).message);
                  }
                  e.target.value = "";
                }}
              />
              <button onClick={() => setModal("新しい航海")}>
                <Rocket />
                新しい航海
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
                航海を開始
              </button>
            </>
          )}
        </Modal>
      )}
    </>
  );
  function pendingVM() {
    if (!pending) return "";
    const d = distance(home, b);
    if (!d) return "現地で実行";
    if (catalog[pending.key].kind === "ship") {
      const f = flight(d, 0.1);
      return `巡航 0.1 c · 到着 ${year(g.year + f.years)} CE · 船内 ${f.proper.toFixed(1)} 年`;
    }
    return `到着 ${year(g.year + (pending.key === "habitat" ? d / 0.1 : d))} CE · ${pending.key === "charter" ? "自治指令" : "現地 1 I 必要（不足時は保留）"}`;
  }
  function restore(n: State) {
    setSaveBlocked(false);
    setGame(n);
    selectStar(n.command);
    setPending(null);
    setModal("");
    setTab(0);
    notify("航海記録を読み込みました");
  }
}
function CrossIcon() {
  return <Target size={15} />;
}
