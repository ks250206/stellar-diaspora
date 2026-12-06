export function DysonSwarmPlate({ capture, starType }: { capture: number; starType: string }) {
  const rings =
    capture >= 1 ? 5 : capture >= 0.5 ? 4 : capture >= 0.1 ? 3 : capture >= 0.01 ? 2 : 1;
  const pct = Math.round(capture * 100);
  return (
    <svg
      className="mega-plate"
      viewBox="0 0 260 110"
      aria-label={`ダイソンスウォーム捕集率 ${pct}%`}
      fill="none"
      stroke="currentColor"
    >
      <path d="M10 55h240M130 8v94" stroke="#303437" strokeWidth="0.7" strokeDasharray="2 4" />
      <circle
        cx="130"
        cy="55"
        r="18"
        fill="#edb577"
        fillOpacity={0.2 + capture * 0.45}
        stroke="#edb577"
        strokeWidth="1.2"
      />
      <circle cx="130" cy="55" r="11" fill="#f7d39c" fillOpacity="0.65" stroke="none" />
      {Array.from({ length: rings }, (_, i) => {
        const rx = 32 + i * 16;
        const ry = 10 + i * 5.5;
        const rot = -22 + i * 14;
        const active = capture > 0;
        return (
          <g key={i} transform={`rotate(${rot} 130 55)`}>
            <ellipse
              cx="130"
              cy="55"
              rx={rx}
              ry={ry}
              stroke={active ? "#edb577" : "#687075"}
              strokeOpacity={active ? 0.55 + i * 0.09 : 0.35}
              strokeWidth={active ? 1.1 : 0.75}
              strokeDasharray={active ? undefined : "3 4"}
            />
            {active &&
              Array.from({ length: 6 + i * 3 }, (_, j) => {
                const a = (j * Math.PI * 2) / (6 + i * 3);
                const x = 130 + Math.cos(a) * rx;
                const y = 55 + Math.sin(a) * ry;
                return (
                  <rect
                    key={j}
                    x={x - 1.5}
                    y={y - 1.5}
                    width="3"
                    height="3"
                    fill="#f4c78d"
                    stroke="none"
                  />
                );
              })}
          </g>
        );
      })}
      <text x="12" y="18" fill="#9ea3a6" fontSize="8" fontFamily="Geist Mono Variable, monospace">
        SPEC {starType} · SWARM
      </text>
      <text x="12" y="98" fill="#edb577" fontSize="9" fontFamily="Geist Mono Variable, monospace">
        CAPTURE {pct}%
      </text>
    </svg>
  );
}

export function OneillPlate({ stagnant }: { stagnant: boolean }) {
  const stroke = stagnant ? "#e38b6d" : "#9bc4b3";
  return (
    <svg
      className="mega-plate"
      viewBox="0 0 260 110"
      aria-label="オニールシリンダー居住区"
      fill="none"
      stroke={stroke}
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
      <text x="12" y="18" fill="#9ea3a6" fontSize="8" fontFamily="Geist Mono Variable, monospace">
        O’NEILL CYLINDER
      </text>
      <text x="12" y="98" fill={stroke} fontSize="9" fontFamily="Geist Mono Variable, monospace">
        {stagnant ? "STAGNANT" : "ROTATING HABITAT"}
      </text>
    </svg>
  );
}
