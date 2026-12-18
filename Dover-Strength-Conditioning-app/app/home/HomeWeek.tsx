"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { todayISO } from "@/lib/calc";
import { VERSION_LABEL, type HomeDay, type HomeItem, type HomeRow, type HomeVersion } from "@/lib/homePlan";

export type HomeDayView = {
  day: string;
  school: boolean; // already logged in the weight room (This Week)
  lockedVersion: HomeVersion | null; // version this day was already logged in at home
  date: string | null;
  versions: Partial<Record<HomeVersion, HomeDay>>;
  rows: HomeRow[];
};

const VERSIONS: { v: HomeVersion; label: string }[] = [
  { v: "GYM", label: "Full gym" },
  { v: "DUMBBELL", label: "Dumbbells" },
  { v: "BODYWEIGHT", label: "No equipment" },
];
const SECTION_TITLE: Record<string, string> = {
  warmup: "Warm-up - do first",
  main: "Main work",
  accessory: "Circuit",
  finisher: "Finisher",
};
const SECTION_ORDER = ["warmup", "main", "accessory", "finisher"];

function countDone(day: HomeDay, vals: Record<string, { weight: string; reps: string }>) {
  let done = 0;
  let total = 0;
  for (const it of day.items) {
    if (it.entry === "info" || it.sets === 0) continue;
    total += it.sets;
    for (let n = 1; n <= it.sets; n++) if (vals[`${it.item}:${n}`]?.reps) done++;
  }
  return { done, total, complete: total > 0 && done >= total };
}

// versions: the tabs this page offers. At Home: Dumbbells and No equipment. This Week in Prep: Full gym only
// (no tab bar), the weight-room day as written. where: "home" (At Home tab) or "week" (This Week tab).
export default function HomeWeek({ days, readOnly, todayName, versions, where }: { days: HomeDayView[]; readOnly: boolean; todayName: string; versions: HomeVersion[]; where: "home" | "week" }) {
  const tabs = VERSIONS.filter((t) => versions.includes(t.v));
  const firstLocked = days.find((d) => d.lockedVersion && versions.includes(d.lockedVersion))?.lockedVersion ?? null;
  const [version, setVersion] = useState<HomeVersion>(firstLocked ?? tabs[0].v);
  const [dayName, setDayName] = useState<string>(
    (days.find((d) => d.day === todayName) ?? days.find((d) => !d.school && !d.lockedVersion) ?? days[0])?.day ?? ""
  );
  const sel = days.find((d) => d.day === dayName) ?? days[0];

  if (!sel) return <div className="bg-surface border border-line rounded-xl p-4 text-sm text-muted">No lift days this week.</div>;

  return (
    <div className="flex flex-col gap-4">
      {tabs.length > 1 && (
      <div className="bg-surface border border-line rounded-xl p-1 flex gap-1" role="tablist" aria-label="Version">
        {tabs.map(({ v, label }) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={version === v}
            onClick={() => setVersion(v)}
            className={`flex-1 font-display uppercase tracking-wide text-sm py-2.5 rounded-lg ${
              version === v ? "bg-accent text-accent-ink font-bold" : "text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      <div className="flex flex-wrap gap-2">
        {days.map((d) => {
          const active = d.day === sel.day;
          const tag = d.school ? "Weight room" : d.lockedVersion ? (d.lockedVersion === "GYM" ? (where === "week" ? "Logged" : "This Week") : VERSION_LABEL[d.lockedVersion]) : null;
          return (
            <button
              key={d.day}
              type="button"
              onClick={() => setDayName(d.day)}
              className={`text-sm rounded-full px-3 py-1.5 border ${active ? "border-accent text-fg font-semibold" : "border-line text-muted"}`}
            >
              {d.day}
              {tag && <span className="ml-1.5 text-[0.7rem] uppercase tracking-wide text-good">{tag}</span>}
            </button>
          );
        })}
      </div>

      {sel.lockedVersion && !versions.includes(sel.lockedVersion) ? (
        <div className="bg-surface border border-line rounded-xl p-4 text-sm">
          {sel.lockedVersion === "GYM"
            ? `${sel.day} is logged on This Week.`
            : `${sel.day} is logged on At Home (${VERSION_LABEL[sel.lockedVersion]}).`}
        </div>
      ) : (
        <DayPanel key={`${sel.day}:${sel.lockedVersion ?? version}`} view={sel} version={sel.lockedVersion ?? version} picked={version} readOnly={readOnly} where={where} />
      )}
    </div>
  );
}

function DayPanel({ view, version, picked, readOnly, where }: { view: HomeDayView; version: HomeVersion; picked: HomeVersion; readOnly: boolean; where: "home" | "week" }) {
  const router = useRouter();
  const day = view.versions[version] as HomeDay;
  const k = (item: string, n: number) => `${item}:${n}`;
  const [vals, setVals] = useState<Record<string, { weight: string; reps: string }>>(() => {
    const o: Record<string, { weight: string; reps: string }> = {};
    for (const r of view.rows) o[k(r.item, r.setNumber)] = { weight: r.weight != null ? String(r.weight) : "", reps: r.reps != null ? String(r.reps) : "" };
    return o;
  });
  const [date, setDate] = useState(view.date ?? todayISO());
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const prog = useMemo(() => countDone(day, vals), [day, vals]);
  const locked = readOnly || view.school;

  function setField(item: string, n: number, field: "weight" | "reps", v: string) {
    setVals((p) => ({ ...p, [k(item, n)]: { weight: p[k(item, n)]?.weight ?? "", reps: p[k(item, n)]?.reps ?? "", [field]: v } }));
    setMsg(null);
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    const entries: { item: string; setNumber: number; weight: string; reps: string }[] = [];
    for (const it of day.items) {
      if (it.entry === "info") continue;
      for (let n = 1; n <= it.sets; n++) {
        const v = vals[k(it.item, n)];
        entries.push({ item: it.item, setNumber: n, weight: v?.weight ?? "", reps: v?.reps ?? "" });
      }
    }
    try {
      const res = await fetch("/api/home", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planDay: view.day, version, date, entries }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Couldn't save.", err: true });
        return;
      }
      setMsg({ text: data.progress?.complete ? "Saved. Day complete ✓" : `Saved. ${data.progress?.done ?? prog.done} of ${data.progress?.total ?? prog.total} logged.` });
      router.refresh();
    } catch {
      setMsg({ text: "Couldn't save. Check your connection and try again.", err: true });
    } finally {
      setSaving(false);
    }
  }

  const inputCls = "w-full min-w-0 bg-bg border border-line rounded-md px-2.5 py-2 num disabled:opacity-60";

  function row(it: HomeItem, n: number) {
    const label = it.sets > 1 ? `${it.section === "accessory" ? "Round" : "Set"} ${n}` : "";
    const v = vals[k(it.item, n)];
    const done = !!v?.reps;
    return (
      <div key={n} className="flex items-center gap-2">
        {label && <div className="w-14 shrink-0 text-xs uppercase tracking-wide text-muted">{label}</div>}
        {it.entry === "weight" && (
          <>
            <input type="number" inputMode="decimal" min={0} step="any" disabled={locked} aria-label={`${it.label} ${label} weight`} placeholder="lb"
              className={`${inputCls} max-w-[6rem]`} value={v?.weight ?? ""} onChange={(e) => setField(it.item, n, "weight", e.target.value)} />
            <span className="text-xs text-muted shrink-0">lb &times;</span>
          </>
        )}
        <input type="number" inputMode="numeric" min={0} step="1" disabled={locked} aria-label={`${it.label} ${label} ${it.entry === "time" ? "seconds" : "reps"}`}
          placeholder={it.reps || (it.entry === "time" ? "sec" : "reps")} className={`${inputCls} max-w-[5rem]`} value={v?.reps ?? ""}
          onChange={(e) => setField(it.item, n, "reps", e.target.value)} />
        <span className="text-xs text-muted shrink-0">{it.entry === "time" ? "sec" : `reps${it.unit ? ` ${it.unit}` : ""}`}</span>
        <span className={`w-5 text-center shrink-0 ${done ? "text-good" : "text-line"}`}>{done ? "✓" : "○"}</span>
      </div>
    );
  }

  function card(it: HomeItem) {
    if (it.entry === "info") {
      return (
        <div key={it.item} className="border border-line rounded-lg p-3">
          <div className="font-bold">{it.label}</div>
          {it.details && it.details.length > 0 && (
            <ul className="list-disc ml-5 mt-1.5 text-sm text-muted flex flex-col gap-0.5">
              {it.details.map((d, i) => <li key={i}>{d}</li>)}
            </ul>
          )}
        </div>
      );
    }
    const header = (
      <>
        <div className="font-bold">{it.label}</div>
        {it.replaces && <div className="text-xs text-muted">In place of: {it.replaces}</div>}
        {it.note && <div className="text-xs text-muted mt-0.5 whitespace-pre-line">{it.note}</div>}
        {it.details && it.details.length > 0 && (
          <ul className="list-disc ml-5 mt-1 text-sm text-muted flex flex-col gap-0.5">
            {it.details.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        )}
      </>
    );
    if (it.entry === "check") {
      const on = !!vals[k(it.item, 1)]?.reps;
      return (
        <div key={it.item} className="border border-line rounded-lg p-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" disabled={locked} className="mt-1 h-5 w-5 accent-[var(--accent)]" checked={on}
              onChange={(e) => setField(it.item, 1, "reps", e.target.checked ? "1" : "")} />
            <span className="flex-1">{header}</span>
          </label>
        </div>
      );
    }
    return (
      <div key={it.item} className="border border-line rounded-lg p-3">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <div className="flex-1 min-w-[12rem]">{header}</div>
          <div className="text-sm text-muted">
            {it.sets} x {it.reps}
            {it.entry === "time" ? " sec" : it.unit ? ` ${it.unit}` : ""}
          </div>
        </div>
        <div className="mt-2 flex flex-col gap-1.5">{Array.from({ length: it.sets }, (_, i) => row(it, i + 1))}</div>
      </div>
    );
  }

  const sections = SECTION_ORDER.map((s) => ({ s, items: day.items.filter((i) => i.section === s) })).filter((g) => g.items.length > 0);

  return (
    <div className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-4">
      <div>
        <h3 className="text-base">{where === "week" ? view.day : `${view.day} at home`}</h3>
        {view.school && (
          <p className="text-sm text-warning mt-1">You logged {view.day} in the weight room on This Week, so there&rsquo;s nothing to log here.</p>
        )}
        {!view.school && view.lockedVersion && view.lockedVersion !== picked && (
          <p className="text-sm text-muted mt-1">
            {view.day} is logged as the {VERSION_LABEL[view.lockedVersion]} version. Clear every entry and save to
            switch it.
          </p>
        )}
      </div>
      {sections.map(({ s, items }) => (
        <div key={s} className="flex flex-col gap-3">
          <div>
            <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">{SECTION_TITLE[s]}</div>
            {day.notes[s as keyof typeof day.notes] && <p className="text-xs text-muted mt-0.5">{day.notes[s as keyof typeof day.notes]}</p>}
          </div>
          {items.map((it, i) => card(s === "accessory" && items.length > 1 ? { ...it, label: `${i + 1}. ${it.label}` } : it))}
        </div>
      ))}
      {!locked && prog.total > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1">Date done</label>
            <input type="date" className="bg-bg border border-line rounded-md px-3 py-2" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <button type="button" onClick={save} disabled={saving}
            className="self-end bg-accent text-accent-ink font-display uppercase tracking-wide font-bold rounded-md px-5 py-2.5 disabled:opacity-50">
            {saving ? "Saving..." : "Save"}
          </button>
          <div className={`self-end text-sm ${prog.complete ? "text-good font-semibold" : "text-muted"}`}>
            {prog.complete ? "Everything logged ✓" : `${prog.done} of ${prog.total} logged`}
          </div>
        </div>
      )}
      {msg && <div className={`text-sm rounded-md border px-3 py-2 ${msg.err ? "border-danger bg-danger-bg" : "border-good bg-good-bg"}`}>{msg.text}</div>}
    </div>
  );
}
