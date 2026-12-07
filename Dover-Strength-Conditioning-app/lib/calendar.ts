import { prisma } from "./db";
import { getPeriod } from "./prescription";
import { buildPlanDays, dayProgress, labelForKey, type TrainingTrack, type PullupMode } from "./plan";
import { CHECK_KEYS, TIME_KEYS } from "./sessionContent";
import { LIFT_LABEL, mondayOf } from "./calc";
import type { SetLogRecord } from "./types";
import { homeRowsFor, summarizeHomeDays, homePlanDays, buildHomeDay, prepWeekOf, VERSION_LABEL } from "./homePlan";

export type CalendarSet = { lift: string; setNumber: number; weight: number | null; reps: number | null };

export type CalendarEntry = {
  kind: "day" | "test";
  label: string;
  complete: boolean;
  done: number;
  total: number;
  sets: CalendarSet[];
  detail?: string; // test entries: "5RM 315 -> e1RM 362.5"
  // Day entries: which program session the sets belong to (used by the coach attendance page).
  trackKey?: string;
  week?: number;
  planDay?: string;
};

// ISO date -> things the athlete did that day
export type CalendarData = Record<string, CalendarEntry[]>;

// Rebuilds each logged plan day (trackKey + week + planDay) from the program
// data using the track settings frozen on the rows, so "complete" always
// means what it meant when the athlete logged it, then files it under the
// date it was performed. Max tests are checkmarked on their test date.
export async function getCalendarData(athleteId: string): Promise<CalendarData> {
  const rows: SetLogRecord[] = (await prisma.setLog.findMany({ where: { athleteId } })) as any;
  const tests = await prisma.testEntry.findMany({ where: { athleteId } });
  const athlete = await prisma.user.findUnique({ where: { id: athleteId } });
  const out = buildCalendarData(athlete, rows as any[], tests);
  // A coach's Present mark counts the day as done (as on the coach attendance page), so it also gets the
  // green check here (a tapped-in day with nothing logged shows as "Session completed").
  let present: { date: string }[] = [];
  try {
    present = await prisma.attendance.findMany({ where: { athleteId, present: true }, select: { date: true } });
  } catch {
    present = []; // attendance table not created yet
  }
  for (const { date } of present) {
    if ((out[date] ?? []).some((e) => e.complete)) continue;
    (out[date] ??= []).push({ kind: "day", label: "Session completed", complete: true, done: 1, total: 1, sets: [] });
  }
  // At Home days (HomeLog), shown on the date they were done. Empty if the table doesn't exist.
  if (athlete) {
    const home = await homeRowsFor({ athleteId });
    if (home.ok && home.rows.length) {
      for (const h of summarizeHomeDays(athlete, home.rows)) {
        const rows = home.rows.filter((r) => r.trackKey === h.trackKey && r.week === h.week && r.planDay === h.planDay && r.version === h.version);
        // List the sets under the home exercise names (floor press, reverse crunch...), not the weight-room ones.
        // Check and timed items keep their key so they still read "done" / "30 sec".
        const plan = homePlanDays(h.trackKey, h.week, athlete)?.find((d) => d.day === h.planDay);
        const homeLabel = new Map<string, string>();
        if (plan) for (const it of buildHomeDay(plan, h.version, prepWeekOf(h.trackKey, h.week)).items) homeLabel.set(it.item, it.label);
        const shownAs = (item: string) => (CHECK_KEYS.has(item) || TIME_KEYS.has(item) ? item : homeLabel.get(item) ?? item);
        (out[h.date] ??= []).push({
          kind: "day",
          label: h.version === "GYM" ? h.planDay : `${h.planDay} at home (${VERSION_LABEL[h.version]})`,
          trackKey: h.trackKey,
          week: h.week,
          planDay: h.planDay,
          complete: h.complete,
          done: h.done,
          total: h.total,
          sets: rows
            .map((r) => ({ lift: shownAs(r.item), setNumber: r.setNumber, weight: r.weight, reps: r.reps }))
            .sort((x, y) => x.lift.localeCompare(y.lift) || x.setNumber - y.setNumber),
        });
      }
    }
  }
  return out;
}

// Pure builder, also used by the coach attendance page with rows fetched for the whole roster
// in a few queries instead of three per athlete.
export function buildCalendarData(
  athlete: { position?: string | null; pullupTrack?: string | null } | null | undefined,
  rows: any[],
  tests: any[]
): CalendarData {
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const k = `${r.trackKey}|${r.week}|${r.planDay}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }

  const out: CalendarData = {};
  for (const [, g] of groups) {
    const first = g[0];
    const day = buildPlanDays({
      trackKey: first.trackKey,
      period: getPeriod(first.trackKey, first.week),
      variant: first.variant as TrainingTrack,
      pullupMode: first.pullupMode as PullupMode,
      position: athlete?.position,
    }).find((d) => d.day === first.planDay);
    const progress = day ? dayProgress(day, g) : { done: g.length, total: g.length, complete: false, started: true };
    const date = g.map((r) => r.date as string).sort().pop() as string;
    (out[date] ??= []).push({
      kind: "day",
      label: first.planDay,
      trackKey: first.trackKey,
      week: first.week,
      planDay: first.planDay,
      complete: progress.complete,
      done: progress.done,
      total: progress.total,
      sets: g
        .map((r) => ({ lift: r.lift as string, setNumber: r.setNumber as number, weight: r.weight as number | null, reps: r.reps as number | null }))
        .sort((a, b) => a.lift.localeCompare(b.lift) || a.setNumber - b.setNumber),
    });
  }
  // Max tests follow the same rule as training days: a test day only gets a
  // checkmark once every lift scheduled for it is logged that week. Testing
  // Week / Retest Week (revised Oct 21, 2026) split the lifts Monday (Squat),
  // Tuesday (Bench + Pull-up), Thursday (Deadlift) and Friday (Overhead Press). Bodyweight-track
  // athletes test pull-up reps, not a weighted 5RM, so pull-up isn't required
  // of them.
  const needsPullup = athlete?.pullupTrack === "WEIGHTED";
  const TEST_GROUPS: string[][] = [["squat"], ["bench", "pullup"], ["deadlift"], ["ohp"]];
  for (const group of TEST_GROUPS) {
    const required = group.filter((l) => l !== "pullup" || needsPullup);
    const byWeek = new Map<string, typeof tests>();
    for (const t of tests) {
      if (!group.includes(t.lift)) continue;
      const wk = mondayOf(t.date);
      if (!byWeek.has(wk)) byWeek.set(wk, []);
      byWeek.get(wk)!.push(t);
    }
    for (const [, ts] of byWeek) {
      // Each test is shown on the date it was actually done (a Friday make-up no longer pulls Tuesday's
      // result onto Friday). The group's checkmark still needs every required lift in that week: an
      // earlier day shows as partial ("1 of 2") and the day that completes the group gets the check.
      const ordered = ts
        .slice()
        .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : new Date(a.enteredAt ?? 0).getTime() - new Date(b.enteredAt ?? 0).getTime()));
      const dates = Array.from(new Set(ordered.map((t) => t.date as string)));
      const doneSoFar = new Set<string>();
      for (const date of dates) {
        const onDate = new Map<string, (typeof tests)[number]>(); // newest entry per lift that day
        for (const t of ordered) if (t.date === date) onDate.set(t.lift, t);
        for (const l of onDate.keys()) doneSoFar.add(l);
        const done = required.filter((l) => doneSoFar.has(l)).length;
        (out[date] ??= []).push({
          kind: "test",
          label: `Max tests: ${group.filter((l) => onDate.has(l)).map((l) => LIFT_LABEL[l] ?? l).join(" + ")}`,
          complete: required.length > 0 && done >= required.length,
          done,
          total: required.length,
          sets: [],
          detail: Array.from(onDate.values())
            .map((t) =>
              t.lift === "pullup"
                ? `${LIFT_LABEL[t.lift] ?? t.lift} 5RM +${t.fiveRM} added \u2192 total-load e1RM ${t.e1RM}`
                : `${LIFT_LABEL[t.lift] ?? t.lift} 5RM ${t.fiveRM} \u2192 e1RM ${t.e1RM}`
            )
            .join("; "),
        });
      }
    }
  }
  return out;
}

export function summarizeSets(sets: CalendarSet[]): { lift: string; text: string }[] {
  const by = new Map<string, CalendarSet[]>();
  for (const s of sets) {
    if (!by.has(s.lift)) by.set(s.lift, []);
    by.get(s.lift)!.push(s);
  }
  return Array.from(by.entries()).map(([lift, ss]) => ({
    lift: labelForKey(lift, LIFT_LABEL),
    text: CHECK_KEYS.has(lift)
      ? "done"
      : ss
          .map((s) => {
            const bo = s.setNumber > 100 ? " (back-off)" : "";
            if (TIME_KEYS.has(lift)) return `${s.reps ?? "?"} sec${bo}`;
            if (s.weight != null) return `${s.weight}${s.reps != null ? `\u00d7${s.reps}` : ""}${bo}`;
            return `${s.reps ?? "?"} reps${bo}`;
          })
          .join(", "),
  }));
}
