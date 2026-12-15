import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getApiSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { todayISO, mondayOf, addDaysISO } from "@/lib/calc";
import { validDate } from "@/lib/validate";
import { selfTestWindow, selfTestDateProblem } from "@/lib/testWindow";
import { audit } from "@/lib/audit";
import { getCoachApi } from "@/lib/admin";
import { MAX_PULLUP_REPS } from "@/lib/repTests";

class RuleError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Saves one bodyweight pull-up rep test (max strict reps, no added weight, no assistance). Same rules as a
// test max: an athlete enters his own only in a Testing or Retest week, dated in that week, once per
// week; a coach can enter it for any athlete on any date (make-ups). Never touches TestEntry or e1RM.
export async function POST(req: NextRequest) {
  const session = await getApiSession();
  if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const reps = Number(body?.reps);
  const date = (body?.date ?? todayISO()).toString();
  let athleteId = (body?.athleteId ?? session.sub).toString();
  const byPlayer = session.role !== "COACH";
  if (byPlayer) athleteId = session.sub;

  if (!(Number.isInteger(reps) && reps >= 0 && reps <= MAX_PULLUP_REPS)) {
    return NextResponse.json({ error: `Enter a whole number of reps (0-${MAX_PULLUP_REPS}).` }, { status: 400 });
  }
  if (!validDate(date)) return NextResponse.json({ error: "Bad date." }, { status: 400 });
  const athlete = await prisma.user.findUnique({ where: { id: athleteId } });
  if (!athlete || athlete.role !== "PLAYER") return NextResponse.json({ error: "Unknown athlete." }, { status: 404 });

  if (byPlayer) {
    const state = await prisma.programState.findUnique({ where: { id: "current" } });
    const win = selfTestWindow(state?.trackKey ?? "phase1", state?.week ?? 1);
    const problem = selfTestDateProblem(win, date, todayISO());
    if (problem) return NextResponse.json({ error: problem }, { status: win.open ? 400 : 403 });
  }

  let test;
  try {
    test = await prisma.$transaction(
      async (tx) => {
        if (byPlayer) {
          const weekStart = mondayOf(date);
          const already = await (tx as any).pullupRepTest.findFirst({
            where: { athleteId, date: { gte: weekStart, lte: addDaysISO(weekStart, 6) } },
          });
          if (already) throw new RuleError("You already entered your pull-up reps this week. If it is wrong, ask a coach to correct it.", 409);
        }
        return (tx as any).pullupRepTest.create({ data: { athleteId, reps, date } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (e) {
    if (e instanceof RuleError) return NextResponse.json({ error: e.message }, { status: e.status });
    if ((e as { code?: string })?.code === "P2034") {
      return NextResponse.json({ error: "Another entry was saving at the same moment. Try again." }, { status: 409 });
    }
    // Most likely the table doesn't exist yet (before `prisma db push`).
    return NextResponse.json({ error: "Pull-up rep tests aren't switched on yet. Tell your coach." }, { status: 503 });
  }
  if (!byPlayer) {
    const coach = await getCoachApi();
    if (coach) await audit(coach, "enter pull-up rep test", athlete.name, `${reps} reps, ${date}`);
  }
  return NextResponse.json({ test });
}
