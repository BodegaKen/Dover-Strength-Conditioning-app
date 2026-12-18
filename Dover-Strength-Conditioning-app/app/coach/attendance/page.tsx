import { redirect } from "next/navigation";
import Link from "next/link";
import { getCoachPage } from "@/lib/admin";
import { prisma } from "@/lib/db";
import { todayISO, addDaysISO, weekdayOf, mondayOf, LIFTS } from "@/lib/calc";
import phaseCal from "@/data/phase-calendar.json";
import { buildCalendarData } from "@/lib/calendar";
import { getTrack, getPeriod } from "@/lib/prescription";
import { buildPlanDays, dayProgress, isTestPeriod, type TrainingTrack, type PullupMode } from "@/lib/plan";
import { weekInfo, weekRangeISO } from "@/lib/schedule";
import { PHASE0_WEEKS } from "@/lib/phase0";
import { validDate } from "@/lib/validate";
import { rollCallDayFor, nextRollCallDate, dateOfPlanDay } from "@/lib/coachDays";
import { sprintTable } from "@/lib/sprints";
import { homeRowsFor, summarizeHomeDays, VERSION_LABEL } from "@/lib/homePlan";
import NavBar from "@/components/NavBar";
import AttendanceRoster, { type RosterRow } from "./AttendanceRoster";

// Coach attendance: pick a day, mark the roster present or absent, and see for each athlete whether
// they also completed the day in the app. Credit = coach-marked present OR completed in the app (a coach's
// Absent mark overrides). The month tally measures credited days against the month's scheduled sessions.
export default async function AttendancePage({ searchParams: searchParamsP }: { searchParams: Promise<{ d?: string; t?: string; w?: string }> }) {
  const searchParams = await searchParamsP;
  const coach = await getCoachPage();
  if (!coach) redirect("/dashboard");

  const today = todayISO();
  const date = searchParams.d && validDate(searchParams.d) ? searchParams.d : today;
  const month = date.slice(0, 7);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-31`; // string compare against yyyy-mm-dd; days past the real end don't exist

  const athletes = await prisma.user.findMany({
    where: { role: "PLAYER", active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, position: true, pullupTrack: true, trainingTrack: true },
  });
  const ids = athletes.map((a) => a.id);

  let marks: { athleteId: string; date: string; present: boolean }[] | null = null;
  try {
    marks = await prisma.attendance.findMany({
      where: { athleteId: { in: ids }, date: { gte: monthStart, lte: monthEnd } },
      select: { athleteId: true, date: true, present: true },
    });
  } catch {
    marks = null; // table doesn't exist until `prisma db push` has been run
  }

  // Auto-completion from the athletes' own logging: all of the month's set logs and tests in two queries.
  const [setRows, tests] = await Promise.all([
    prisma.setLog.findMany({ where: { athleteId: { in: ids }, date: { gte: monthStart, lte: monthEnd } } }),
    prisma.testEntry.findMany({ where: { athleteId: { in: ids } } }),
  ]);
  const byAthleteRows = new Map<string, any[]>();
  for (const r of setRows) (byAthleteRows.get(r.athleteId) ?? byAthleteRows.set(r.athleteId, []).get(r.athleteId)!).push(r);
  const byAthleteTests = new Map<string, any[]>();
  for (const t of tests) (byAthleteTests.get(t.athleteId) ?? byAthleteTests.set(t.athleteId, []).get(t.athleteId)!).push(t);

  // Every Present tap (any date), to tell weight-room sessions from app sessions below.
  const presentOn = new Set<string>(); // `${athleteId}|${date}`
  try {
    const ps = await prisma.attendance.findMany({ where: { athleteId: { in: ids }, present: true }, select: { athleteId: true, date: true } });
    for (const p of ps) presentOn.add(`${p.athleteId}|${p.date}`);
  } catch {
    /* attendance table not created yet */
  }
  // A logged workout counts as an app session only if the player was NOT tapped Present for the session it belongs
  // to. A player in the weight room still types their sets on a phone, sometimes that evening or the next day; that
  // workout is filed under the day the sets were typed, so without this check it would add a second, App credit.
  const coveredByPresent = (athleteId: string, e: { trackKey?: string; week?: number; planDay?: string }) => {
    if (!e.trackKey || e.week == null || !e.planDay) return false;
    const sched = dateOfPlanDay(e.trackKey, e.week, e.planDay);
    if (sched) return presentOn.has(`${athleteId}|${sched}`);
    // Multi-Sport "Track Day 1/2" have no fixed weekday: covered if the player was tapped Present that week.
    const rng = weekRangeISO(e.trackKey, e.week);
    if (!rng) return false;
    for (let k = 0; k < 7; k++) {
      const iso = addDaysISO(rng.start, k);
      if (iso > rng.end) break;
      if (presentOn.has(`${athleteId}|${iso}`)) return true;
    }
    return false;
  };

  const appStateByDay = new Map<string, Map<string, "complete" | "partial">>(); // date -> athleteId -> state
  for (const a of athletes) {
    const cal = buildCalendarData(a, byAthleteRows.get(a.id) ?? [], byAthleteTests.get(a.id) ?? []);
    for (const [d, all] of Object.entries(cal)) {
      if (d < monthStart || d > monthEnd) continue;
      const entries = all.filter((e) => e.kind !== "day" || !coveredByPresent(a.id, e));
      if (entries.length === 0) continue;
      const m = appStateByDay.get(d) ?? new Map<string, "complete" | "partial">();
      appStateByDay.set(d, m);
      m.set(a.id, entries.some((e) => e.complete) ? "complete" : "partial");
    }
  }

  // At Home days count like app days ("App (outside)" in the tally), under the same rules: only a complete home
  // day, never when the player was tapped Present for that session (the weight room wins), and never when the same
  // session was also logged on This Week (one credit per session). An Absent mark still wins (applied below).
  const homeDoneSession = new Set<string>(); // `${athleteId}|${trackKey}|${week}|${planDay}`
  const allHome = await homeRowsFor({ athleteId: { in: ids } });
  if (allHome.ok && allHome.rows.length > 0) {
    const tracks = Array.from(new Set(allHome.rows.map((r) => r.trackKey)));
    const schoolSessions = new Set<string>();
    for (const r of await prisma.setLog.findMany({
      where: { athleteId: { in: ids }, trackKey: { in: tracks } },
      select: { athleteId: true, trackKey: true, week: true, planDay: true },
      distinct: ["athleteId", "trackKey", "week", "planDay"],
    })) schoolSessions.add(`${r.athleteId}|${r.trackKey}|${r.week}|${r.planDay}`);
    for (const a of athletes) {
      const mine = allHome.rows.filter((r) => r.athleteId === a.id);
      if (!mine.length) continue;
      for (const h of summarizeHomeDays(a, mine)) {
        const key = `${a.id}|${h.trackKey}|${h.week}|${h.planDay}`;
        if (!h.complete || schoolSessions.has(key) || coveredByPresent(a.id, h)) continue;
        homeDoneSession.add(key);
        if (h.date < monthStart || h.date > monthEnd) continue;
        const m = appStateByDay.get(h.date) ?? new Map<string, "complete" | "partial">();
        appStateByDay.set(h.date, m);
        m.set(a.id, "complete");
      }
    }
  }

  const dayMarks = new Map<string, boolean>();
  for (const m of marks ?? []) if (m.date === date) dayMarks.set(m.athleteId, m.present);
  // At Home days dated this day, folded into the athlete's one roll-call label ("App: at home - Dumbbells").
  // credited = it counts (complete, no Present tap for that session, not also logged on This Week).
  const homeOnDay = new Map<string, NonNullable<RosterRow["home"]>>();
  const home = await homeRowsFor({ athleteId: { in: ids }, date });
  if (home.ok) {
    for (const a of athletes) {
      const mine = home.rows.filter((r) => r.athleteId === a.id);
      const h = mine.length ? summarizeHomeDays(a, mine)[0] : null;
      if (h) {
        homeOnDay.set(a.id, {
          version: VERSION_LABEL[h.version],
          done: h.done,
          total: h.total,
          credited: homeDoneSession.has(`${a.id}|${h.trackKey}|${h.week}|${h.planDay}`),
        });
      }
    }
  }
  const rows: RosterRow[] = athletes.map((a) => ({
    id: a.id,
    name: a.name,
    position: a.position,
    present: dayMarks.has(a.id) ? (dayMarks.get(a.id) as boolean) : null,
    appState: appStateByDay.get(date)?.get(a.id) ?? "none",
    home: homeOnDay.get(a.id) ?? null,
  }));

  // Month tally. Credit rule: a coach's Absent mark always stands; otherwise a day counts for an athlete
  // if a coach marked them present OR they completed the day in the app (self-reported, e.g. lifting at
  // another gym). Credited days are measured against the month's scheduled sessions (monthDays below).
  const markByAthleteDay = new Map<string, boolean>(); // `${athleteId}|${date}` -> present
  for (const m of marks ?? []) markByAthleteDay.set(`${m.athleteId}|${m.date}`, m.present);
  const countedSet = new Set<string>((marks ?? []).map((m) => m.date));
  for (const [d, m] of Array.from(appStateByDay.entries())) {
    for (const st of Array.from(m.values())) if (st === "complete") countedSet.add(d);
  }
  const rollCallDays = Array.from(countedSet).sort();
  // Multi-Sport athletes are scheduled for 2 days a week in Prep and in Phase 1-2 training weeks, so there
  // each week counts at most 2 days (credited and counted alike). Test days and Phase 3 count every day.
  const CAL = phaseCal.days as unknown as Record<string, [string, string]>;
  const twoDayWeek = (d: string) => ["prep", "p1", "p2"].includes(CAL[d]?.[0] ?? "") && CAL[d]?.[1] !== "t";
  // Same basis as the weekly table: every session scheduled this month, including ones still ahead. "If school
  // is open" make-up days count only once someone is marked or finishes that day. A month with no fixed
  // schedule (Phase 4, camp) falls back to the days that were actually run.
  const scheduled = Object.keys(CAL).filter((d) => d >= monthStart && d <= monthEnd && (CAL[d][1] !== "c" || countedSet.has(d)));
  const monthDays = scheduled.length ? scheduled.sort() : rollCallDays;
  const tally = athletes.map((a) => {
    const multi = a.trainingTrack === "MULTI_SPORT";
    let creditedDays = 0;
    let roomDays = 0;
    let appOnlyDays = 0;
    let countedDays = 0;
    const weekCounted = new Map<string, number>();
    const weekCredited = new Map<string, number>();
    for (const d of monthDays) {
      const capped = multi && twoDayWeek(d);
      const wk = mondayOf(d);
      if (capped) {
        const n = weekCounted.get(wk) ?? 0;
        weekCounted.set(wk, n + 1);
        if (n < 2) countedDays++;
      } else countedDays++;
      const mark = markByAthleteDay.get(`${a.id}|${d}`);
      const done = appStateByDay.get(d)?.get(a.id) === "complete";
      if (mark === false || (mark !== true && !done)) continue;
      if (capped) {
        const c = weekCredited.get(wk) ?? 0;
        if (c >= 2) continue;
        weekCredited.set(wk, c + 1);
      }
      creditedDays++;
      if (mark === true) roomDays++;
      else appOnlyDays++;
    }
    return { id: a.id, name: a.name, creditedDays, countedDays, roomDays, appOnlyDays };
  });

  // ---- Weekly training log: each athlete's scheduled sessions for a week against what they did.
  // Loggable weeks: the plan days the athlete is scheduled for, judged from their own logging (Done = every
  // required item, Partial = some logged). Test weeks: each lift due, counted when a test is entered inside the
  // week. Phase 0 sessions are display-only, so there a coach's Present mark on the session date is what counts.
  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  const curTrack = state?.trackKey ?? "phase1";
  const curWeek = state?.week ?? 1;
  const logTrack = getTrack(searchParams.t ?? "") ?? getTrack(curTrack);
  const logKey = logTrack?.key ?? curTrack;
  const maxWeek = logTrack?.periods.length ?? 1;
  let logWeek = Number(searchParams.w);
  if (!Number.isInteger(logWeek) || logWeek < 1) logWeek = logKey === curTrack ? curWeek : 1;
  logWeek = Math.min(logWeek, maxWeek);
  const logPeriod = getPeriod(logKey, logWeek);
  const logInfo = weekInfo(logKey, logWeek);

  type Chip = { label: string; title: string; state: "done" | "partial" | "none" };
  const MONTH: Record<string, number> = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  const pad = (n: number) => String(n).padStart(2, "0");

  let allMarks: { athleteId: string; date: string; present: boolean }[] = [];
  try {
    allMarks = await prisma.attendance.findMany({ where: { athleteId: { in: ids } }, select: { athleteId: true, date: true, present: true } });
  } catch {
    allMarks = [];
  }
  const markKey = new Map<string, boolean>();
  for (const m of allMarks) markKey.set(`${m.athleteId}|${m.date}`, m.present);

  // A coach-entered speed or shuttle time on a test day is proof the athlete was there.
  const sprintOn = new Set<string>(); // `${athleteId}|${date}`
  try {
    const t = sprintTable();
    if (t) {
      const rs: { athleteId: string; date: string }[] = await t.findMany({ where: { athleteId: { in: ids } }, select: { athleteId: true, date: true } });
      for (const r of rs) sprintOn.add(`${r.athleteId}|${r.date}`);
    }
  } catch {
    /* table not created yet */
  }

  const trackRows = logKey === "phase0" ? [] : await prisma.setLog.findMany({ where: { athleteId: { in: ids }, trackKey: logKey, week: { lte: logWeek } } });
  const rowsByAthleteWeek = new Map<string, any[]>();
  for (const r of trackRows) {
    const k = `${r.athleteId}|${r.week}`;
    (rowsByAthleteWeek.get(k) ?? rowsByAthleteWeek.set(k, []).get(k)!).push(r);
  }

  function chipsFor(a: (typeof athletes)[number], i: number): Chip[] {
    if (logKey === "phase0") {
      const w = PHASE0_WEEKS[i - 1];
      if (!w) return [];
      const year = w.dates.match(/(\d{4})$/)?.[1];
      const cancelled = ((phaseCal as any).cancelled ?? {}) as Record<string, string>;
      const isoOf = (day: string) => {
        const m = day.match(/^(\w+),\s+([A-Z][a-z]{2}) (\d{1,2})$/);
        return year && m && MONTH[m[2]] ? `${year}-${pad(MONTH[m[2]])}-${pad(Number(m[3]))}` : null;
      };
      // A cancelled session (e.g. Fri Dec 11, wrestling tournament) is not one of the week's sessions.
      return w.days.filter((d) => { const iso = isoOf(d.day); return !(iso && cancelled[iso]); }).map((d) => {
        const m = d.day.match(/^(\w+),\s+([A-Z][a-z]{2}) (\d{1,2})$/);
        const iso = isoOf(d.day);
        const mark = iso ? markKey.get(`${a.id}|${iso}`) : undefined;
        const home = m ? homeDoneSession.has(`${a.id}|phase0|${i}|${m[1]}`) : false;
        return { label: m ? m[1].slice(0, 3) : d.day, title: d.day + (mark === false ? " (marked absent)" : mark === true ? " (marked present)" : home ? " (done at home)" : ""), state: mark === true || (mark !== false && home) ? "done" : "none" } as Chip;
      });
    }
    const out: Chip[] = [];
    const period = getPeriod(logKey, i);
    const rng = weekRangeISO(logKey, i);
    if (isTestPeriod(period) && rng) {
      const end = addDaysISO(rng.end, 2);
      for (const l of LIFTS) {
        const mode = (period?.lifts?.[l.key] as any)?.mode;
        if (mode !== "test" && mode !== "retest") continue;
        if (l.key === "pullup" && a.pullupTrack !== "WEIGHTED") continue;
        const got = (byAthleteTests.get(a.id) ?? []).some((t: any) => t.lift === l.key && t.date >= rng.start && t.date <= end);
        out.push({ label: l.label, title: `${l.label} test`, state: got ? "done" : "none" });
      }
    }
    let days: ReturnType<typeof buildPlanDays> = [];
    try {
      days = buildPlanDays({ trackKey: logKey, period, variant: (a.trainingTrack ?? "FULL") as TrainingTrack, pullupMode: (a.pullupTrack ?? "BODYWEIGHT") as PullupMode, position: a.position }).filter((d) => !d.isTest);
    } catch {
      days = [];
    }
    const mine = rowsByAthleteWeek.get(`${a.id}|${i}`) ?? [];
    // Present marks this week on scheduled dates, for plan days not tied to a weekday (Multi-Sport "Track Day 1/2"):
    // the n-th such day counts as done once the athlete has n Present marks in the week.
    const wk = weekRangeISO(logKey, i);
    let floatingPresent = 0;
    if (wk) for (let k = 0; k < 7; k++) {
      const iso = addDaysISO(wk.start, k);
      if (iso > wk.end) break;
      if (rollCallDayFor(iso) && markKey.get(`${a.id}|${iso}`) === true) floatingPresent++;
    }
    let floatingSeen = 0;
    for (const d of days) {
      const prog = dayProgress(d, mine.filter((r: any) => r.planDay === d.day));
      const label = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(d.day) ? d.day.slice(0, 3) : d.day;
      // The date this plan day actually ran (closure weeks move Monday's Day A to Tuesday).
      const iso = dateOfPlanDay(logKey, i, d.day);
      const mark = iso ? markKey.get(`${a.id}|${iso}`) : undefined;
      const markNote = mark === false ? " - marked absent" : mark === true ? " - marked present" : "";
      if (prog.total === 0) {
        // Coach-run day: nothing to log, so the coach's roll call (or a time entered that day) is the record.
        const timed = iso ? sprintOn.has(`${a.id}|${iso}`) : false;
        out.push({
          label,
          title: `${d.day}${d.title ? ` - ${d.title}` : ""} (coach-run)${markNote || (timed ? " - time entered" : "")}`,
          state: mark !== false && (mark === true || timed) ? "done" : "none",
        });
        continue;
      }
      // Lifting day: a coach's Present mark counts (athletes without a phone), an Absent mark overrides the log.
      let present = mark === true;
      if (!iso) present = ++floatingSeen <= floatingPresent;
      const home = homeDoneSession.has(`${a.id}|${logKey}|${i}|${d.day}`);
      out.push({
        label,
        title: (d.title ? `${d.day} - ${d.title}` : d.day) + (markNote || (present ? " - marked present" : "")),
        state: mark === false ? "none" : present || prog.complete || home ? "done" : prog.started ? "partial" : "none",
      });
    }
    return out;
  }

  // Prep sessions show all four days, but a Multi-Sport athlete is scheduled for any 2 of them, as in Phase 1.
  const PREP_MULTI_SPORT_DAYS = 2;
  const weekCount = (a: (typeof athletes)[number], cs: Chip[]) => {
    const target = logKey === "phase0" && a.trainingTrack === "MULTI_SPORT" ? Math.min(PREP_MULTI_SPORT_DAYS, cs.length) : cs.length;
    return { target, done: Math.min(cs.filter((c) => c.state === "done").length, target) };
  };
  const logRows = athletes.map((a) => {
    const thisWeek = chipsFor(a, logWeek);
    const cur = weekCount(a, thisWeek);
    let sched = 0;
    let done = 0;
    for (let i = 1; i <= logWeek; i++) {
      const w = i === logWeek ? cur : weekCount(a, chipsFor(a, i));
      sched += w.target;
      done += w.done;
    }
    return { id: a.id, name: a.name, thisWeek, weekDone: cur.done, weekSched: cur.target, sched, done };
  });
  const logHref = (w: number) => `/coach/attendance?t=${logKey}&w=${w}`;

  const coachDay = rollCallDayFor(date);
  const prevCoach = nextRollCallDate(date, -1);
  const nextCoach = nextRollCallDate(date, 1);
  const label = new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const monthLabel = new Date(monthStart + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

  return (
    <div>
      <NavBar role="COACH" name={coach.name} />
      <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-5">
        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base">
              Training log: {logTrack?.name ?? logKey} &middot; {logPeriod?.label ?? `Week ${logWeek}`}
              {logInfo ? ` (${logInfo.dates})` : ""}
            </h3>
            <div className="flex items-center gap-2">
              {logWeek > 1 && <Link href={logHref(logWeek - 1)} className="text-sm border border-line rounded-md px-3 py-1.5">&larr; Prev week</Link>}
              <Link href="/coach/attendance" className="text-sm border border-line rounded-md px-3 py-1.5">This week</Link>
              {logWeek < maxWeek && <Link href={logHref(logWeek + 1)} className="text-sm border border-line rounded-md px-3 py-1.5">Next week &rarr;</Link>}
            </div>
          </div>
          <p className="text-sm text-muted my-2">
            Each athlete&rsquo;s scheduled sessions this week, from what they log in the app: <span className="text-good font-semibold">Done</span> = every
            item logged, <span className="text-warning font-semibold">Partial</span> = some logged. A coach&rsquo;s Present mark in the roll call below also counts a day as done (for
            athletes without a phone), and an Absent mark overrides what was logged. Coach-run days (Phase 3&rsquo;s Tuesday and
            Thursday field days and the test and makeup days) have nothing to log, so they count only from the roll call, or from a time entered on the
            Speed tab that day. Multi-Sport athletes count against 2 Prep sessions a week (any 2 of the 4).
          </p>
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-muted uppercase text-xs tracking-wide">
                  <th className="py-1.5 pr-3">Athlete</th>
                  <th className="py-1.5 pr-3">This week</th>
                  <th className="py-1.5 pr-3">Done</th>
                </tr>
              </thead>
              <tbody>
                {logRows.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                      <Link href={`/coach/athletes/${r.id}`} className="hover:text-accent hover:underline">{r.name}</Link>
                    </td>
                    <td className="py-1.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {r.thisWeek.length === 0 && <span className="text-muted text-xs">Nothing scheduled</span>}
                        {r.thisWeek.map((c, i) => (
                          <span
                            key={i}
                            title={c.title}
                            className={`text-xs rounded-full px-2 py-0.5 border ${
                              c.state === "done" ? "border-good bg-good-bg text-good" : c.state === "partial" ? "border-warning bg-warning-bg text-warning" : "border-line text-muted"
                            }`}
                          >
                            {c.label}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-1.5 pr-3 num whitespace-nowrap">
                      {r.weekSched ? `${r.weekDone} of ${r.weekSched} (${Math.round((r.weekDone / r.weekSched) * 100)}%)` : "\u2014"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg">Daily roll call</h2>
            <div className="flex items-center gap-2">
              {prevCoach && <Link href={`/coach/attendance?d=${prevCoach}`} className="text-sm border border-line rounded-md px-3 py-1.5">&larr; Prev session</Link>}
              <Link href="/coach/attendance" className="text-sm border border-line rounded-md px-3 py-1.5">Today</Link>
              {nextCoach && <Link href={`/coach/attendance?d=${nextCoach}`} className="text-sm border border-line rounded-md px-3 py-1.5">Next session &rarr;</Link>}
            </div>
          </div>
          <div className="font-semibold">{label}</div>
          {marks == null && (
            <div className="text-sm rounded-md border border-danger bg-danger-bg px-3 py-2">
              The attendance table doesn&rsquo;t exist yet. Run `npx prisma db push` once, then reload.
            </div>
          )}
          {coachDay ? (
            <>
              <div className="text-sm rounded-md border border-accent px-3 py-2">
                {coachDay.coachRun ? (
                  <>
                    <span className="font-semibold">Coach-run day:</span> {coachDay.title}. Nothing for athletes to log today, so your roll call is the record.
                  </>
                ) : (
                  <>
                    <span className="font-semibold">Scheduled:</span> {coachDay.title}. Mark Present for everyone in the weight room. Anyone who finishes
                    the day in the app without a Present mark is credited as training outside the weight room.
                  </>
                )}
              </div>
              <AttendanceRoster date={date} rows={rows} />
              <p className="text-xs text-muted">
                Roll call is offered on every scheduled session date (Pre-Testing Prep, Phases 1-3, the Phase 2-3 Bridge). A Present mark credits the day;
                an Absent mark overrides anything logged. Phase 4 and the Camp Bridge have no fixed dates yet, so they have no roll call. Out-of-season
                sessions are voluntary under the program&rsquo;s own rules; confirm with the AD that keeping attendance for them is fine.
              </p>
            </>
          ) : (
            <div className="text-sm text-muted rounded-md border border-line px-3 py-3">
              No session is scheduled on this date, so there is no roll call.
              {nextCoach && (
                <>
                  {" "}Next session:{" "}
                  <Link href={`/coach/attendance?d=${nextCoach}`} className="text-accent font-semibold">
                    {new Date(nextCoach + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                  </Link>
                  .
                </>
              )}
            </div>
          )}
        </div>

        <div className="bg-surface border border-line rounded-xl p-4">
          <h3 className="text-base mb-1">{monthLabel} roll-call tally</h3>
          <p className="text-sm text-muted mb-3">
            {monthDays.length} session{monthDays.length === 1 ? "" : "s"} this month, counted the same way as the weekly table above.
            A session counts when a coach marks it present (weight room), or when it is finished in the app without a Present mark (outside the weight room, including At Home days). &ldquo;{monthLabel}&rdquo; = sessions credited this month of the month&rsquo;s scheduled sessions. Multi-Sport athletes count 2 sessions a week in
            Prep and Phase 1-2 training weeks; test days count in full.
          </p>
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-muted uppercase text-xs tracking-wide">
                  <th className="py-1.5 pr-3">Athlete</th>
                  <th className="py-1.5 pr-3">{monthLabel}</th>
                  <th className="py-1.5 pr-3">Weight room</th>
                  <th className="py-1.5 pr-3">App (outside)</th>
                </tr>
              </thead>
              <tbody>
                {tally.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                      <Link href={`/coach/athletes/${t.id}`} className="hover:text-accent hover:underline">{t.name}</Link>
                    </td>
                    <td className="py-1.5 pr-3 num whitespace-nowrap">
                      {t.countedDays ? `${t.creditedDays} of ${t.countedDays} (${Math.round((t.creditedDays / t.countedDays) * 100)}%)` : "—"}
                    </td>
                    <td className="py-1.5 pr-3 num whitespace-nowrap">{t.roomDays}</td>
                    <td className="py-1.5 pr-3 num whitespace-nowrap">{t.appOnlyDays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-3 text-sm">
            <Link href={`/coach/attendance?d=${addDaysISO(monthStart, -1)}`} className="text-accent font-semibold">&larr; Previous month</Link>
            <Link href={`/coach/attendance?d=${addDaysISO(`${month}-28`, 7).slice(0, 7)}-01`} className="text-accent font-semibold">Next month &rarr;</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
