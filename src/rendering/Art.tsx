// Original vector plates. The repeating contours and cross-hatching also work in print.
export function Art({ type }: { type: string }) {
  const ink = "currentColor";
  return (
    <svg
      className={"plate " + type}
      viewBox="0 0 220 82"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      fill="none"
      stroke={ink}
      strokeWidth=".85"
    >
      {Array.from({ length: 42 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 79 + 29) % 220}
          cy={(i * i * 17 + 11) % 77}
          r={i % 5 === 0 ? 0.8 : 0.38}
          fill={ink}
          stroke="none"
        />
      ))}
      {type === "industry" ? (
        <>
          <path
            d="M-10 72L27 51 46 55 72 34 95 51 121 36 142 54 183 29 230 53V89H-10Z"
            opacity=".32"
          />
          {Array.from({ length: 10 }, (_, i) => (
            <path
              key={i}
              opacity=".38"
              d={`M-6 ${70 + i * 2}l38 -15 25 6 21 -14 30 14 29 -8 20 8 30 -12 41 10`}
            />
          ))}
          <g transform="translate(59 11)">
            <path
              fill="#211c16"
              d="M0 58v-17l23 -9 19 9v18L19 68Z M42 56V25l27 -9 27 10v28l-27 13Z M96 52V39l16 -6 14 7v14l-15 7Z"
            />
            <path d="M0 41l19 9 23 -9m-23 9v18m23 -43 27 11 27 -10m-27 10v31m27 -28 15 7 15 -6m-15 6v15M48 23V10l6 -2 5 2v10M55 9v12M79 20V4l4 -2 5 2v20M84 4v18" />
            {Array.from({ length: 8 }, (_, i) => (
              <path key={i} d={`M${45 + i * 3} ${30 + i * 1.2}v23m${5} -21v21`} />
            ))}
            {Array.from({ length: 6 }, (_, i) => (
              <path key={i} d={`M72 ${38 + i * 4}l21 -8M3 ${44 + i * 2.5}l13 6`} />
            ))}
          </g>
        </>
      ) : type === "science" ? (
        <>
          <g transform="translate(115 40) rotate(-19)">
            <ellipse rx="70" ry="14" strokeDasharray="2 3" opacity=".6" />
            <ellipse rx="50" ry="12" />
            <path d="M-57 -16C-45 16 5 31 46 0C10 4 -22 -1 -57 -16Z" fill="#162229" />
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={`M-57 -16Q${-38 + i * 5} ${20 + i} ${-52 + i * 8.7} ${-14 + i * 1.3}`}
              />
            ))}
            <path d="M-56 -16L7 -31 46 0M7 -31L-10 8M-9 11l-9 21h25L0 13M-20 33h30" />
            <circle cx="7" cy="-31" r="2.4" />
          </g>
          <path d="M0 73q45 -14 83 -3t137 -7m-220 16q64 -15 107 -3t113 -8" opacity=".5" />
        </>
      ) : type === "habitat" ? (
        <>
          <g transform="translate(110 43) rotate(-18)">
            <ellipse rx="60" ry="24" />
            <ellipse rx="55" ry="18" />
            <ellipse rx="48" ry="13" />
            <path d="M-60 0v6a60 24 0 0 0 120 0v-6M-49 7L43 -8M-35 -13l68 24" />
            {Array.from({ length: 32 }, (_, i) => (
              <path key={i} d={`M${59 * Math.cos(i * 0.196)} ${24 * Math.sin(i * 0.196)}l0 5`} />
            ))}
          </g>
        </>
      ) : (
        <>
          <g transform="translate(108 42) rotate(-24)">
            <path d="M-75 1L-56 -4M-84 6l26 -5M-78 10l23 -4" opacity=".55" />
            <path fill="#162424" d="M-47 -8L-17 -10 -3 -6 34 -5 52 0 33 6 -3 7 -16 11 -47 8Z" />
            <path d="M-46 -7v15m6 -16v17m9 -18v19m10 -20v20M-15 -8v16M-4 -6v13M3 -4v10m5 -9v7M17 -4l18 3 16 1M-48 -5l-7 -2v15l7 -3" />
            <path fill="#152323" d="M-8 -8l-9 -17 33 1 7 13Zm-1 16l-8 17 34 -1 7 -14Z" />
            {Array.from({ length: 6 }, (_, i) => (
              <path key={i} d={`M${-14 + i * 5.5} -24l7 15m${-6} 33l6 -14`} />
            ))}
            <path d="M-13 -19l32 2M-11 18l32 -2M32 -5l3 -9m-4 0h9" />
          </g>
        </>
      )}
    </svg>
  );
}
