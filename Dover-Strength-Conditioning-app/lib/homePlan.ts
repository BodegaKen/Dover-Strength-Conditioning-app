// At Home tab: turns one of the athlete's own plan days (lib/plan.ts, the same day This Week shows) into
// its home version, station by station. Nothing here copies the program: sets, reps, lane, track and
// warm-up all come from the live PlanDay; this file only says what each station becomes at home.
//
// Content sources (program docs, Dec 3, 2026):
//   02_Live_4-Day_Program/At Home - Dumbbell Swaps.md   (DUMBBELL)
//   02_Live_4-Day_Program/No-Equipment Swaps.md        (BODYWEIGHT)
// Rules carried over from them: no percentages at home (found weight, 2-3 reps left), no loaded or
// max-intent jumps and no Nordics when training alone, harder by tempo or a single-leg version, never by
// grinding. v1 covers Phase 1 and Phase 2 training weeks only.

import { buildPlanDays, type PlanDay, type PlanExercise, type EntryKind, type PlanSection, type TrainingTrack, type PullupMode } from "./plan";
import { getPeriod } from "./prescription";
import { prisma } from "./db";

export type HomeVersion = "DUMBBELL" | "BODYWEIGHT";
export const HOME_VERSIONS: HomeVersion[] = ["DUMBBELL", "BODYWEIGHT"];
export const VERSION_LABEL: Record<HomeVersion, string> = { DUMBBELL: "Dumbbells", BODYWEIGHT: "No equipment" };

export function isHomeVersion(v: unknown): v is HomeVersion {
  return v === "DUMBBELL" || v === "BODYWEIGHT";
}

// One station of the home day. item is the program station's own storage key (HomeLog.item).
export type HomeItem = {
  item: string;
  section: PlanSection;
  label: string; // the home exercise
  replaces?: string; // the program station it stands in for, when different
  sets: number; // 0 = display only
  reps: string;
  unit?: string;
  entry: EntryKind; // weight = lb x reps; reps / time = reps (or seconds); check = done; info = display only
  note?: string;
  details?: string[];
};

export type HomeDay = { day: string; items: HomeItem[]; notes: Partial<Record<PlanSection, string>> };

type Swap = { label: string; note?: string; unit?: string; entry?: EntryKind; details?: string[] };
type SwapPair = { DUMBBELL: Swap; BODYWEIGHT: Swap };

const PULL: SwapPair = {
  DUMBBELL: {
    label: "Pull-up on a park or playground bar, or One-arm Dumbbell Row",
    note: "No bar: row with one hand and knee on a chair or couch; reps per arm. Enter 0 lb for pull-ups on a bar.",
  },
  BODYWEIGHT: {
    label: "Pull-up on a park or playground bar, or Backpack Row",
    note: "No bar: loaded backpack by its handle, one arm, other hand on a chair (or an inverted row under a heavy table that cannot tip or slide). Reps per arm.",
    entry: "reps",
  },
};
const ROW: SwapPair = {
  DUMBBELL: { label: "One-arm Dumbbell Row", note: "Hand and knee on a chair or couch.", unit: "per arm" },
  BODYWEIGHT: { label: "Backpack Row", note: "Loaded backpack by its handle, one arm, other hand on a chair.", unit: "per arm", entry: "reps" },
};
const FLOOR_PRESS: SwapPair = {
  DUMBBELL: { label: "Dumbbell Floor Press", note: "Lie on the floor (a bench if you have one). Elbows stop at the floor." },
  BODYWEIGHT: { label: "Push-up, 3-second lowering", note: "Harder: feet on a chair, or a loaded backpack.", entry: "reps" },
};
const OHP: SwapPair = {
  DUMBBELL: { label: "Dumbbell Overhead Press" },
  BODYWEIGHT: { label: "Pike Push-up", note: "Harder: feet on a chair.", entry: "reps" },
};
const SQUAT_JUMP: SwapPair = {
  DUMBBELL: { label: "Bodyweight Squat Jump", note: "No weight. Stick every landing.", entry: "reps" },
  BODYWEIGHT: { label: "Bodyweight Squat Jump", note: "Stick every landing.", entry: "reps" },
};
const HOPS: Swap = {
  label: "Hop Series or Broad Jump",
  entry: "check",
  details: [
    "Hop Series, 2 rounds: Lateral Hop over a line x 8, Forward-Back Hop over a line x 8, Single-Leg Hop for distance x 5 per leg (stick each landing).",
    "OR Broad Jump, 3 sets x 5, hold each landing for 2 seconds.",
    "Clear, flat, non-slip floor or grass.",
  ],
};
const same = (s: Swap): SwapPair => ({ DUMBBELL: s, BODYWEIGHT: { ...s, entry: s.entry ?? "reps" } });

// Keyed by the program station's storage key (lib/plan.ts and lib/sessionContent.ts).
const SWAPS: Record<string, SwapPair> = {
  // Main lifts
  squat: {
    DUMBBELL: {
      label: "Goblet Squat, 3-second lowering",
      note: "Dumbbell held at the chest. Too light: Dumbbell Bulgarian Split Squat (back foot on a chair, dumbbells at your sides), reps per leg.",
    },
    BODYWEIGHT: {
      label: "Bulgarian Split Squat, 3-second lowering",
      note: "Back foot on a couch or chair. Harder: a loaded backpack held at the chest.",
      unit: "per leg",
      entry: "reps",
    },
  },
  deadlift: {
    DUMBBELL: { label: "Dumbbell Romanian Deadlift", note: "Too light: Single-leg Dumbbell Romanian Deadlift, reps per leg." },
    BODYWEIGHT: {
      label: "Backpack Romanian Deadlift",
      note: "Loaded backpack held in front. Once that is easy: Single-leg Romanian Deadlift, 3-second lowering, reps per leg.",
      entry: "reps",
    },
  },
  bench: FLOOR_PRESS,
  ohp: OHP,
  pullup: PULL,
  // Phase 2 Power Lane
  pl_jump_squat: SQUAT_JUMP,
  pl_jump_shrug: SQUAT_JUMP,
  pl_cat_bench: same({ label: "Fast Push-up", note: "Push up fast, lower under control, hands stay on the floor.", entry: "reps" }),
  pl_rotational: {
    DUMBBELL: { label: "Fast Dumbbell Wood Chop", note: "Light dumbbell, low to high, fast but controlled.", unit: "per side" },
    BODYWEIGHT: { label: "Fast Wood Chop with a water jug", note: "Low to high, fast but controlled.", unit: "per side", entry: "reps" },
  },
  // Accessory circuit
  acc_db_bench: { DUMBBELL: FLOOR_PRESS.DUMBBELL, BODYWEIGHT: { label: "Push-up", entry: "reps" } },
  acc_cable_row: ROW,
  acc_db_row: ROW,
  acc_calf_raise: {
    DUMBBELL: { label: "Dumbbell Calf Raise on a stair edge", note: "Pause at the top, 3-second lowering. Single-leg if the dumbbells are light." },
    BODYWEIGHT: { label: "Single-leg Calf Raise on a stair edge", note: "Pause at the top, 3-second lowering.", unit: "per leg", entry: "reps" },
  },
  acc_db_ohp: OHP,
  acc_pullup_band: PULL,
  acc_leg_press: {
    DUMBBELL: { label: "Goblet Squat or Dumbbell Reverse Lunge", note: "Lunge reps are per leg." },
    BODYWEIGHT: { label: "Reverse Lunge or Bulgarian Split Squat", unit: "per leg", entry: "reps" },
  },
  acc_front_squat: {
    DUMBBELL: { label: "Goblet Squat" },
    BODYWEIGHT: { label: "Bodyweight Squat", note: "3-second lowering and a pause at the bottom. Harder: a backpack held at the chest.", entry: "reps" },
  },
  acc_walking_lunge: {
    DUMBBELL: { label: "Dumbbell Walking Lunge", note: "Short on room: Reverse Lunge.", unit: "per leg" },
    BODYWEIGHT: { label: "Walking Lunge", note: "Harder: a backpack held at the chest.", unit: "per leg", entry: "reps" },
  },
  acc_split_squat: {
    DUMBBELL: { label: "Dumbbell Split Squat", unit: "per leg" },
    BODYWEIGHT: { label: "Split Squat", note: "Harder: a backpack held at the chest.", unit: "per leg", entry: "reps" },
  },
  acc_lateral_lunge: {
    DUMBBELL: { label: "Dumbbell Lateral Lunge", unit: "per leg" },
    BODYWEIGHT: { label: "Lateral Lunge", note: "Harder: a backpack held at the chest.", unit: "per leg", entry: "reps" },
  },
  acc_sl_rdl: {
    DUMBBELL: { label: "Dumbbell Single-leg Romanian Deadlift", unit: "per leg" },
    BODYWEIGHT: { label: "Single-leg Romanian Deadlift", unit: "per leg", entry: "reps" },
  },
  acc_step_up: {
    DUMBBELL: { label: "Dumbbell Step-up", note: "Stair or sturdy step about 12-18 inches. Lower slowly.", unit: "per leg" },
    BODYWEIGHT: { label: "Step-up", note: "Stair or stable step about 12-18 inches. Lower slowly.", unit: "per leg", entry: "reps" },
  },
  acc_knee_raise: same({ label: "Reverse Crunch on the floor", entry: "reps" }),
  acc_pallof: {
    DUMBBELL: { label: "Suitcase Carry", note: "One dumbbell at your side, walk tall about 20 yards, then switch hands. Enter the steps per side.", unit: "steps per side" },
    BODYWEIGHT: { label: "Side Plank hold or Bird-dog with a 2-second pause", unit: "per side", entry: "reps" },
  },
  acc_woodchop: {
    DUMBBELL: { label: "Dumbbell Wood Chop", note: "One dumbbell, low to high, slow.", unit: "per side" },
    BODYWEIGHT: { label: "Wood Chop with a water jug or backpack", note: "Low to high, slow.", unit: "per side", entry: "reps" },
  },
  acc_jump_station: { DUMBBELL: HOPS, BODYWEIGHT: HOPS },
  // Finisher
  shoulder_health: {
    DUMBBELL: { label: "Light Dumbbell Reverse Fly, bent over" },
    BODYWEIGHT: { label: "Prone Y-T-W or Towel Pull-apart", note: "Y-T-W: lie face down, 8 of each, light. Towel Pull-apart: 15-20 pulls with a 1-second squeeze.", entry: "reps" },
  },
  ms_ohp_db: { DUMBBELL: { label: "Light Dumbbell Overhead Press" }, BODYWEIGHT: { label: "Pike Push-up", entry: "reps" } },
  ms_ohp_barbell: { DUMBBELL: { label: "Light Dumbbell Overhead Press" }, BODYWEIGHT: { label: "Pike Push-up", entry: "reps" } },
  nordic: same({ label: "Slider Hamstring Curl", note: "Lie on your back, heels on a towel on a smooth floor, hips up, pull the heels in and slide them back out slowly.", entry: "reps" }),
};

// Items that stay exactly as programmed, with a home note.
const KEEP_NOTE: Record<string, string> = {
  acc_plank: "",
  acc_side_plank: "",
  lateral_bound: "Clear, flat, non-slip floor. Stick every landing.",
};

// v1 scope: Phase 1 and Phase 2 training weeks (Testing Weeks have no loggable days and are filtered by the caller).
export function homeCovered(trackKey: string): boolean {
  return trackKey === "phase1" || trackKey === "phase2";
}

export const HOME_EFFORT =
  "No percentages at home. Every set: pick a weight or a version that leaves 2-3 reps in the tank. Too easy? Lower slower, pause at the bottom, or go single-leg. Never grind out a rep.";
export const HOME_SAFETY =
  "Extreme soreness at rest, or dark brown urine: stop and tell your coach and the athletic trainer the same day.";

export function buildHomeDay(day: PlanDay, version: HomeVersion): HomeDay {
  const items: HomeItem[] = [];
  for (const ex of day.exercises) {
    const h = homeItem(ex, version);
    if (h) items.push(h);
  }
  const notes: Partial<Record<PlanSection, string>> = {
    warmup: "About 5 min. Nothing to log.",
  };
  if (items.some((i) => i.section === "accessory")) {
    notes.accessory = "Go through the stations in order, then repeat for 3 rounds in total. Each row below is one round.";
  }
  return { day: day.day, items, notes };
}

function homeItem(ex: PlanExercise, version: HomeVersion): HomeItem | null {
  if (ex.entry === "info") {
    // The warm-up, shown from the day's own warm-up source. Build-up sprints (Phase 2) need a clear lane.
    if (ex.lift === "wu_part3") {
      return { item: ex.lift, section: ex.section, label: ex.label, sets: 0, reps: "", entry: "info", details: [...(ex.details ?? []), "Only on a clear, flat lane outside."] };
    }
    return { item: ex.lift, section: ex.section, label: ex.label, sets: 0, reps: "", entry: "info", details: ex.details, note: ex.note };
  }

  const repsText = ex.reps === "max" ? "max, stop 2-3 short" : ex.reps;

  if (ex.lift in KEEP_NOTE) {
    return {
      item: ex.lift,
      section: ex.section,
      label: ex.label,
      sets: ex.sets,
      reps: repsText,
      unit: ex.unit,
      entry: ex.entry,
      note: KEEP_NOTE[ex.lift] || undefined,
      details: ex.details,
    };
  }

  const pair = SWAPS[ex.lift];
  if (!pair) {
    // A station this table does not know yet: show it as programmed so the day still adds up.
    return { item: ex.lift, section: ex.section, label: ex.label, sets: ex.sets, reps: repsText, unit: ex.unit, entry: ex.entry === "weight" && version === "BODYWEIGHT" ? "reps" : ex.entry, note: ex.note };
  }
  const s = pair[version];
  const entry: EntryKind = s.entry ?? (version === "BODYWEIGHT" ? "reps" : ex.entry === "time" ? "time" : "weight");
  const main = ex.section === "main";
  let note = s.note;
  if (main && entry === "weight") note = [note, "Warm up with one set of 5 at about half your working weight (not logged)."].filter(Boolean).join(" ");
  return {
    item: ex.lift,
    section: ex.section,
    label: s.label,
    replaces: s.label === ex.label ? undefined : ex.label,
    sets: entry === "check" ? 1 : ex.sets,
    reps: repsText,
    unit: s.unit ?? ex.unit,
    entry,
    note,
    details: s.details,
  };
}

export type HomeRow = { item: string; setNumber: number; weight: number | null; reps: number | null };
export type HomeProgress = { done: number; total: number; complete: boolean; started: boolean };

// A home set counts once its reps (or seconds, or the done check) are in. Weight is recorded but never
// required: a pull-up on a park bar or a light found weight still counts.
export function homeProgress(day: HomeDay, rows: HomeRow[]): HomeProgress {
  let done = 0;
  let total = 0;
  for (const it of day.items) {
    if (it.entry === "info" || it.sets === 0) continue;
    total += it.sets;
    for (const r of rows) if (r.item === it.item && r.setNumber >= 1 && r.setNumber <= it.sets && r.reps != null) done++;
  }
  return { done, total, complete: total > 0 && done >= total, started: rows.length > 0 };
}

// The HomeLog table exists only after Ken runs `prisma db push`; until then every read must fail soft.
export async function homeRowsFor(where: Record<string, unknown>): Promise<
  | { ok: true; rows: { athleteId: string; date: string; trackKey: string; week: number; planDay: string; version: string; item: string; setNumber: number; weight: number | null; reps: number | null }[] }
  | { ok: false }
> {
  try {
    const rows = await prisma.homeLog.findMany({ where });
    return { ok: true, rows };
  } catch {
    return { ok: false };
  }
}

// Coach view: one line per home day an athlete logged (date, plan day, version, done of total), rebuilt from
// the plan of the week each row belongs to, with the athlete's settings now (display only, never credit).
export type HomeDaySummary = { date: string; trackKey: string; week: number; planDay: string; version: HomeVersion; done: number; total: number; complete: boolean };

export function summarizeHomeDays(
  athlete: { trainingTrack: string | null; pullupTrack: string | null; position: string | null },
  rows: { date: string; trackKey: string; week: number; planDay: string; version: string; item: string; setNumber: number; weight: number | null; reps: number | null }[]
): HomeDaySummary[] {
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.trackKey}|${r.week}|${r.planDay}|${r.version}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  const out: HomeDaySummary[] = [];
  for (const g of Array.from(groups.values())) {
    const f = g[0];
    if (!isHomeVersion(f.version)) continue;
    const plan = buildPlanDays({
      trackKey: f.trackKey,
      period: getPeriod(f.trackKey, f.week),
      variant: (athlete.trainingTrack ?? "FULL") as TrainingTrack,
      pullupMode: (athlete.pullupTrack ?? "BODYWEIGHT") as PullupMode,
      position: athlete.position,
    }).find((d) => d.day === f.planDay && !d.isTest);
    const p = plan ? homeProgress(buildHomeDay(plan, f.version), g) : { done: g.length, total: 0, complete: false };
    const date = g.map((r) => r.date).sort().slice(-1)[0];
    out.push({ date, trackKey: f.trackKey, week: f.week, planDay: f.planDay, version: f.version, done: p.done, total: p.total, complete: p.complete });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function homeTag(s: HomeDaySummary): string {
  return `At home - ${VERSION_LABEL[s.version]}${s.complete ? " ✓" : ` ${s.done}/${s.total}`}`;
}
