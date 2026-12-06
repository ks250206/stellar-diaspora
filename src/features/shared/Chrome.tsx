import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function PanelTitle({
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

export function Modal({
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

export function StarPlate({ home, type }: { home: boolean; type: string }) {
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
