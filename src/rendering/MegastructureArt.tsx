import type { MegastructureId } from "../domain/types.ts";

export function MegastructurePlate({
  id,
  progress,
  starType,
}: {
  id: MegastructureId;
  progress: number;
  starType: string;
}) {
  const pct = Math.round(progress * 100);
  if (id === "dyson_swarm") {
    const rings = progress >= 1 ? 5 : progress >= 0.5 ? 4 : progress >= 0.1 ? 3 : 2;
    return (
      <svg
        className="mega-plate"
        viewBox="0 0 260 110"
        aria-label={`ダイソンスウォーム ${pct}%`}
        fill="none"
      >
        <path d="M10 55h240M130 8v94" stroke="#303437" strokeWidth="0.7" strokeDasharray="2 4" />
        <circle
          cx="130"
          cy="55"
          r="18"
          fill="#edb577"
          fillOpacity={0.22 + progress * 0.45}
          stroke="#edb577"
          strokeWidth="1.2"
        />
        <circle cx="130" cy="55" r="10" fill="#f7d39c" fillOpacity="0.7" />
        {Array.from({ length: rings }, (_, i) => {
          const rx = 30 + i * 16;
          const ry = 10 + i * 5.5;
          return (
            <g key={i} transform={`rotate(${-22 + i * 14} 130 55)`}>
              <ellipse
                cx="130"
                cy="55"
                rx={rx}
                ry={ry}
                stroke="#edb577"
                strokeOpacity={0.55 + i * 0.08}
                strokeWidth="1.1"
              />
              {Array.from({ length: 6 + i * 3 }, (_, j) => {
                const a = (j * Math.PI * 2) / (6 + i * 3);
                return (
                  <rect
                    key={j}
                    x={130 + Math.cos(a) * rx - 1.5}
                    y={55 + Math.sin(a) * ry - 1.5}
                    width="3"
                    height="3"
                    fill="#f4c78d"
                  />
                );
              })}
            </g>
          );
        })}
        <text x="12" y="18" fill="#9ea3a6" fontSize="8" fontFamily="Geist Mono Variable, monospace">
          SPEC {starType} · DYSON SWARM
        </text>
        <text x="12" y="98" fill="#edb577" fontSize="9" fontFamily="Geist Mono Variable, monospace">
          CAPTURE {pct}%
        </text>
      </svg>
    );
  }

  if (id === "oneill") {
    return (
      <svg
        className="mega-plate"
        viewBox="0 0 260 110"
        aria-label={`オニールシリンダー ${pct}%`}
        fill="none"
        stroke="#9bc4b3"
      >
        <path d="M12 55h236" stroke="#303437" strokeWidth="0.7" strokeDasharray="2 4" />
        <g transform="translate(130 55) rotate(-14)">
          <ellipse cx="-52" cy="0" rx="12" ry="24" strokeWidth="1.2" />
          <ellipse cx="52" cy="0" rx="12" ry="24" strokeWidth="1.2" />
          <path d="M-52 -24H52M-52 24H52" strokeWidth="1.2" />
          <path d="M-52 -12H52M-52 0H52M-52 12H52" strokeOpacity="0.45" strokeWidth="0.8" />
          {Array.from({ length: 7 }, (_, i) => (
            <path
              key={i}
              d={`M${-36 + i * 12} -24a12 24 0 0 1 0 48`}
              strokeOpacity="0.45"
              strokeWidth="0.75"
            />
          ))}
          <path d="M52 -24l24 -12v20l-24 4M52 24l24 12v-20l-24 -4" strokeOpacity="0.65" />
        </g>
        <text
          x="12"
          y="18"
          fill="#9ea3a6"
          stroke="none"
          fontSize="8"
          fontFamily="Geist Mono Variable, monospace"
        >
          O’NEILL CYLINDER
        </text>
        <text
          x="12"
          y="98"
          fill="#9bc4b3"
          stroke="none"
          fontSize="9"
          fontFamily="Geist Mono Variable, monospace"
        >
          HABITAT {pct}%
        </text>
      </svg>
    );
  }

  if (id === "replicator_net") {
    const nodes = [
      [130, 55],
      [78, 36],
      [182, 34],
      [88, 78],
      [176, 76],
      [44, 58],
      [216, 56],
    ] as const;
    return (
      <svg
        className="mega-plate"
        viewBox="0 0 260 110"
        aria-label={`自己複製探査網 ${pct}%`}
        fill="none"
        stroke="#a6c8b5"
      >
        {nodes.slice(1).map(([x, y], i) => (
          <line key={i} x1="130" y1="55" x2={x} y2={y} strokeOpacity="0.5" strokeDasharray="3 3" />
        ))}
        {nodes.map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <polygon
              points="0,-6 5.2,-3 5.2,3 0,6 -5.2,3 -5.2,-3"
              fill="#17221d"
              strokeWidth="1.1"
            />
            <circle r="1.8" fill="#a6c8b5" stroke="none" />
          </g>
        ))}
        <text
          x="12"
          y="18"
          fill="#9ea3a6"
          stroke="none"
          fontSize="8"
          fontFamily="Geist Mono Variable, monospace"
        >
          VON NEUMANN MESH
        </text>
        <text
          x="12"
          y="98"
          fill="#a6c8b5"
          stroke="none"
          fontSize="9"
          fontFamily="Geist Mono Variable, monospace"
        >
          NETWORK {pct}%
        </text>
      </svg>
    );
  }

  if (id === "interferometer") {
    return (
      <svg
        className="mega-plate"
        viewBox="0 0 260 110"
        aria-label={`恒星間干渉望遠鏡 ${pct}%`}
        fill="none"
        stroke="#9bc4d8"
      >
        <path d="M34 55H226" strokeWidth="1" strokeDasharray="3 4" strokeOpacity="0.6" />
        <ellipse cx="130" cy="55" rx="96" ry="26" strokeOpacity="0.45" />
        <ellipse cx="130" cy="55" rx="64" ry="18" strokeOpacity="0.65" strokeDasharray="2 3" />
        {[34, 130, 226].map((x) => (
          <g key={x} transform={`translate(${x} 55)`}>
            <path d="M-8 -12C-2 -4 2 -4 8 -12M0 -8V12M-7 12H7" strokeWidth="1.2" />
            <circle cy="-13" r="2" fill="#9bc4d8" stroke="none" />
          </g>
        ))}
        <text
          x="12"
          y="18"
          fill="#9ea3a6"
          stroke="none"
          fontSize="8"
          fontFamily="Geist Mono Variable, monospace"
        >
          LONG-BASELINE ARRAY
        </text>
        <text
          x="12"
          y="98"
          fill="#9bc4d8"
          stroke="none"
          fontSize="9"
          fontFamily="Geist Mono Variable, monospace"
        >
          SYNCHRONIZED {pct}%
        </text>
      </svg>
    );
  }

  if (id === "matrioshka") {
    return (
      <svg
        className="mega-plate"
        viewBox="0 0 260 110"
        aria-label={`マトリョーシカブレイン ${pct}%`}
        fill="none"
        stroke="#d6b2e8"
      >
        <circle cx="130" cy="55" r="8" fill="#f7d39c" stroke="none" />
        {[16, 26, 36, 46].map((r, i) => (
          <circle
            key={r}
            cx="130"
            cy="55"
            r={r}
            strokeWidth={1.1}
            strokeOpacity={0.85 - i * 0.14}
            strokeDasharray={i % 2 ? "5 3" : "12 3"}
          />
        ))}
        <text
          x="12"
          y="18"
          fill="#9ea3a6"
          stroke="none"
          fontSize="8"
          fontFamily="Geist Mono Variable, monospace"
        >
          MATRIOSHKA BRAIN
        </text>
        <text
          x="12"
          y="98"
          fill="#d6b2e8"
          stroke="none"
          fontSize="9"
          fontFamily="Geist Mono Variable, monospace"
        >
          COMPUTRONIUM {pct}%
        </text>
      </svg>
    );
  }

  // Ringworld
  return (
    <svg
      className="mega-plate"
      viewBox="0 0 260 110"
      aria-label={`リングワールド ${pct}%`}
      fill="none"
      stroke="#edb577"
    >
      <circle cx="130" cy="55" r="10" fill="#f7d39c" stroke="none" />
      <g transform="rotate(-12 130 55)">
        <ellipse cx="130" cy="55" rx="92" ry="26" strokeWidth="4" strokeOpacity="0.3" />
        <ellipse cx="130" cy="55" rx="92" ry="26" strokeWidth="1.2" />
        <ellipse cx="130" cy="55" rx="84" ry="22" strokeWidth="0.9" strokeOpacity="0.65" />
      </g>
      <text
        x="12"
        y="18"
        fill="#9ea3a6"
        stroke="none"
        fontSize="8"
        fontFamily="Geist Mono Variable, monospace"
      >
        RINGWORLD HABITAT
      </text>
      <text
        x="12"
        y="98"
        fill="#edb577"
        stroke="none"
        fontSize="9"
        fontFamily="Geist Mono Variable, monospace"
      >
        STRUCTURE {pct}%
      </text>
    </svg>
  );
}
