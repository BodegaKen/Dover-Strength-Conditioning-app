import { prisma } from "./db";
import { buildHomeDay, homePlanDays, homeRowsFor, isHomeVersion, prepWeekOf, type HomeVersion } from "./homePlan";
import type { HomeDayView } from "@/app/home/HomeWeek";

// The loggable days the At Home tab (Dumbbells / No equipment) and the Prep This Week tab (Full gym) show,
// with what the athlete already logged. Both read and write HomeLog through /api/home.
// readRows false (a preview, or a coach looking at the plain week): no rows read, nothing locked.
export async function homeDayViews(
  target: { id: string; role: string; trainingTrack: string | null; pullupTrack: string | null; position: string | null },
  trackKey: string,
  week: number,
  versions: HomeVersion[],
  readRows: boolean
): Promise<{ days: HomeDayView[] | null; ok: boolean }> {
  const planDays = homePlanDays(trackKey, week, target);
  if (!planDays || planDays.length === 0) return { days: null, ok: true };
  const prepWeek = prepWeekOf(trackKey, week);
  const player = readRows && target.role === "PLAYER";

  const [schoolRows, home] = await Promise.all([
    !player || trackKey === "phase0"
      ? Promise.resolve([] as { planDay: string }[])
      : prisma.setLog.findMany({ where: { athleteId: target.id, trackKey, week }, select: { planDay: true } }),
    !player ? Promise.resolve({ ok: true as const, rows: [] }) : homeRowsFor({ athleteId: target.id, trackKey, week }),
  ]);
  const schoolDays = new Set(schoolRows.map((r) => r.planDay));
  const homeRows = home.ok ? home.rows : [];

  const days: HomeDayView[] = planDays.map((d) => {
    const rows = homeRows.filter((r) => r.planDay === d.day);
    const used = rows.find((r) => isHomeVersion(r.version))?.version as HomeVersion | undefined;
    const built: Partial<Record<HomeVersion, ReturnType<typeof buildHomeDay>>> = {};
    for (const v of versions) built[v] = buildHomeDay(d, v, prepWeek);
    if (used && !built[used]) built[used] = buildHomeDay(d, used, prepWeek);
    return {
      day: d.day,
      school: schoolDays.has(d.day),
      lockedVersion: used ?? null,
      date: rows[0]?.date ?? null,
      versions: built,
      rows: rows.map((r) => ({ item: r.item, setNumber: r.setNumber, weight: r.weight, reps: r.reps })),
    };
  });
  return { days, ok: home.ok };
}
