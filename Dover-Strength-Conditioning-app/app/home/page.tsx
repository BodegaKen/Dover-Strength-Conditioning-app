import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getPeriod, getTrack } from "@/lib/prescription";
import { buildPlanDays, isTestPeriod, type TrainingTrack, type PullupMode } from "@/lib/plan";
import { weekInfo } from "@/lib/schedule";
import { todayISO } from "@/lib/calc";
import { buildHomeDay, homeCovered, homeRowsFor, HOME_EFFORT, HOME_SAFETY, isHomeVersion, type HomeVersion } from "@/lib/homePlan";
import NavBar from "@/components/NavBar";
import HomeWeek, { type HomeDayView } from "./HomeWeek";

// At Home: the athlete's own plan days for the team's current week, each station swapped for its
// dumbbell or no-equipment version (lib/homePlan.ts). Logs go to HomeLog only.
// ?preview=phase1-2 shows any Phase 1/2 week display-only (no logging), so a coach can check the content
// before the team reaches it.
export default async function HomePage({ searchParams: spP }: { searchParams: Promise<{ preview?: string }> }) {
  const sp = await spP;
  const session = await getSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!user) redirect("/login");
  if (user.mustChangePin) redirect("/change-pin");

  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  let trackKey = state?.trackKey ?? "phase1";
  let week = state?.week ?? 1;
  const pm = /^(phase[12])-(\d{1,2})$/.exec(sp.preview ?? "");
  const preview = !!pm && (pm[1] !== trackKey || Number(pm[2]) !== week);
  if (pm) {
    trackKey = pm[1];
    week = Number(pm[2]);
  }
  const readOnly = preview || user.role !== "PLAYER";
  const track = getTrack(trackKey);
  const period = getPeriod(trackKey, week);
  const info = weekInfo(trackKey, week);
  const role = user.role === "COACH" ? "COACH" : "PLAYER";

  const shell = (children: React.ReactNode) => (
    <div>
      <NavBar role={role} name={user.name} />
      <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-5">{children}</main>
    </div>
  );

  if (!homeCovered(trackKey) || !period) {
    return shell(
      <div className="bg-surface border border-line rounded-xl p-4">
        <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">At Home</div>
        <h2 className="text-lg mt-0.5">No at-home version this week</h2>
        <p className="text-sm mt-2">
          {trackKey === "phase0"
            ? "The at-home version of your day starts with Phase 1's first training week, the week after Testing Week. Until then, follow This Week."
            : "The at-home version covers Phase 1 and Phase 2 lift days. Follow This Week."}
        </p>
      </div>
    );
  }
  if (isTestPeriod(period)) {
    return shell(
      <div className="bg-surface border border-line rounded-xl p-4">
        <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">At Home</div>
        <h2 className="text-lg mt-0.5">{period.label}</h2>
        <p className="text-sm mt-2">Testing Week is done at school with a coach. The at-home version starts next week.</p>
      </div>
    );
  }

  const variant = (user.trainingTrack ?? "FULL") as TrainingTrack;
  const pullupMode = (user.pullupTrack ?? "BODYWEIGHT") as PullupMode;
  const planDays = buildPlanDays({ trackKey, period, variant, pullupMode, position: user.position }).filter((d) => !d.isTest);

  const [schoolRows, home] = await Promise.all([
    readOnly ? Promise.resolve([]) : prisma.setLog.findMany({ where: { athleteId: user.id, trackKey, week }, select: { planDay: true } }),
    readOnly ? Promise.resolve({ ok: true as const, rows: [] }) : homeRowsFor({ athleteId: user.id, trackKey, week }),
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
      versions: { DUMBBELL: buildHomeDay(d, "DUMBBELL"), BODYWEIGHT: buildHomeDay(d, "BODYWEIGHT") },
      rows: rows.map((r) => ({ item: r.item, setNumber: r.setNumber, weight: r.weight, reps: r.reps })),
    };
  });

  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const todayName = weekdays[new Date(todayISO() + "T00:00:00").getDay()];

  return shell(
    <>
      <div className="bg-surface border border-line rounded-xl p-4">
        <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">At Home &middot; {track?.name ?? "Program"}</div>
        <h2 className="text-lg mt-0.5">{period.label}</h2>
        {info?.dates && <div className="text-sm text-muted mt-0.5">{info.dates}</div>}
        <p className="text-sm mt-2">Can&rsquo;t make the weight room? Do your day here. Same days and sets as This Week, done with what you have.</p>
        <p className="text-xs text-muted mt-2">{HOME_EFFORT}</p>
        <p className="text-xs text-muted mt-1">{HOME_SAFETY}</p>
        {preview && <p className="text-sm text-warning mt-2">Preview of {track?.name} week {week}: display only, nothing is saved.</p>}
        {!home.ok && <p className="text-sm text-warning mt-2">At Home logging isn&rsquo;t switched on yet. Tell your coach.</p>}
      </div>
      <HomeWeek days={days} readOnly={readOnly || !home.ok} todayName={todayName} />
    </>
  );
}
