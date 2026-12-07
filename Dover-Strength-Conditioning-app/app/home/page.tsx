import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getPeriod, getTrack } from "@/lib/prescription";
import { isTestPeriod } from "@/lib/plan";
import { weekInfo } from "@/lib/schedule";
import { phase0Week } from "@/lib/phase0";
import { todayISO } from "@/lib/calc";
import {
  buildHomeDay,
  homePlanDays,
  homeRowsFor,
  homeEffort,
  HOME_SAFETY,
  isHomeVersion,
  gymLoggable,
  prepWeekOf,
  type HomeVersion,
} from "@/lib/homePlan";
import NavBar from "@/components/NavBar";
import HomeWeek, { type HomeDayView } from "./HomeWeek";

// At Home: the athlete's own lift days for the team's current week, each station swapped for its dumbbell or
// no-equipment version (lib/homePlan.ts). Covers Prep (Phase 0 Weeks 6-7), Phase 1, Phase 2 and the Phase 2-3
// Bridge. Logs go to HomeLog only.
// ?preview=phase1-2 (or phase0-7, phase2-3, bridge_2_3-1) shows that week display-only, nothing saved, so a
// coach can check content the team has not reached yet.
export default async function HomePage({ searchParams: spP }: { searchParams: Promise<{ preview?: string; athlete?: string }> }) {
  const sp = await spP;
  const session = await getSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!user) redirect("/login");
  if (user.mustChangePin) redirect("/change-pin");

  // A coach can open any athlete's at-home week from the coach athlete page (?athlete=<id>): that athlete's
  // lane and track, with what they logged, read-only. Without it a coach sees the plain week (no lane).
  const isCoach = user.role === "COACH";
  const viewed =
    isCoach && sp.athlete ? await prisma.user.findUnique({ where: { id: sp.athlete } }) : null;
  const target = viewed && viewed.role === "PLAYER" ? viewed : user;

  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  let trackKey = state?.trackKey ?? "phase1";
  let week = state?.week ?? 1;
  const pm = /^(phase[012]|bridge_2_3)-(\d{1,2})$/.exec(sp.preview ?? "");
  const preview = !!pm && (pm[1] !== trackKey || Number(pm[2]) !== week);
  if (pm) {
    trackKey = pm[1];
    week = Number(pm[2]);
  }
  const readOnly = preview || user.role !== "PLAYER";
  const track = getTrack(trackKey);
  const prepWeek = prepWeekOf(trackKey, week);
  const p0 = trackKey === "phase0" ? phase0Week(week, target.position ?? null) : null;
  const period = getPeriod(trackKey, week);
  const info = weekInfo(trackKey, week);
  const role = user.role === "COACH" ? "COACH" : "PLAYER";
  const weekLabel = p0?.label ?? period?.label ?? "This week";
  const weekDates = p0?.dates ?? info?.dates;

  const shell = (children: React.ReactNode) => (
    <div>
      <NavBar role={role} name={user.name} />
      <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-5">{children}</main>
    </div>
  );
  const none = (why: string) =>
    shell(
      <div className="bg-surface border border-line rounded-xl p-4">
        <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">At Home</div>
        <h2 className="text-lg mt-0.5">{weekLabel}</h2>
        {weekDates && <div className="text-sm text-muted mt-0.5">{weekDates}</div>}
        <p className="text-sm mt-2">No home day this week. {why}</p>
        {preview && <p className="text-sm text-warning mt-2">Preview: display only.</p>}
      </div>
    );

  const planDays = homePlanDays(trackKey, week, target);
  if (!planDays || planDays.length === 0) {
    if (trackKey === "phase0") return none("Recovery week: no sessions.");
    if (period && isTestPeriod(period)) return none("Testing is done at school with a coach.");
    return none("Follow This Week.");
  }

  const [schoolRows, home] = await Promise.all([
    preview || target.role !== "PLAYER" || trackKey === "phase0"
      ? Promise.resolve([] as { planDay: string }[])
      : prisma.setLog.findMany({ where: { athleteId: target.id, trackKey, week }, select: { planDay: true } }),
    preview || target.role !== "PLAYER" ? Promise.resolve({ ok: true as const, rows: [] }) : homeRowsFor({ athleteId: target.id, trackKey, week }),
  ]);
  const schoolDays = new Set(schoolRows.map((r) => r.planDay));
  const homeRows = home.ok ? home.rows : [];

  const days: HomeDayView[] = planDays.map((d) => {
    const rows = homeRows.filter((r) => r.planDay === d.day);
    const used = rows.find((r) => isHomeVersion(r.version))?.version as HomeVersion | undefined;
    return {
      day: d.day,
      school: schoolDays.has(d.day),
      lockedVersion: used ?? null,
      date: rows[0]?.date ?? null,
      versions: { DUMBBELL: buildHomeDay(d, "DUMBBELL", prepWeek), BODYWEIGHT: buildHomeDay(d, "BODYWEIGHT", prepWeek), GYM: buildHomeDay(d, "GYM", prepWeek) },
      rows: rows.map((r) => ({ item: r.item, setNumber: r.setNumber, weight: r.weight, reps: r.reps })),
    };
  });

  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const todayName = weekdays[new Date(todayISO() + "T00:00:00").getDay()];

  return shell(
    <>
      <div className="bg-surface border border-line rounded-xl p-4">
        <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">At Home &middot; {track?.name ?? "Program"}</div>
        <h2 className="text-lg mt-0.5">{weekLabel}</h2>
        {weekDates && <div className="text-sm text-muted mt-0.5">{weekDates}</div>}
        {target.id !== user.id && (
          <p className="text-sm mt-2">
            Viewing <span className="font-semibold">{target.name}</span>&rsquo;s at-home week{target.position ? ` (${target.position})` : ""}. Read-only.{" "}
            <a href={`/coach/athletes/${target.id}`} className="text-accent font-semibold">Back to {target.name}</a>
          </p>
        )}
        {isCoach && target.id === user.id && (
          <p className="text-sm mt-2">Coach view: the plain week. Open a player from the roster and tap At-home workout to see their lane and what they logged.</p>
        )}
        <p className="text-sm mt-2">Can&rsquo;t make the weight room? Do your day here. Same days as This Week, done with what you have.{gymLoggable(trackKey, week) ? " Full gym: the weight-room day for a home gym or a local gym." : ""}</p>
        <p className="text-xs text-muted mt-2">{homeEffort(trackKey, week)}</p>
        <p className="text-xs text-muted mt-1">{HOME_SAFETY}</p>
        {preview && <p className="text-sm text-warning mt-2">Preview of {track?.name ?? trackKey} {weekLabel}: display only, nothing is saved.</p>}
        {!home.ok && !isCoach && <p className="text-sm text-warning mt-2">At Home logging isn&rsquo;t switched on yet. Tell your coach.</p>}
      </div>
      <HomeWeek days={days} readOnly={readOnly || !home.ok} todayName={todayName} showGym={gymLoggable(trackKey, week)} />
    </>
  );
}
