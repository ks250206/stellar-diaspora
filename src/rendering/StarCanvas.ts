import type { GameState, Star } from "../domain/types.ts";
import { selectVisibleMegastructures } from "../application/selectors.ts";

export interface ProjectedStar {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly star: Star;
}

const DUST = Array.from({ length: 320 }, (_, i) => ({
  x: (((Math.sin(i * 53.2) * 4319) % 1) + 1) % 1,
  y: (((Math.cos(i * 47.9) * 1127) % 1) + 1) % 1,
  r: i % 13 === 0 ? 1.05 : 0.55,
  a: 0.16 + (i % 4) * 0.12,
}));

export function projectStars(
  stars: readonly Star[],
  w: number,
  h: number,
  scale: number,
  ang: number,
  tilt: number,
  px: number,
  py: number,
): ProjectedStar[] {
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const cx = w / 2 + px;
  const cy = h / 2 + py;
  return stars.map((star) => {
    const [x, y, z] = star.xyz;
    return {
      id: star.id,
      x: cx + scale * (x * cosA - y * sinA),
      y: cy - scale * ((x * sinA + y * cosA) * cosT - z * sinT),
      star,
    };
  });
}

export function pickStar(points: readonly ProjectedStar[], mx: number, my: number): number | null {
  let best: number | null = null;
  let bestD2 = 17 * 17;
  for (const p of points) {
    const dx = p.x - mx;
    const dy = p.y - my;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = p.id;
    }
  }
  return best;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  sides: number,
  rotation = 0,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i * Math.PI * 2) / sides;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function renderStarField(
  canvas: HTMLCanvasElement,
  g: GameState,
  points: readonly ProjectedStar[],
  selected: number,
  w: number,
  h: number,
  scale: number,
  ang: number,
  px: number,
  py: number,
  flat: boolean,
) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const tw = Math.max(1, Math.round(w * dpr));
  const th = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Subtle coordinate grid
  ctx.strokeStyle = "rgba(130, 155, 165, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 0; gx < w; gx += 38) {
    ctx.moveTo(gx + 0.5, 0);
    ctx.lineTo(gx + 0.5, h);
  }
  for (let gy = 0; gy < h; gy += 38) {
    ctx.moveTo(0, gy + 0.5);
    ctx.lineTo(w, gy + 0.5);
  }
  ctx.stroke();

  // Background star dust
  for (const d of DUST) {
    ctx.fillStyle = `rgba(177, 199, 204, ${d.a})`;
    ctx.beginPath();
    ctx.arc(d.x * w, d.y * h, d.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Concentric light-year reference ellipses around Sol
  const ox = w / 2 + px;
  const oy = h / 2 + py;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(-ang - (20 * Math.PI) / 180);
  const ryRatio = flat ? 1 : 0.55;
  const radii = [4, 8, 12, 18, 26, 36];
  radii.forEach((r, i) => {
    ctx.strokeStyle = i === 2 ? "rgba(114, 131, 133, 0.42)" : "rgba(114, 131, 133, 0.2)";
    ctx.lineWidth = 0.75;
    ctx.setLineDash(i % 2 ? [2, 5] : []);
    ctx.beginPath();
    ctx.ellipse(0, 0, scale * r, scale * r * ryRatio, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.strokeStyle = "rgba(114, 131, 133, 0.35)";
  ctx.setLineDash([2, 7]);
  ctx.beginPath();
  ctx.moveTo(-w, 0);
  ctx.lineTo(w, 0);
  ctx.moveTo(0, -h);
  ctx.lineTo(0, h);
  ctx.stroke();
  ctx.restore();

  // Active expeditions (solid outbound, dashed returning light-speed report)
  for (const exp of g.expeditions) {
    if (exp.reported) continue;
    const a = points[exp.from];
    const b = points[exp.to];
    if (!a || !b) continue;
    const outbound = g.year < exp.arrival;
    const denom = outbound
      ? Math.max(0.001, exp.arrival - exp.departure)
      : Math.max(0.001, exp.report - exp.arrival);
    const rawRatio = outbound
      ? (g.year - exp.departure) / denom
      : 1 - (g.year - exp.arrival) / denom;
    const ratio = Math.min(1, Math.max(0, rawRatio));

    ctx.save();
    ctx.strokeStyle = outbound
      ? exp.risky
        ? "rgba(237, 181, 119, 0.85)"
        : "rgba(164, 216, 199, 0.82)"
      : "rgba(155, 196, 216, 0.72)";
    ctx.lineWidth = exp.beta >= 0.35 ? 1.6 : 1.1;
    ctx.setLineDash(outbound ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const mx = a.x + (b.x - a.x) * ratio;
    const my = a.y + (b.y - a.y) * ratio;
    ctx.fillStyle = outbound ? (exp.risky ? "#f0ba7e" : "#b4e2ce") : "#9bc4d8";
    if (outbound) {
      const heading = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.translate(mx, my);
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(5.5, 0);
      ctx.lineTo(-3.5, -3.2);
      ctx.lineTo(-1.8, 0);
      ctx.lineTo(-3.5, 3.2);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Show hidden evolution transmission rays only in post-game chronicle mode (never leak before receipt)
  if (g.done) {
    for (const ev of g.queue) {
      if (ev.kind !== "evolution" || ev.fromStar === undefined) continue;
      const a = points[ev.fromStar];
      const b = points[0];
      if (!a || !b) continue;
      ctx.save();
      ctx.strokeStyle = "rgba(214, 178, 232, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  const megaByStar = new Map<number, number>();
  for (const m of selectVisibleMegastructures(g)) {
    const prev = megaByStar.get(m.starId) ?? 0;
    if (m.progress > prev) megaByStar.set(m.starId, m.progress);
  }

  ctx.textBaseline = "middle";

  for (const pt of points) {
    if (pt.x < -24 || pt.x > w + 24 || pt.y < -24 || pt.y > h + 24) continue;
    const s = pt.star;
    const isSol = s.id === 0;
    const isSelected = s.id === selected;
    const featuredIdx = g.featuredTargets.indexOf(s.id);
    const isFeatured = featuredIdx >= 0;
    const color = isSol
      ? "#ffc77b"
      : s.status === "evolved"
        ? "#d6b2e8"
        : s.status === "settled"
          ? "#87d2b7"
          : s.status === "surveyed"
            ? "#c7d8e0"
            : isFeatured
              ? "#edb577"
              : "#8ea4b0";

    if (isSol || s.status === "settled" || s.status === "evolved") {
      const gr = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, isSol ? 36 : 15);
      gr.addColorStop(
        0,
        isSol
          ? "rgba(255, 210, 128, 0.55)"
          : s.status === "evolved"
            ? "rgba(214, 178, 232, 0.28)"
            : "rgba(135, 210, 183, 0.24)",
      );
      gr.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSol ? 36 : 15, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.2;

    if (isSol) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(pt.x - 16, pt.y);
      ctx.lineTo(pt.x + 16, pt.y);
      ctx.moveTo(pt.x, pt.y - 16);
      ctx.lineTo(pt.x, pt.y + 16);
      ctx.stroke();
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Color-independent stage symbols
    if (s.status === "evolved") {
      drawPolygon(ctx, pt.x, pt.y, 5.8, 6, -Math.PI / 6);
      ctx.stroke();
      ctx.setLineDash([2, 2]);
      drawPolygon(ctx, pt.x, pt.y, 9, 6, -Math.PI / 6);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.status === "settled") {
      drawPolygon(ctx, pt.x, pt.y, isSol ? 6.5 : 5.5, 6, -Math.PI / 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.status === "surveyed") {
      drawPolygon(ctx, pt.x, pt.y, 4.8, 4, 0);
      ctx.stroke();
    } else if (s.scanLevel >= 1) {
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isFeatured ? 2.8 : s.id < 11 ? 2.3 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Featured target tactical halo
    if (isFeatured) {
      ctx.save();
      ctx.strokeStyle = "rgba(237, 181, 119, 0.72)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Megastructure progress arc
    const megaProg = megaByStar.get(s.id);
    if (megaProg !== undefined) {
      ctx.strokeStyle = "#edb577";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 12.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, megaProg));
      ctx.stroke();
    }

    // Selection corner brackets
    if (isSelected) {
      ctx.strokeStyle = "#f4bd7c";
      ctx.lineWidth = 1.3;
      const b = 15.5;
      const c = 5;
      ctx.beginPath();
      ctx.moveTo(pt.x - b, pt.y - b + c);
      ctx.lineTo(pt.x - b, pt.y - b);
      ctx.lineTo(pt.x - b + c, pt.y - b);

      ctx.moveTo(pt.x + b - c, pt.y - b);
      ctx.lineTo(pt.x + b, pt.y - b);
      ctx.lineTo(pt.x + b, pt.y - b + c);

      ctx.moveTo(pt.x + b, pt.y + b - c);
      ctx.lineTo(pt.x + b, pt.y + b);
      ctx.lineTo(pt.x + b - c, pt.y + b);

      ctx.moveTo(pt.x - b + c, pt.y + b);
      ctx.lineTo(pt.x - b, pt.y + b);
      ctx.lineTo(pt.x - b, pt.y + b - c);
      ctx.stroke();
    }

    // Labels for Sol, featured targets, settled/evolved/surveyed stars, nearby fixed stars, or selection
    if (isSelected || isFeatured || s.id < 11 || s.status !== "unexplored") {
      const prefix = isFeatured ? `[${featuredIdx + 1}] ` : "";
      const label = prefix + s.en.toUpperCase();
      ctx.font = isSol
        ? '600 11px "Geist Mono Variable", monospace'
        : '10px "Geist Mono Variable", monospace';
      const lx = pt.x + (isSol ? 18 : 10);
      const ly = pt.y + (isSol ? 16 : -8);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#101519";
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = color;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  }

  ctx.restore();
}
