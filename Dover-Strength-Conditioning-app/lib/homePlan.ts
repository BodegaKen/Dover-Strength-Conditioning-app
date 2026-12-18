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

import { buildPlanDays, isTestPeriod, type PlanDay, type PlanExercise, type EntryKind, type PlanSection, type TrainingTrack, type PullupMode } from "./plan";
import { getPeriod } from "./prescription";
import { phase0Week } from "./phase0";
import { prisma } from "./db";

// GYM = the Prep day as written for the weight room. It is how This Week logs in Prep (Weeks 6-7; Phase 0 has no
// SetLog days), saved in HomeLog like the home versions; it is not an At Home tab. From Phase 1 on, This Week logs
// to SetLog and the API refuses GYM. Credit (Ken, Dec 7): only the Present tap makes a day Weight room.
export type HomeVersion = "DUMBBELL" | "BODYWEIGHT" | "GYM";
export const HOME_VERSIONS: HomeVersion[] = ["DUMBBELL", "BODYWEIGHT", "GYM"];
export const VERSION_LABEL: Record<HomeVersion, string> = { DUMBBELL: "Dumbbells", BODYWEIGHT: "No equipment", GYM: "Full gym" };
export function gymLoggable(trackKey: string, week: number): boolean {
  return prepWeekOf(trackKey, week) != null;
}

export function isHomeVersion(v: unknown): v is HomeVersion {
  return v === "DUMBBELL" || v === "BODYWEIGHT" || v === "GYM";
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

type Swap = { label: string; note?: string; unit?: string; entry?: EntryKind; details?: string[]; reps?: string }; // reps: replaces the programmed count (sets stay as programmed)
type SwapPair = { DUMBBELL: Swap; BODYWEIGHT: Swap }; // GYM never swaps (homeItem)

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
  // Day B also has the barbell bench (home: floor press / slow push-up), so the DB bench station gets a different
  // home press rather than the same exercise twice.
  acc_db_bench: {
    DUMBBELL: { label: "Push-up", note: "Harder: feet on a chair.", entry: "reps" },
    BODYWEIGHT: { label: "Close-grip Push-up", note: "Hands under the shoulders, elbows close to the body.", entry: "reps" },
  },
  acc_cable_row: ROW,
  // Day B's pull-up station already becomes a one-arm row when there is no bar, so the DB Row station uses the
  // two-arm bent-over version at home.
  acc_db_row: {
    DUMBBELL: { label: "Two-arm Bent-over Dumbbell Row", note: "Hinge forward, flat back, pull both dumbbells to the ribs." },
    BODYWEIGHT: { label: "Two-arm Bent-over Backpack Row", note: "Loaded backpack held by its straps in both hands; hinge forward, flat back.", entry: "reps" },
  },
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
    BODYWEIGHT: { label: "Prone Y-T-W", reps: "8", note: "Lie face down, forehead on a towel, no weight. One rep = one Y, one T and one W, with a 2-second hold at the top of each.\n1. Y: arms straight overhead at an angle, thumbs up. Lift both arms a few inches off the floor, hold, lower.\n2. T: arms straight out to the sides, thumbs up. Lift, squeeze your shoulder blades together, hold, lower.\n3. W: bend your elbows and pull them down toward your ribs so your arms make a W. Squeeze your shoulder blades together and down, hold, lower.\nSmall, slow lifts: feel it between your shoulder blades, not in your neck or lower back.", entry: "reps" },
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

// Scope: Prep (Phase 0 Weeks 6-7), Phase 1, Phase 2 and the Phase 2-3 Bridge lift days. Testing Weeks have
// no loggable days (callers check isTestPeriod); Phase 3, Phase 4 and camp are not covered.
export const PREP_WEEKS = [6, 7];
export function homeCovered(trackKey: string, week?: number): boolean {
  if (trackKey === "phase0") return week == null || PREP_WEEKS.includes(week);
  return trackKey === "phase1" || trackKey === "phase2" || trackKey === "bridge_2_3";
}
export function prepWeekOf(trackKey: string, week: number): 1 | 2 | null {
  return trackKey === "phase0" && PREP_WEEKS.includes(week) ? (week === 6 ? 1 : 2) : null;
}

export const HOME_EFFORT =
  "No percentages at home. Every set: pick a weight or a version that leaves 2-3 reps in the tank. Too easy? Lower slower, pause at the bottom, or go single-leg. Never grind out a rep.";
const PREP_EFFORT: Record<1 | 2, string> = {
  1: "Light week. Main lift: start light and build up over a few warm-up sets to a weight you could lift about 10 times, then do your 2 sets of 5 there (about 5 reps left). Circuit: light, stop with plenty left. Write your main-lift weight down: next week starts from it.",
  2: "A little heavier than last week. Main lift: 3 sets of 5 at your Week 1 weight, or a little more only if it felt easy (4-5 reps left). Circuit: light, stop with plenty left. Never go past the written sets.",
};
export function homeEffort(trackKey: string, week: number): string {
  const p = prepWeekOf(trackKey, week);
  return p ? PREP_EFFORT[p] : HOME_EFFORT;
}
export const HOME_SAFETY =
  "Extreme soreness at rest, or dark brown urine: stop and tell your coach and the athletic trainer the same day.";

// ------------------------------------------------------------------ Prep (Phase 0 Weeks 6-7)
// Prep is display-only at school (lib/phase0.ts); its home version is built from that same week text, each
// exercise name mapped to the station key Phase 1 uses, so the home day follows phase0.ts if it changes.
// Sets, reps and effort follow the "Prep at home" section of At Home - Dumbbell Swaps.md.
const PREP_KEY: Record<string, string> = {
  "Back squat": "squat",
  Deadlift: "deadlift",
  "Bench press": "bench",
  "Overhead press": "ohp",
  "Pull-up (band-assisted if needed)": "pullup",
  "Dumbbell bench press": "acc_db_bench",
  "Cable row": "acc_cable_row",
  Plank: "acc_plank",
  "Bodyweight calf raise": "acc_calf_raise",
  "Dumbbell overhead press": "acc_db_ohp",
  "Band-assisted pull-up": "acc_pullup_band",
  "Leg press": "acc_leg_press",
  "Band Pallof press": "acc_pallof",
  "Goblet squat (light dumbbell)": "acc_front_squat",
  "Dumbbell row": "acc_db_row",
  "Bodyweight walking lunge": "acc_walking_lunge",
  "Hanging knee raise": "acc_knee_raise",
  "Bodyweight single-leg Romanian deadlift": "acc_sl_rdl",
  "Bodyweight step-up": "acc_step_up",
  "Cable woodchopper": "acc_woodchop",
  "Box jump": "acc_jump_station",
  "Face pull or band pull-apart": "shoulder_health",
};
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function prepExercise(p: Partial<PlanExercise> & Pick<PlanExercise, "lift" | "label" | "section" | "entry" | "sets" | "reps">): PlanExercise {
  return { e1Lift: null, pctE1RM: null, atTestedWeight: false, ramp: false, backoff: null, ...p };
}

export function prepPlanDays(week: number, position: string | null): PlanDay[] {
  const pw = prepWeekOf("phase0", week);
  const src = phase0Week(week, position ?? null);
  if (!pw || !src) return [];
  return src.days.map((d) => {
    const day = WEEKDAY_NAMES.find((w) => d.day.startsWith(w)) ?? d.day;
    const exercises: PlanExercise[] = [];
    for (const b of d.blocks) {
      const h = b.heading.toLowerCase();
      if (h.startsWith("warm-up")) {
        exercises.push(prepExercise({ lift: "wu_part2", label: "Warm-up (about 5 min)", section: "warmup", entry: "info", sets: 0, reps: "", details: b.items.map((i) => (i.detail ? `${i.name}, ${i.detail}` : i.name)) }));
        continue;
      }
      const section: PlanSection = h.startsWith("main") ? "main" : h.startsWith("circuit") ? "accessory" : "finisher";
      for (const it of b.items) {
        const key = PREP_KEY[it.name];
        const unit = /per leg/.test(it.detail ?? "") ? "per leg" : /per side/.test(it.detail ?? "") ? "per side" : undefined;
        const firstReps = /(\d+(?:-\d+)?)/.exec(it.detail ?? "")?.[1] ?? "";
        if (!key) {
          // Not mapped yet: shown as written, never counted, so a new Prep station can't break the day.
          exercises.push(prepExercise({ lift: `prep_${exercises.length}`, label: it.name, section, entry: "info", sets: 0, reps: "", details: it.detail ? [it.detail] : undefined }));
        } else if (section === "main") {
          const pull = key === "pullup";
          exercises.push(prepExercise({ lift: key, label: it.name, section, entry: pull ? "reps" : "weight", sets: pw === 1 ? 2 : 3, reps: pull ? "3-5 easy" : "5", note: it.detail }));
        } else if (key === "acc_jump_station") {
          exercises.push(prepExercise({ lift: key, label: it.name, section, entry: "check", sets: 1, reps: "", note: it.detail }));
        } else if (key === "shoulder_health") {
          exercises.push(prepExercise({ lift: key, label: it.name, section, entry: "reps", sets: 2, reps: "15-20", note: it.detail }));
        } else if (key === "acc_plank") {
          exercises.push(prepExercise({ lift: key, label: it.name, section, entry: "time", sets: 1, reps: firstReps, note: it.detail }));
        } else {
          const bodyweight = it.name.startsWith("Bodyweight") || /pull-up|knee raise|pallof/i.test(it.name);
          exercises.push(prepExercise({ lift: key, label: it.name, section, entry: bodyweight ? "reps" : "weight", sets: 1, reps: firstReps, unit, note: it.detail }));
        }
      }
    }
    return { day, isTest: false, exercises };
  });
}

// The plan days the At Home page offers for a week, with the athlete's own settings (null = no home day).
export function homePlanDays(
  trackKey: string,
  week: number,
  athlete: { trainingTrack: string | null; pullupTrack: string | null; position: string | null }
): PlanDay[] | null {
  if (!homeCovered(trackKey, week)) return null;
  if (trackKey === "phase0") return prepPlanDays(week, athlete.position);
  const period = getPeriod(trackKey, week);
  if (!period || isTestPeriod(period)) return null;
  return buildPlanDays({
    trackKey,
    period,
    variant: (athlete.trainingTrack ?? "FULL") as TrainingTrack,
    pullupMode: (athlete.pullupTrack ?? "BODYWEIGHT") as PullupMode,
    position: athlete.position,
  }).filter((d) => !d.isTest);
}

// Prep stations that are bodyweight at school stay as written at home in both versions.
const PREP_KEEP = new Set(["acc_calf_raise", "acc_walking_lunge", "acc_sl_rdl", "acc_step_up"]);

export function buildHomeDay(day: PlanDay, version: HomeVersion, prepWeek: 1 | 2 | null = null): HomeDay {
  const items: HomeItem[] = [];
  for (const ex of day.exercises) {
    const h = homeItem(ex, version, prepWeek);
    if (h) items.push(h);
  }
  const notes: Partial<Record<PlanSection, string>> = {
    warmup: "About 5 min. Nothing to log.",
  };
  if (items.some((i) => i.section === "accessory")) {
    notes.accessory = prepWeek
      ? prepWeek === 1
        ? "Go through the stations in order: 1 round, or 2 if it feels easy. Log the first round."
        : "Go through the stations in order, 1 round."
      : "Go through the stations in order, then repeat for 3 rounds in total. Each row below is one round.";
  }
  return { day: day.day, items, notes };
}

function homeItem(ex: PlanExercise, version: HomeVersion, prepWeek: 1 | 2 | null = null): HomeItem | null {
  if (version === "GYM" && ex.entry !== "info") {
    // As written for the weight room, with its own instructions.
    const reps = ex.reps === "max" ? "max, stop 2-3 short" : ex.reps;
    return { item: ex.lift, section: ex.section, label: ex.label, sets: ex.entry === "check" ? 1 : ex.sets, reps, unit: ex.unit, entry: ex.entry, note: ex.note, details: ex.details };
  }
  if (prepWeek && PREP_KEEP.has(ex.lift)) {
    return { item: ex.lift, section: ex.section, label: ex.label, sets: ex.sets, reps: ex.reps, unit: ex.unit, entry: "reps" };
  }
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
  const s = pair[version as "DUMBBELL" | "BODYWEIGHT"];
  const entry: EntryKind = s.entry ?? (version === "BODYWEIGHT" ? "reps" : ex.entry === "time" ? "time" : "weight");
  const main = ex.section === "main";
  let note = s.note;
  if (main && entry === "weight" && ex.lift !== "pullup") {
    const warm = prepWeek === 1
      ? "Start light and build up over a few warm-up sets (not logged)."
      : prepWeek === 2
        ? "Warm up with a light set of 5, then a set of 3 at your Week 1 weight (not logged)."
        : "Warm up with one set of 5 at about half your working weight (not logged).";
    note = [note, warm].filter(Boolean).join(" ");
  }
  return {
    item: ex.lift,
    section: ex.section,
    label: s.label,
    replaces: s.label === ex.label ? undefined : ex.label,
    sets: entry === "check" ? 1 : ex.sets,
    reps: s.reps ?? repsText,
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
    const plan = homePlanDays(f.trackKey, f.week, athlete)?.find((d) => d.day === f.planDay);
    const p = plan ? homeProgress(buildHomeDay(plan, f.version, prepWeekOf(f.trackKey, f.week)), g) : { done: g.length, total: 0, complete: false };
    const date = g.map((r) => r.date).sort().slice(-1)[0];
    out.push({ date, trackKey: f.trackKey, week: f.week, planDay: f.planDay, version: f.version, done: p.done, total: p.total, complete: p.complete });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function homeTag(s: HomeDaySummary): string {
  return `At home - ${VERSION_LABEL[s.version]}${s.complete ? " ✓" : ` ${s.done}/${s.total}`}`;
}
