import { NextRequest, NextResponse } from "next/server";
import { getApiSession } from "@/lib/auth";
import { getCoachApi } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { table } from "@/lib/repTests";

// Coach-only: remove a pull-up rep test entered by mistake (re-enter it with the right number).
export async function DELETE(_req: NextRequest, { params: paramsP }: { params: Promise<{ id: string }> }) {
  const params = await paramsP;
  const session = await getApiSession();
  if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (session.role !== "COACH") return NextResponse.json({ error: "Coach only." }, { status: 403 });
  const coach = await getCoachApi();
  if (!coach) return NextResponse.json({ error: "Coach only." }, { status: 403 });
  try {
    const existing = await table().findUnique({ where: { id: params.id }, include: { athlete: true } });
    if (!existing) return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    await table().delete({ where: { id: params.id } });
    await audit(coach, "delete pull-up rep test", existing.athlete.name, `${existing.reps} reps, ${existing.date}`);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Pull-up rep tests aren't switched on yet." }, { status: 503 });
  }
}
