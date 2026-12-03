import { NextRequest, NextResponse } from "next/server";
import { getApiSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getPeriod } from "@/lib/prescription";
import { buildPlanDays, isTestPeriod, type TrainingTrack, type PullupMode } from "@/lib/plan";
import { buildHomeDay, homeCovered, homeProgress, isHomeVersion, VERSION_LABEL } from "@/lib/homePlan";
import { todayISO, addDaysISO } from "@/lib/calc";
import { validDate } from "@/lib/validate";

const MAX_ENTRIES = 100;
const PLAYER_DATE_WINDOW_DAYS = 14; // same window as /api/sets

// Saves (or clears) the sets an athlete entered for the home version of one of their plan days in the
// team's current week. Writes only to HomeLog; SetLog, e1RM, Progress and the leaderboard are never touched.
// The home day is rebuilt here from ProgramState and the athlete's own settings, exactly as /api/sets does.
// Athletes only: home work is self-reported.
export async function POST(req: NextRequest) {
  const session = await getApiSession();
  if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (session.role !== "PLAYER") return NextResponse.json({ error: "Athletes log their own home sessions." }, { status: 403 });
  const body = await req.json().catch(() => null);

  const athleteId = session.sub;
  const athlete = await prisma.user.findUnique({ where: { id: athleteId } });
  if (!athlete || athlete.role !== "PLAYER") return NextResponse.json({ error: "Unknown athlete." }, { status: 404 });

  const planDay = String(body?.planDay ?? "");
  const version = body?.version;
  if (!isHomeVersion(version)) return NextResponse.json({ error: "Pick Dumbbells or No equipment." }, { status: 400 });

  if (body?.date != null && body.date !== "" && !validDate(String(body.date))) {
    return NextResponse.json({ error: "Bad date." }, { status: 400 });
  }
  const date = body?.date ? String(body.date) : todayISO();
  const today = todayISO();
  if (date > today || date < addDaysISO(today, -PLAYER_DATE_WINDOW_DAYS)) {
    return NextResponse.json({ error: `Use a date from the past ${PLAYER_DATE_WINDOW_DAYS} days.` }, { status: 400 });
  }
  const entries: unknown = body?.entries;
  if (!planDay || !Array.isArray(entries)) return NextResponse.json({ error: "Missing day or entries." }, { status: 400 });
  if (entries.length > MAX_ENTRIES) return NextResponse.json({ error: "Too many entries in one request." }, { status: 400 });

  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  const trackKey = state?.trackKey ?? "phase1";
  const week = state?.week ?? 1;
  const period = getPeriod(trackKey, week);
  if (!homeCovered(trackKey) || isTestPeriod(period)) {
    return NextResponse.json({ error: "There is no at-home version this week." }, { status: 400 });
  }
  const days = buildPlanDays({
    trackKey,
    period,
    variant: (athlete.trainingTrack ?? "FULL") as TrainingTrack,
    pullupMode: (athlete.pullupTrack ?? "BODYWEIGHT") as PullupMode,
    position: athlete.position,
  });
  const plan = days.find((d) => d.day === planDay && !d.isTest);
  if (!plan) return NextResponse.json({ error: "That day isn't loggable this week." }, { status: 400 });
  const day = buildHomeDay(plan, version);

  // Either/or per day: a day already logged in the weight room (This Week) takes no home log.
  const schoolRows = await prisma.setLog.count({ where: { athleteId, trackKey, week, planDay } });
  if (schoolRows > 0) {
    return NextResponse.json({ error: `You already logged ${planDay} on This Week, so it can't also be logged at home.` }, { status: 409 });
  }

  type Clean = { item: string; setNumber: number; weight: number | null; reps: number | null };
  const clean: Clean[] = [];
  for (const raw of entries as any[]) {
    const item = String(raw?.item ?? "");
    const setNumber = Number(raw?.setNumber);
    const it = day.items.find((i) => i.item === item && i.entry !== "info");
    if (!it || !Number.isInteger(setNumber) || setNumber < 1 || setNumber > it.sets) {
      return NextResponse.json({ error: "Unknown exercise or set." }, { status: 400 });
    }
    const w = raw?.weight === "" || raw?.weight == null ? null : Number(raw.weight);
    const r = raw?.reps === "" || raw?.reps == null ? null : Number(raw.reps);
    if ((w != null && !(w >= 0 && w <= 500)) || (r != null && !(Number.isInteger(r) && r >= 0 && r <= 500))) {
      return NextResponse.json({ error: "Weights and reps must be sensible numbers." }, { status: 400 });
    }
    clean.push({ item, setNumber, weight: it.entry === "weight" ? w : null, reps: r });
  }

  try {
    // One version per day: the other version's rows must be cleared first.
    const other = await prisma.homeLog.findFirst({ where: { athleteId, trackKey, week, planDay, NOT: { version } } });
    if (other) {
      const otherLabel = VERSION_LABEL[other.version as keyof typeof VERSION_LABEL] ?? other.version;
      return NextResponse.json(
        { error: `${planDay} is already logged as the ${otherLabel} version. Switch back to ${otherLabel} to change it.` },
        { status: 409 }
      );
    }

    await prisma.$transaction(
      clean.map((c) =>
        c.weight == null && c.reps == null
          ? prisma.homeLog.deleteMany({ where: { athleteId, trackKey, week, planDay, version, item: c.item, setNumber: c.setNumber } })
          : prisma.homeLog.upsert({
              where: {
                athleteId_trackKey_week_planDay_version_item_setNumber: {
                  athleteId, trackKey, week, planDay, version, item: c.item, setNumber: c.setNumber,
                },
              },
              create: { athleteId, date, trackKey, week, planDay, version, item: c.item, setNumber: c.setNumber, weight: c.weight, reps: c.reps },
              update: { date, weight: c.weight, reps: c.reps },
            })
      )
    );
    const rows = await prisma.homeLog.findMany({ where: { athleteId, trackKey, week, planDay, version } });
    return NextResponse.json({ ok: true, progress: homeProgress(day, rows) });
  } catch {
    return NextResponse.json({ error: "At Home logging isn't switched on yet. Tell your coach." }, { status: 503 });
  }
}
