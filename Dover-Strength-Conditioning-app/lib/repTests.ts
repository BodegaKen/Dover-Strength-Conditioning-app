import { prisma } from "./db";

// Bodyweight pull-up rep tests (PullupRepTest). The table exists only after `prisma db push`; until then
// every read fails soft and the pages show nothing for it.
export const PULLUP_WEIGHTED_AT = 8; // 8+ strict bodyweight reps at a test -> Weighted Pull-up track
export const MAX_PULLUP_REPS = 60;

export type RepTestRow = { id: string; athleteId: string; reps: number; date: string; enteredAt: Date };

export async function repTestsFor(where: Record<string, unknown>): Promise<{ ok: true; rows: RepTestRow[] } | { ok: false }> {
  try {
    const rows = await (prisma as any).pullupRepTest.findMany({ where, orderBy: [{ date: "asc" }, { enteredAt: "asc" }] });
    return { ok: true, rows };
  } catch {
    return { ok: false };
  }
}

// The most recent rep test per athlete (by date, then entry time).
export function latestRepByAthlete(rows: RepTestRow[]): Map<string, RepTestRow> {
  const m = new Map<string, RepTestRow>();
  for (const r of rows) {
    const cur = m.get(r.athleteId);
    if (!cur || r.date > cur.date || (r.date === cur.date && new Date(r.enteredAt) >= new Date(cur.enteredAt))) m.set(r.athleteId, r);
  }
  return m;
}

export function table(): any {
  return (prisma as any).pullupRepTest;
}
