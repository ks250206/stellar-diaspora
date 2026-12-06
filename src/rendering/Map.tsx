import { useEffect, useMemo, useRef, useState } from "react";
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
import type { GameState } from "../domain/types.ts";
import { ja } from "../content/ja.ts";
import type { createField } from "./Field.ts";
import { pickStar, projectStars, renderStarField } from "./StarCanvas.ts";

function LegendSymbol({
  kind,
}: {
  kind: "command" | "indep" | "outpost" | "survey" | "obs" | "unknown";
}) {
  return (
    <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
      {kind === "command" && (
        <g stroke="#ffc77b" fill="none" strokeWidth="1.2">
          <path d="M-6 0h12M0 -6v12" />
          <circle r="4.2" strokeDasharray="1.5 1.5" />
        </g>
      )}
      {kind === "indep" && (
        <g stroke="#87d2b7" fill="#87d2b7" strokeWidth="1.2">
          <polygon points="0,-5 4.3,-2.5 4.3,2.5 0,5 -4.3,2.5 -4.3,-2.5" fill="none" />
          <circle r="1.6" />
        </g>
      )}
      {kind === "outpost" && (
        <g stroke="#a6d4c2" fill="#a6d4c2" strokeWidth="1.2">
          <rect x="-4" y="-4" width="8" height="8" fill="none" />
          <circle r="1.4" />
        </g>
      )}
      {kind === "survey" && (
        <polygon points="0,-5 5,0 0,5 -5,0" stroke="#c7d8e0" fill="none" strokeWidth="1.2" />
      )}
      {kind === "obs" && (
        <g stroke="#8ea4b0" fill="#8ea4b0" strokeWidth="1.1">
          <circle r="4.4" fill="none" strokeDasharray="2 1.8" />
          <circle r="1.3" />
        </g>
      )}
      {kind === "unknown" && <circle r="2.2" fill="#8ea4b0" />}
    </svg>
  );
}

export function Galaxy({
  g,
  selected,
  onSelect,
}: {
  g: GameState;
  selected: number;
  onSelect: (id: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const webglCanvas = useRef<HTMLCanvasElement>(null);
  const overlayCanvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<ReturnType<typeof createField> | null>(null);
  const [[w, h], size] = useState([800, 360]);
  const [zoom, setZoom] = useState(1);
  const [ang, setAngle] = useState(-0.15);
  const [tilt, setTilt] = useState(0.42);
  const [[px, py], pan] = useState([0, 0]);
  const [flat, setFlat] = useState(false);
  const [web, setWebGL] = useState(false);
  const [large, setExpanded] = useState(false);
  const drag = useRef<{
    x: number;
    y: number;
    sx: number;
    sy: number;
    shift: boolean;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const o = new ResizeObserver((es) => {
      const r = es[0]!.contentRect;
      size([r.width, r.height]);
    });
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);

  const coords = useMemo(() => g.stars.map((s) => s.xyz.join(",")).join(","), [g.stars]);

  useEffect(() => {
    let live = true;
    if (!flat && webglCanvas.current) {
      import("./Field")
        .then((m) => {
          if (!live || !webglCanvas.current) return;
          try {
            field.current = m.createField(
              webglCanvas.current,
              new Float32Array(coords.split(",").map(Number)),
            );
            setWebGL(true);
          } catch {
            setFlat(true);
          }
        })
        .catch(() => setFlat(true));
    }
    return () => {
      live = false;
      field.current?.dispose();
      field.current = null;
      setWebGL(false);
    };
  }, [flat, coords]);

  const scale = Math.min(w / 28, h / 20) * zoom;
  const t = flat ? 0 : tilt;

  const points = useMemo(
    () => projectStars(g.stars, w, h, scale, ang, t, px, py),
    [g.stars, w, h, scale, ang, t, px, py],
  );

  useEffect(() => {
    field.current?.draw(w, h, scale, ang, t, px, py);
  }, [w, h, scale, ang, t, px, py, web]);

  useEffect(() => {
    if (!overlayCanvas.current) return;
    renderStarField(overlayCanvas.current, g, points, selected, w, h, scale, ang, px, py, flat);
  }, [g, points, selected, w, h, scale, ang, px, py, flat]);

  const reset = () => {
    setAngle(-0.15);
    setTilt(0.42);
    setZoom(1);
    pan([0, 0]);
  };

  return (
    <section className={"map-panel panel " + (large ? "expanded" : "")}>
      <div className="panel-title">
        <span>
          <Orbit size={16} /> {ja.status.mapTitle}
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
        tabIndex={0}
        role="application"
        aria-label="近傍星図（矢印キーで星系を切替、+/-で拡大縮小）"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            onSelect((selected + 1) % g.stars.length);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            onSelect((selected - 1 + g.stars.length) % g.stars.length);
          } else if (e.key === "+" || e.key === "=") {
            setZoom((z) => Math.min(3, z * 1.25));
          } else if (e.key === "-") {
            setZoom((z) => Math.max(0.15, z / 1.25));
          } else if (e.key === "0") {
            reset();
          }
        }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            sx: e.clientX,
            sy: e.clientY,
            shift: e.shiftKey || e.button === 2,
            moved: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x;
          const dy = e.clientY - drag.current.y;
          if (Math.hypot(e.clientX - drag.current.sx, e.clientY - drag.current.sy) > 5) {
            drag.current.moved = true;
          }
          if (drag.current.shift) pan(([x, y]) => [x + dx, y + dy]);
          else {
            setAngle((a) => a + dx * 0.006);
            setTilt((a) => Math.max(-1.4, Math.min(1.4, a + dy * 0.005)));
          }
          drag.current.x = e.clientX;
          drag.current.y = e.clientY;
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved && box.current) {
            const rect = box.current.getBoundingClientRect();
            const hit = pickStar(points, e.clientX - rect.left, e.clientY - rect.top);
            if (hit !== null) onSelect(hit);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={webglCanvas} hidden={flat} aria-hidden="true" />
        <canvas ref={overlayCanvas} className="chart" aria-hidden="true" />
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
          <LegendSymbol kind="command" />
          {ja.mapLegend.command}
        </span>
        <span>
          <LegendSymbol kind="indep" />
          {ja.mapLegend.selfSustaining}
        </span>
        <span>
          <LegendSymbol kind="outpost" />
          {ja.mapLegend.outpost}
        </span>
        <span>
          <LegendSymbol kind="survey" />
          {ja.mapLegend.surveyed}
        </span>
        <span>
          <LegendSymbol kind="obs" />
          {ja.mapLegend.observed}
        </span>
        <span>
          <LegendSymbol kind="unknown" />
          {ja.mapLegend.unknown}
        </span>
        <small>{ja.mapLegend.hint}</small>
      </div>
    </section>
  );
}
