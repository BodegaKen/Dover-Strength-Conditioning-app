"use client";

import { Children, useState, type ReactNode } from "react";

export type DayPick = { day: string; complete: boolean; started: boolean; done: number; total: number };

// A row of day buttons; tapping one shows that day's panel below (one day at a time, like the Prep week).
// Every panel stays mounted and only the picked one is shown, so typed-in sets survive switching days.
export default function DayPicker({ days, initial, children }: { days: DayPick[]; initial: string; children: ReactNode }) {
  const [picked, setPicked] = useState(initial);
  const panels = Children.toArray(children);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {days.map((d) => {
          const active = d.day === picked;
          const tag = d.complete ? "✓" : d.started ? `${d.done}/${d.total}` : null;
          return (
            <button
              key={d.day}
              type="button"
              onClick={() => setPicked(d.day)}
              aria-pressed={active}
              className={`text-sm rounded-full px-3 py-1.5 border ${active ? "border-accent text-fg font-semibold" : "border-line text-muted"}`}
            >
              {d.day}
              {tag && <span className={`ml-1.5 text-[0.7rem] uppercase tracking-wide ${d.complete ? "text-good" : "text-warning"}`}>{tag}</span>}
            </button>
          );
        })}
      </div>
      {panels.map((p, i) => (
        <div key={days[i]?.day ?? i} hidden={days[i]?.day !== picked}>
          {p}
        </div>
      ))}
    </div>
  );
}
