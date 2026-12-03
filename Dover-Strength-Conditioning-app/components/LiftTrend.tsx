"use client";

import { LineChart, Line, YAxis, Tooltip, ResponsiveContainer } from "recharts";

// Small trend line for one lift's tested e1RM, sized to sit inside a Current numbers tile on the coach's
// athlete page. Values are what the athlete's own Progress page shows (pull-up = added weight).
export default function LiftTrend({ series }: { series: { date: string; value: number }[] }) {
  if (series.length === 0) return null;
  const first = series[0];
  const last = series[series.length - 1];
  const delta = Math.round((last.value - first.value) * 10) / 10;
  return (
    <div className="mt-1">
      {series.length > 1 ? (
        <>
          <div className={`text-xs num ${delta > 0 ? "text-good" : delta < 0 ? "text-danger" : "text-muted"}`}>
            {delta > 0 ? "+" : ""}
            {delta} lb since {fmt(first.date)}
          </div>
          <div className="h-12 -mx-1 mt-0.5">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                <YAxis hide domain={["dataMin - 5", "dataMax + 5"]} />
                <Tooltip
                  formatter={(v) => [`${v} lb`, "e1RM"]}
                  labelFormatter={(_, p) => (p?.[0]?.payload?.date ? fmt(p[0].payload.date) : "")}
                  contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", fontSize: 12 }}
                  labelStyle={{ color: "var(--fg)" }}
                />
                <Line type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="text-[0.7rem] text-muted">
            {series.length} tests &middot; {fmt(first.date)} to {fmtY(last.date)}
          </div>
        </>
      ) : (
        <div className="text-xs text-muted">1 test &middot; {fmtY(first.date)}</div>
      )}
    </div>
  );
}

function fmt(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtY(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
