"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type RosterRow = {
  id: string;
  name: string;
  position: string | null;
  present: boolean | null; // coach roll call: true present, false absent, null not marked
  appState: "complete" | "partial" | "none"; // from the athlete's own logging that day
  // At Home day dated this day: which version, how much was logged, and whether it counts (see the attendance page).
  home?: { version: string; done: number; total: number; credited: boolean } | null;
};

// Credit rule: a coach's Absent mark always stands; otherwise an athlete is credited as present if a
// coach marked them present OR they completed the day in the app (self-reported, e.g. lifting at
// another gym).
function stateOf(r: RosterRow): { label: string; tone: string } {
  if (r.present === false) return { label: "✗ Absent (coach)", tone: "border-danger bg-danger-bg text-danger" };
  if (r.present === true && r.appState === "complete") return { label: "✓ Weight room, all logged", tone: "border-good bg-good-bg text-good" };
  if (r.present === true) return { label: r.appState === "partial" ? "✓ Weight room, partly logged" : "✓ Weight room", tone: "border-good bg-good-bg text-good" };
  // home.version "Full gym" = a Prep day logged on This Week (HomeLog): reads like any app day.
  if (r.home?.credited) return { label: r.home.version === "Full gym" ? "✓ App: trained outside the weight room" : `✓ App: at home - ${r.home.version}`, tone: "border-good bg-good-bg text-good" };
  if (r.appState === "complete") return { label: "✓ App: trained outside the weight room", tone: "border-good bg-good-bg text-good" };
  if (r.home) return { label: r.home.version === "Full gym" ? `Partly logged in app ${r.home.done}/${r.home.total} (not credited)` : `At home - ${r.home.version} ${r.home.done}/${r.home.total} (not credited)`, tone: "border-warning bg-warning-bg text-warning" };
  if (r.appState === "partial") return { label: "Partly logged in app (not credited)", tone: "border-warning bg-warning-bg text-warning" };
  return { label: "Not marked", tone: "border-line text-muted" };
}

export default function AttendanceRoster({ date, rows }: { date: string; rows: RosterRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coach/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, ...body }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't save that.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const credited = (r: RosterRow) => r.present === true || (r.present !== false && (r.appState === "complete" || !!r.home?.credited));
  const present = rows.filter(credited).length;
  const absent = rows.filter((r) => r.present === false).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">
          {present} credited present &middot; {absent} absent &middot; {rows.length - present - absent} not credited
        </span>
        <span className="flex-1" />
        <button type="button" disabled={busy} onClick={() => send({ bulk: "present" })} className="text-xs uppercase tracking-wide rounded-md px-2.5 py-1.5 border border-line disabled:opacity-50">
          Mark everyone present
        </button>
        <button type="button" disabled={busy} onClick={() => send({ bulk: "clear" })} className="text-xs uppercase tracking-wide rounded-md px-2.5 py-1.5 border border-line disabled:opacity-50">
          Clear day
        </button>
      </div>
      {error && <div className="text-sm rounded-md border border-danger bg-danger-bg px-3 py-2">{error}</div>}
      <div className="flex flex-col divide-y divide-line">
        {rows.length === 0 && <p className="text-sm text-muted py-3">No active athletes yet.</p>}
        {rows.map((r) => {
          const st = stateOf(r);
          return (
            <div key={r.id} className="py-2 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[150px]">
                <span className="font-semibold">{r.name}</span>{" "}
                {r.position && <span className="text-muted text-xs">{r.position}</span>}
              </div>
              <span className={`text-xs rounded-full px-2.5 py-1 border ${st.tone}`}>{st.label}</span>
              <div className="flex gap-1">
                <button type="button" disabled={busy} onClick={() => send({ athleteId: r.id, present: r.present === true ? null : true })}
                  className={`text-xs uppercase tracking-wide rounded-md px-2.5 py-1.5 border ${r.present === true ? "border-good bg-good-bg text-good font-semibold" : "border-line"}`}>
                  Present
                </button>
                <button type="button" disabled={busy} onClick={() => send({ athleteId: r.id, present: r.present === false ? null : false })}
                  className={`text-xs uppercase tracking-wide rounded-md px-2.5 py-1.5 border ${r.present === false ? "border-danger bg-danger-bg text-danger font-semibold" : "border-line"}`}>
                  Absent
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
