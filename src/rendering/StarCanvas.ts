import type { GameState, Star } from "../domain/types.ts";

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
  let bestD2 = 16 * 16;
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

function isKnownIndependent(s: Star): boolean {
  const p = s.known;
  return p.hab && p.archive && p.industry >= 1 && p.research >= 1 && !p.stagnant;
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

  // Background star dust (drawn in 2D batch, zero DOM nodes)
  for (const d of DUST) {
    ctx.fillStyle = `rgba(177, 199, 204, ${d.a})`;
    ctx.beginPath();
    ctx.arc(d.x * w, d.y * h, d.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Concentric light-year reference ellipses around Sol/origin
  const ox = w / 2 + px;
  const oy = h / 2 + py;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(-ang - (20 * Math.PI) / 180);
  const ryRatio = flat ? 1 : 0.55;
  const radii = [3, 6, 9, 12, 18, 24, 32];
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

  // Flight routes (solid outbound) and communication links (dashed returning)
  for (const f of g.flights) {
    const a = points[f.from];
    const b = points[f.to];
    if (!a || !b) continue;
    const outbound = g.year < f.arrival;
    const denom = outbound
      ? Math.max(0.001, f.arrival - f.departure)
      : Math.max(0.001, f.report - f.arrival);
    const rawRatio = outbound ? (g.year - f.departure) / denom : 1 - (g.year - f.arrival) / denom;
    const ratio = Math.min(1, Math.max(0, rawRatio));

    ctx.save();
    ctx.strokeStyle = outbound ? "rgba(164, 216, 199, 0.78)" : "rgba(155, 196, 216, 0.7)";
    ctx.lineWidth = f.beta >= 0.5 ? 1.5 : 1;
    ctx.setLineDash(outbound ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const mx = a.x + (b.x - a.x) * ratio;
    const my = a.y + (b.y - a.y) * ratio;
    ctx.fillStyle = outbound ? "#b4e2ce" : "#9bc4d8";
    if (outbound && f.beta >= 0.2) {
      // Triangular chevron for high-speed propulsion (0.2c / 0.5c)
      const heading = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.translate(mx, my);
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-3.5, -3);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-3.5, 3);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Stars with color-independent state symbols
  ctx.font = '10px "Geist Mono Variable", monospace';
  ctx.textBaseline = "middle";

  for (const pt of points) {
    if (pt.x < -20 || pt.x > w + 20 || pt.y < -20 || pt.y > h + 20) continue;
    const s = pt.star;
    const info = s.known;
    const isSol = s.id === 0;
    const isCommand = s.id === g.command;
    const isSelected = s.id === selected;
    const indep = isKnownIndependent(s);
    const color = isCommand
      ? "#ffc77b"
      : info.stagnant
        ? "#e38b6d"
        : indep
          ? info.civ === 0
            ? "#87d2b7"
            : info.civ === 1
              ? "#9cc4e8"
              : "#d6b2e8"
          : info.hab
            ? "#a6d4c2"
            : info.survey
              ? "#c7d8e0"
              : "#8ea4b0";

    // Soft glow for Sol or settled stars
    if (isSol || info.hab) {
      const gr = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, isSol ? 36 : 14);
      gr.addColorStop(0, isSol ? "rgba(255, 210, 128, 0.55)" : "rgba(135, 210, 183, 0.22)");
      gr.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSol ? 36 : 14, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.15;

    // Command reticle
    if (isCommand) {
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

    // Distinct shape by stage (color-independent accessibility)
    if (indep) {
      // Self-sustaining: Hexagon
      drawPolygon(ctx, pt.x, pt.y, isSol ? 6.5 : 5.5, 6, -Math.PI / 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      // Lineage marker pips around hexagon for branched civs
      if (info.civ > 0) {
        drawPolygon(ctx, pt.x, pt.y, 8.5, 6, -Math.PI / 6);
        ctx.setLineDash([2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (info.hab) {
      // Outpost: Square (+ diagonal slash if stagnant)
      const r = 4.5;
      ctx.strokeRect(pt.x - r, pt.y - r, r * 2, r * 2);
      if (info.stagnant) {
        ctx.beginPath();
        ctx.moveTo(pt.x - r - 1, pt.y + r + 1);
        ctx.lineTo(pt.x + r + 1, pt.y - r - 1);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (info.survey) {
      // Surveyed: Diamond
      drawPolygon(ctx, pt.x, pt.y, 4.5, 4, 0);
      ctx.stroke();
    } else if (info.observed) {
      // Observed: Dashed circle + center dot
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Unknown: simple dot
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, s.id < 11 ? 2.3 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dyson swarm indicator halo
    if (info.swarm > 0) {
      ctx.strokeStyle = "#edb577";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 10.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, info.swarm));
      ctx.stroke();
    }

    // Selection corner brackets
    if (isSelected) {
      ctx.strokeStyle = "#f4bd7c";
      ctx.lineWidth = 1.25;
      const b = 15;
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

    // Label for Sol, nearby fixed stars, settled stars, or selected star
    if (isSelected || s.id < 11 || info.hab || info.survey) {
      const label = s.en.toUpperCase();
      ctx.font = isSol
        ? '600 11px "Geist Mono Variable", monospace'
        : '10px "Geist Mono Variable", monospace';
      const lx = pt.x + (isSol ? 18 : 9);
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
