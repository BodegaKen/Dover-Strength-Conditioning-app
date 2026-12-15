import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import NavBar from "@/components/NavBar";
import MonthCalendar from "@/components/MonthCalendar";
import DayCards from "@/components/DayCards";
import LogForms from "@/app/dashboard/LogForms";
import EntryActions from "./EntryActions";
import RepTestDelete from "./RepTestDelete";
import { repTestsFor, PULLUP_WEIGHTED_AT } from "@/lib/repTests";
import ProfileEditor from "./ProfileEditor";
import { getCalendarData } from "@/lib/calendar";
import { getPeriod, getTrack } from "@/lib/prescription";
import { buildPlanDays, isTestPeriod, type TrainingTrack, type PullupMode } from "@/lib/plan";
import { weekInfo } from "@/lib/schedule";
import Phase0Days from "@/components/Phase0Days";
import HomeWeek from "@/app/home/HomeWeek";
import { homeDayViews } from "@/lib/homeViews";
import { phase0Week } from "@/lib/phase0";
import { prepWeekOf } from "@/lib/homePlan";
import { homeRowsFor, summarizeHomeDays, VERSION_LABEL } from "@/lib/homePlan";
import LiftTrend from "@/components/LiftTrend";
import { onLeaderboard } from "@/lib/privateAccounts";
import { LIFTS, LIFT_LABEL, computeLoadStats, acwrStatus, addDaysISO, todayISO, shownE1RM } from "@/lib/calc";
import type { AthleteRecord, TestEntryRecord, SessionEntryRecord } from "@/lib/types";

function mondayOf(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  return addDaysISO(iso, diff);
}

function fmtDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

type ActivityRow =
  | { kind: "session"; id: string; date: string; type: string; rpe: number; durationMin: number; load: number }
  | { kind: "test"; id: string; date: string; lift: string; fiveRM: number; e1RM: number; bodyweightAtTest: number | null };

export default async function AthleteDetailPage({
  params: paramsP,
  searchParams: searchParamsP,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ m?: string; edit?: string }>;
}) {
  const params = await paramsP;
  const searchParams = await searchParamsP;
  const session = await getSession();
  if (!session) redirect("/login");
  const coach = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!coach || coach.role !== "COACH") redirect("/dashboard");

  const athlete: AthleteRecord | null = await prisma.user.findUnique({ where: { id: params.id } });

  if (!athlete || athlete.role !== "PLAYER") {
    return (
      <div>
        <NavBar role="COACH" name={coach.name} />
        <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-4">
          <Link href="/coach" className="text-sm text-accent font-semibold">
            &larr; Back to Coach dashboard
          </Link>
          <p className="text-muted">Athlete not found.</p>
        </main>
      </div>
    );
  }

  const tests: TestEntryRecord[] = await prisma.testEntry.findMany({
    where: { athleteId: athlete.id },
    orderBy: [{ date: "desc" }, { enteredAt: "desc" }], // same-date entries: the newest one counts
  });
  const sessions: SessionEntryRecord[] = await prisma.sessionEntry.findMany({
    where: { athleteId: athlete.id },
    orderBy: { date: "desc" },
  });

  const calendarData = await getCalendarData(athlete.id);
  // At Home tab: home days this athlete logged (display only; empty until the HomeLog table exists).
  const homeRes = await homeRowsFor({ athleteId: athlete.id });
  const homeDays = homeRes.ok ? summarizeHomeDays(athlete, homeRes.rows) : [];
  const calMonth = /^\d{4}-\d{2}$/.test(searchParams?.m ?? "") ? (searchParams.m as string) : todayISO().slice(0, 7);

  // latestShown is what the "current numbers" panel displays (pull-up as added weight);
  // latestByLift keeps the stored values, which the log forms need (pull-up = total load).
  const latestShown: Record<string, number> = {};
  for (const t of tests) {
    if (!(t.lift in latestShown)) latestShown[t.lift] = shownE1RM(t.lift, t.e1RM, t.bodyweightAtTest);
  }
  // Progress per lift, oldest first, shown as a small trend under each current number (same values as /progress).
  // Bodyweight pull-up rep tests (under the 8-rep line); empty before `prisma db push`.
  const repRes = await repTestsFor({ athleteId: athlete.id });
  const repTests = repRes.ok ? repRes.rows : [];
  const lastRep = repTests[repTests.length - 1];
  const trendByLift: Record<string, { date: string; value: number }[]> = {};
  for (const t of [...tests].reverse()) {
    (trendByLift[t.lift] ??= []).push({ date: t.date, value: shownE1RM(t.lift, t.e1RM, t.bodyweightAtTest) });
  }
  const latestByLift: Record<string, number> = {};
  for (const t of tests) {
    if (!(t.lift in latestByLift)) latestByLift[t.lift] = t.e1RM;
  }

  // This week's plan for this athlete (coach can edit what they logged).
  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  const trackKey = state?.trackKey ?? "phase1";
  const week = state?.week ?? 1;
  // Prep: the athlete's loggable This Week (day buttons), read-only, with what they logged.
  const prepLog = prepWeekOf(trackKey, week) ? await homeDayViews(athlete, trackKey, week, ["GYM"], true) : null;
  const p0w = trackKey === "phase0" ? phase0Week(week, athlete.position ?? null) : null;
  const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const todayName = weekdayNames[(new Date(todayISO() + "T00:00:00").getDay() + 6) % 7];
  const period = getPeriod(trackKey, week);
  const planDays = buildPlanDays({
    trackKey,
    period,
    variant: (athlete.trainingTrack ?? "FULL") as TrainingTrack,
    pullupMode: (athlete.pullupTrack ?? "BODYWEIGHT") as PullupMode,
    position: athlete.position,
  }).filter((d) => !d.isTest);
  const setRows = await prisma.setLog.findMany({ where: { athleteId: athlete.id, trackKey, week } });
  const latestFull: Record<string, { e1RM: number; fiveRM: number }> = {};
  for (const t of tests) if (!(t.lift in latestFull)) latestFull[t.lift] = { e1RM: t.e1RM, fiveRM: t.fiveRM };
  const winfo = weekInfo(trackKey, week);

  const stats = computeLoadStats(sessions.map((s) => ({ date: s.date, load: s.load })));
  const status = acwrStatus(stats);

  // Merge tests + sessions into one activity feed, grouped by week (Mon-Sun),
  // so the coach can see exactly what this athlete did on a given day or
  // across a given week, not just their latest numbers.
  const activity: ActivityRow[] = [
    ...sessions.map(
      (s): ActivityRow => ({
        kind: "session",
        id: s.id,
        date: s.date,
        type: s.type,
        rpe: s.rpe,
        durationMin: s.durationMin,
        load: s.load,
      })
    ),
    ...tests.map(
      (t): ActivityRow => ({
        kind: "test",
        id: t.id,
        date: t.date,
        lift: t.lift,
        fiveRM: t.fiveRM,
        e1RM: t.e1RM,
        bodyweightAtTest: t.bodyweightAtTest ?? null,
      })
    ),
  ];

  const weekMap = new Map<string, ActivityRow[]>();
  for (const row of activity) {
    const wk = mondayOf(row.date);
    if (!weekMap.has(wk)) weekMap.set(wk, []);
    weekMap.get(wk)!.push(row);
  }

  const currentWeekStart = mondayOf(todayISO());
  const weeks = Array.from(weekMap.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1)) // most recent week first
    .map(([weekStart, rows]) => ({
      weekStart,
      isCurrent: weekStart === currentWeekStart,
      totalLoad: rows.reduce((s, r) => s + (r.kind === "session" ? r.load : 0), 0),
      rows: rows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    }));

  return (
    <div>
      <NavBar role="COACH" name={coach.name} />
      <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-5">
        <Link href="/coach" className="text-sm text-accent font-semibold">
          &larr; Back to Coach dashboard
        </Link>

        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-xl">{athlete.name}</h2>
              <div className="text-sm text-muted mt-1">
                @{athlete.username}
                {athlete.gradYear ? ` · Class of ${athlete.gradYear}` : ""}
                {athlete.position ? ` · ${athlete.position}` : ""}
                {athlete.bodyweight ? ` · ${athlete.bodyweight} lb` : ""}
                {athlete.trainingTrack === "MULTI_SPORT" ? " · Multi-Sport track" : " · Full track"}
                {!athlete.active ? " · Archived" : ""}
                {!onLeaderboard(athlete.id) ? " · Private (not on leaderboard)" : ""}
              </div>
            </div>
            <span
              className={`inline-block rounded-full px-3 py-1 text-xs font-bold uppercase whitespace-nowrap ${
                status.tone === "good"
                  ? "bg-good-bg text-good"
                  : status.tone === "warning"
                  ? "bg-warning-bg text-warning"
                  : status.tone === "danger"
                  ? "bg-danger-bg text-danger"
                  : "bg-line text-muted"
              }`}
            >
              {status.label}
              {stats.acwr != null ? ` · ACWR ${Math.round(stats.acwr * 100) / 100}` : ""}
            </span>
          </div>
        </div>

        <ProfileEditor
          athleteId={athlete.id}
          name={athlete.name}
          position={athlete.position}
          gradYear={athlete.gradYear}
          bodyweight={athlete.bodyweight}
          defaultOpen={searchParams?.edit === "1"}
        />

        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="flex items-baseline justify-between gap-3 mb-3 flex-wrap">
            <h3 className="text-base">Current numbers &amp; progress</h3>
            <Link href={`/home?athlete=${athlete.id}`} className="text-xs uppercase tracking-wide text-accent font-semibold">
              At-home workout &rarr;
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {LIFTS.map((l) => (
              <div key={l.key} className="rounded-md border border-line px-3 py-2">
                <div className="text-xs uppercase tracking-wide text-muted">{l.label}</div>
                <div className="num text-lg font-semibold">
                  {latestShown[l.key] != null ? (
                    `${latestShown[l.key]} lb`
                  ) : (
                    <span className="text-muted text-base">&mdash;</span>
                  )}
                </div>
                <LiftTrend series={trendByLift[l.key] ?? []} />
                {l.key === "pullup" && lastRep && (
                  <div className="text-xs text-muted mt-1">
                    Bodyweight test: <span className="num font-semibold text-fg">{lastRep.reps} reps</span> ({fmtDate(lastRep.date)})
                  </div>
                )}
              </div>
            ))}
          </div>
          {lastRep && lastRep.reps >= PULLUP_WEIGHTED_AT && athlete.pullupTrack !== "WEIGHTED" && (
            <p className="text-sm rounded-md border border-warning bg-warning-bg px-3 py-2 mt-3">
              {lastRep.reps} strict bodyweight pull-ups on {fmtDate(lastRep.date)}: 8 or more.
              {latestShown.pullup != null
                ? " A weighted 5RM is on file: switch the Pull-up track to Weighted on the Coach page roster."
                : " Next: a weighted 5RM test (Log a test max, 8 or more), then switch the Pull-up track to Weighted on the Coach page roster."}
            </p>
          )}
          {repTests.length > 0 && (
            <div className="mt-3">
              <div className="text-xs uppercase tracking-wide text-muted mb-1">Pull-up rep tests (strict bodyweight)</div>
              <ul className="text-sm flex flex-col divide-y divide-line border border-line rounded-md">
                {repTests
                  .slice()
                  .reverse()
                  .map((r) => (
                    <li key={r.id} className="px-3 py-1.5 flex items-center gap-3">
                      <span className="num">{fmtDate(r.date)}</span>
                      <span className="num font-semibold flex-1">{r.reps} reps</span>
                      <RepTestDelete id={r.id} label={`${r.reps} reps, ${fmtDate(r.date)}`} />
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <p className="text-[0.7rem] text-muted mt-2">Estimated 1RM from each test (pull-up: added weight), the same numbers the athlete sees on Progress.</p>
        </div>

        <details className="bg-surface border border-line rounded-xl">
          <summary className="p-4 cursor-pointer font-display uppercase tracking-wide text-sm">
            Enter or fix numbers for {athlete.name}
          </summary>
          <div className="px-4 pb-4 flex flex-col gap-2">
            <p className="text-sm text-muted">
              Log a test max or a session on this player&rsquo;s behalf. To correct or delete an existing entry, use Edit /
              Delete in the weekly log below.
            </p>
            <LogForms
              athleteId={athlete.id}
              currentE1RMs={Object.fromEntries(LIFTS.map((l) => [l.key, latestByLift[l.key] ?? null]))}
              bodyweight={athlete.bodyweight}
            />
          </div>
        </details>

        {trackKey === "phase0" &&
          (prepLog?.days && p0w ? (
            <div className="flex flex-col gap-3">
              <div className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-1.5">
                <div className="text-xs uppercase tracking-wide text-muted font-semibold">
                  Phase 0 &middot; {p0w.label} &middot; {p0w.title}
                </div>
                <div className="text-xs text-muted">{p0w.dates}. This is {athlete.name}&rsquo;s This Week with what they logged. Read-only.</div>
                {p0w.note && <p className="text-sm">{p0w.note}</p>}
              </div>
              <HomeWeek days={prepLog.days} readOnly todayName={todayName} versions={["GYM"]} where="week" />
            </div>
          ) : (
            <Phase0Days week={week} audience={athlete.name} position={athlete.position ?? null} />
          ))}

        {!isTestPeriod(period) && planDays.length > 0 && (
          <details className="bg-surface border border-line rounded-xl">
            <summary className="p-4 cursor-pointer font-display uppercase tracking-wide text-sm">
              This week&rsquo;s logged sets &mdash; edit for {athlete.name}
            </summary>
            <div className="px-4 pb-4 flex flex-col gap-3">
              <p className="text-sm text-muted">
                {getTrack(trackKey)?.name ?? "Program"} &middot; {period?.label}
                {winfo?.dates ? ` (${winfo.dates})` : ""}. Edits save to the date shown in each day&rsquo;s Date done field. Only
                the team&rsquo;s current week can be edited here.
              </p>
              <DayCards
                days={planDays}
                rows={setRows}
                latest={latestFull}
                dayNotes={winfo?.dayNotes}
                athleteId={athlete.id}
                bodyweight={athlete.bodyweight}
              />
            </div>
          </details>
        )}

        <div className="flex flex-col gap-2">
          <h3 className="text-base">Training calendar &amp; logged sets</h3>
          <MonthCalendar
            month={calMonth}
            data={calendarData}
            today={todayISO()}
            basePath={`/coach/athletes/${athlete.id}`}
          />
        </div>

        {homeDays.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-base">At home</h3>
            <p className="text-xs text-muted">Days done with the At Home tab. Logged apart from the weight room; never used for maxes, Progress or the leaderboard.</p>
            <div className="bg-surface border border-line rounded-xl divide-y divide-line">
              {homeDays.map((h) => (
                <div key={`${h.trackKey}|${h.week}|${h.planDay}|${h.version}`} className="px-3 py-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="num">{fmtDate(h.date)}</span>
                  <span className="text-muted">
                    {h.trackKey === "phase0"
                      ? `Prep Week ${h.week - 5}`
                      : `${h.trackKey === "phase1" ? "Phase 1" : h.trackKey === "phase2" ? "Phase 2" : h.trackKey === "bridge_2_3" ? "Bridge" : h.trackKey} week ${h.week}`}
                    , {h.planDay}
                  </span>
                  <span className="flex-1" />
                  <span className="text-xs rounded-full px-2.5 py-1 border border-accent text-accent">{h.version === "GYM" ? "This Week (Prep)" : `At home - ${VERSION_LABEL[h.version]}`}</span>
                  <span className={`text-xs rounded-full px-2.5 py-1 border ${h.complete ? "border-good bg-good-bg text-good" : "border-warning bg-warning-bg text-warning"}`}>
                    {h.complete ? "✓ Complete" : `${h.done}/${h.total}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-4">
          <h3 className="text-base">Weekly log (max tests &amp; session RPE)</h3>
          {weeks.length === 0 && (
            <p className="text-sm text-muted">No tests or sessions logged yet.</p>
          )}
          {weeks.map((w) => (
            <div key={w.weekStart} className="bg-surface border border-line rounded-xl p-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h4 className="text-sm font-semibold uppercase tracking-wide">
                  {w.isCurrent ? "This week" : `Week of ${fmtDate(w.weekStart)}`}
                </h4>
                {w.totalLoad > 0 && (
                  <span className="num text-sm text-muted">Total load {Math.round(w.totalLoad)}</span>
                )}
              </div>
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-muted uppercase text-xs tracking-wide">
                      <th className="py-1.5 pr-3">Date</th>
                      <th className="py-1.5 pr-3">Entry</th>
                      <th className="py-1.5 pr-3">Detail</th>
                      <th className="py-1.5 pr-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {w.rows.map((r, i) => (
                      <tr key={r.id ?? i} className="border-t border-line">
                        <td className="py-2 pr-3 whitespace-nowrap num">{fmtDate(r.date)}</td>
                        {r.kind === "session" ? (
                          <>
                            <td className="py-2 pr-3 whitespace-nowrap">{cap(r.type)}</td>
                            <td className="py-2 pr-3 num whitespace-nowrap">
                              RPE {r.rpe} · {r.durationMin} min · load {Math.round(r.load)}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-2 pr-3 whitespace-nowrap">{LIFT_LABEL[r.lift] ?? r.lift} test</td>
                            <td className="py-2 pr-3 num whitespace-nowrap">
                              {r.lift === "pullup"
                                ? `5RM +${r.fiveRM} added \u2192 total-load e1RM ${r.e1RM}`
                                : `5RM ${r.fiveRM} \u2192 e1RM ${r.e1RM}`}
                            </td>
                          </>
                        )}
                        <td className="py-2 pr-3">
                          {r.kind === "session" ? (
                            <EntryActions kind="session" id={r.id} type={r.type} rpe={r.rpe} durationMin={r.durationMin} date={r.date} />
                          ) : (
                            <EntryActions
                              kind="test"
                              id={r.id}
                              lift={r.lift}
                              fiveRM={r.fiveRM}
                              bodyweight={r.bodyweightAtTest ?? athlete.bodyweight ?? null}
                              date={r.date}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
