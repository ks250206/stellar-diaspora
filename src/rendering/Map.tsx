import { useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Plus,
  Minus,
  RotateCcw,
  Layers,
  Orbit,
  Maximize2,
  Minimize2,
} from "lucide-react";
import type { State } from "../domain/game";
import type { createField } from "./Field";
const dust = Array.from({ length: 470 }, (_, i) => ({
  x: (((Math.sin(i * 53.2) * 4319) % 1) + 1) % 1,
  y: (((Math.cos(i * 47.9) * 1127) % 1) + 1) % 1,
  r: i % 13 === 0 ? 1 : 0.55,
}));
export function Galaxy({
  g,
  selected,
  onSelect,
}: {
  g: State;
  selected: number;
  onSelect: (id: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    field = useRef<ReturnType<typeof createField> | null>(null);
  const [[w, h], size] = useState([800, 360]);
  const [zoom, setZoom] = useState(1),
    [ang, setAngle] = useState(-0.15),
    [tilt, setTilt] = useState(0.42),
    [[px, py], pan] = useState([0, 0]),
    [flat, setFlat] = useState(false),
    [web, setWebGL] = useState(false),
    [large, setExpanded] = useState(false);
  const drag = useRef<{ x: number; y: number; shift: boolean } | null>(null);
  useEffect(() => {
    const o = new ResizeObserver((es) => {
      const r = es[0]!.contentRect;
      size([r.width, r.height]);
    });
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const coords = g.stars.map((s) => s.xyz.join(",")).join(",");
  useEffect(() => {
    let live = true;
    if (!flat && canvas.current)
      import("./Field")
        .then((m) => {
          if (!live || !canvas.current) return;
          try {
            field.current = m.createField(
              canvas.current,
              new Float32Array(coords.split(",").map(Number)),
            );
            setWebGL(true);
          } catch {
            setFlat(true);
          }
        })
        .catch(() => setFlat(true));
    return () => {
      live = false;
      field.current?.dispose();
      field.current = null;
      setWebGL(false);
    };
  }, [flat, coords]);
  const scale = Math.min(w / 28, h / 20) * zoom,
    t = flat ? 0 : tilt;
  useEffect(() => {
    field.current?.draw(w, h, scale, ang, t, px, py);
  }, [w, h, scale, ang, t, px, py, web]);
  const reset = () => {
    setAngle(-0.15);
    setTilt(0.42);
    setZoom(1);
    pan([0, 0]);
  };
  const points = g.stars.map((s) => {
    const [x, y, z] = s.xyz;
    return [
      w / 2 + px + scale * (x * Math.cos(ang) - y * Math.sin(ang)),
      h / 2 +
        py -
        scale * ((x * Math.sin(ang) + y * Math.cos(ang)) * Math.cos(t) - z * Math.sin(t)),
    ] as const;
  });
  const ox = w / 2 + px,
    oy = h / 2 + py;
  return (
    <section className={"map-panel panel " + (large ? "expanded" : "")}>
      <div className="panel-title">
        <span>
          <Orbit size={16} /> 恒星地図
        </span>
        <em>STELLAR MAP</em>
        <button
          className="icon last"
          aria-label="星図の拡大表示切替"
          onClick={() => setExpanded(!large)}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div
        className="map"
        ref={box}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button,g[role]")) return;
          drag.current = { x: e.clientX, y: e.clientY, shift: e.shiftKey || e.button === 2 };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x,
            dy = e.clientY - drag.current.y;
          if (drag.current.shift) pan(([x, y]) => [x + dx, y + dy]);
          else {
            setAngle((a) => a + dx * 0.006);
            setTilt((a) => Math.max(-1.4, Math.min(1.4, a + dy * 0.005)));
          }
          drag.current.x = e.clientX;
          drag.current.y = e.clientY;
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvas} hidden={flat} aria-hidden="true" />
        <svg className="chart" viewBox={`0 0 ${w} ${h}`} aria-label="近傍星図">
          <defs>
            <radialGradient id="sun">
              <stop stopColor="#ffe6a6" />
              <stop offset=".19" stopColor="#ffba5c" stopOpacity=".8" />
              <stop offset=".45" stopColor="#e88d44" stopOpacity=".19" />
              <stop offset="1" stopColor="#efa44b" stopOpacity="0" />
            </radialGradient>
            <pattern id="grid" width="38" height="38" patternUnits="userSpaceOnUse">
              <path d="M38 0H0V38" fill="none" stroke="#829ba5" strokeOpacity=".07" />
            </pattern>
          </defs>
          <rect width={w} height={h} fill="url(#grid)" />
          {dust.map((s, i) => (
            <circle
              key={i}
              cx={s.x * w}
              cy={s.y * h}
              r={s.r}
              fill="#b1c7cc"
              opacity={0.2 + (i % 4) * 0.15}
            />
          ))}
          <g
            transform={`translate(${ox} ${oy}) rotate(${(-ang * 180) / Math.PI - 20})`}
            fill="none"
            stroke="#728385"
            strokeWidth=".75"
          >
            {[3, 6, 9, 12, 18, 24, 32].map((r, i) => (
              <ellipse
                key={r}
                rx={scale * r}
                ry={scale * r * 0.55}
                strokeOpacity={i === 2 ? 0.45 : 0.22}
                strokeDasharray={i % 2 ? "2 5" : undefined}
              />
            ))}
            <path d={`M${-w} 0H${w}M0 ${-h}V${h}`} strokeDasharray="2 7" opacity=".4" />
          </g>
          {g.flights.map((f) => {
            const a = points[f.from]!,
              b = points[f.to]!,
              outbound = g.year < f.arrival;
            const ratio = Math.min(
              1,
              Math.max(
                0,
                outbound
                  ? (g.year - f.departure) / (f.arrival - f.departure)
                  : 1 - (g.year - f.arrival) / (f.report - f.arrival),
              ),
            );
            return (
              <g key={f.to}>
                <line
                  x1={a[0]}
                  y1={a[1]}
                  x2={b[0]}
                  y2={b[1]}
                  stroke="#a4d8c7"
                  strokeDasharray={outbound ? undefined : "3 4"}
                />
                <circle
                  cx={a[0] + (b[0] - a[0]) * ratio}
                  cy={a[1] + (b[1] - a[1]) * ratio}
                  r="3"
                  fill="#b4e2ce"
                >
                  <title>{outbound ? "航行中" : "報告待ち"}</title>
                </circle>
              </g>
            );
          })}
          {points.map(([x, y], id) => {
            if (x < 2 || x > w - 2 || y < 2 || y > h - 2) return null;
            const sol = !id,
              s = g.stars[id]!,
              color = id === g.command ? "#ffc77b" : s.known.hab ? "#87d2b7" : "#b4cbd6",
              sel = id === selected;
            return (
              <g
                key={id}
                role="button"
                tabIndex={id < 11 || sel ? 0 : -1}
                aria-label={s.name}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onSelect(id);
                }}
                onClick={() => onSelect(id)}
                style={{ cursor: "pointer" }}
              >
                <circle cx={x} cy={y} r={sol ? 40 : 13} fill="url(#sun)" opacity={sol ? 1 : 0.09} />
                {sol && (
                  <>
                    <path d={`M${x - 18} ${y}h36M${x} ${y - 18}v36`} stroke={color} opacity=".65" />
                    <circle
                      cx={x}
                      cy={y}
                      r="16"
                      fill="none"
                      stroke={color}
                      strokeWidth=".75"
                      strokeDasharray="2 4"
                    />
                  </>
                )}
                {sel && (
                  <path
                    d={`M${x - 20} ${y - 13}v-7h7m26 0h7v7m0 26v7h-7m-26 0h-7v-7`}
                    stroke={color}
                    fill="none"
                  />
                )}
                <circle cx={x} cy={y} r={sol ? 4.2 : id < 11 ? 2.4 : 1.5} fill={color} />
                <circle cx={x} cy={y} r="12" fill="transparent" />
                {(sel || id < 11 || s.known.hab) && (
                  <text
                    x={x + (sol ? 18 : 7)}
                    y={y + (sol ? 19 : -7)}
                    fill={color}
                    fontSize={sol ? 12 : 10}
                    fontFamily="Geist Mono Variable,monospace"
                    paintOrder="stroke"
                    stroke="#101519"
                    strokeWidth="3"
                  >
                    {s.en.toUpperCase()}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        <div className="map-caption">
          <i /> {flat ? "2D" : "3D"} · NEAR-STAR FIELD
        </div>
        <div className="map-tools">
          {[
            [Plus, "拡大", () => setZoom(Math.min(3, zoom * 1.25))],
            [Minus, "縮小", () => setZoom(Math.max(0.15, zoom / 1.25))],
            [RotateCcw, "回転", () => setAngle(ang + 0.3)],
            [Crosshair, "位置をリセット", reset],
            [Layers, "2D / 3D 切替", () => setFlat(!flat)],
          ].map(([Icon, label, fn]) => {
            const I = Icon as typeof Plus;
            return (
              <button
                key={String(label)}
                title={String(label)}
                aria-label={String(label)}
                onClick={fn as () => void}
              >
                <I size={15} />
              </button>
            );
          })}
        </div>
        <div className="ruler">
          <b style={{ width: scale * 2 }} />2 LY
        </div>
      </div>
      <div className="map-foot">
        <span>
          <i className="dot amber" />
          指令拠点
        </span>
        <span>
          <i className="dot green" />
          入植済み
        </span>
        <span>
          <i className="dot" />
          未探査
        </span>
        <small>ドラッグで回転 · Shift で移動</small>
      </div>
    </section>
  );
}
