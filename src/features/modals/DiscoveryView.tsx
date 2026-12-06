import { ChevronRight } from "lucide-react";
import { discoveryStories } from "../../content/events.ts";
import type { GameState } from "../../domain/game.ts";

export function DiscoveryView({ g, onChoose }: { g: GameState; onChoose: (n: number) => void }) {
  const starId = g.choices[0];
  if (starId === undefined) return null;
  const star = g.stars[starId]!;
  const story = discoveryStories[star.signal] ?? discoveryStories[0]!;
  return (
    <>
      <em>{star.name} · 探査報告</em>
      <h3>{story.title}</h3>
      <p>{story.body}</p>
      {story.options.map((opt, i) => (
        <button className="choice" key={opt.label} onClick={() => onChoose(i)}>
          <span className="choice-copy">
            <strong>{opt.label}</strong>
            <small>{opt.detail}</small>
          </span>
          <ChevronRight size={14} />
        </button>
      ))}
    </>
  );
}
