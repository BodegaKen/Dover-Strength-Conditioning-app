// Turns a program period (one week of lifts from data/program-data.json) into
// the concrete list of days and exercises an athlete actually logs against,
// taking their assigned track (full vs. Multi-Sport), pull-up track and
// position group into account. Pure functions only - the dashboard, the
// logging API and the calendar all call these so "what counts as a completed
// day" is defined once.
//
// For Phase 1 and 2 training weeks a day is more than the barbell work: it
// also carries the NMT warm-up, the Power Lane (Phase 2), the accessory
// circuit and the post-session finisher (see lib/sessionContent.ts). Every
// one of those is a loggable row, and a day is only complete when all of
// them are logged.

import type { Period, RawLift } from "./prescription";
import { getPeriod } from "./prescription";
import { LIFTS, type LiftKey } from "./calc";
import { buildSessionExtras, inSeasonExtras, ITEM_LABEL, type DayId } from "./sessionContent";
import { phase3FieldDays, phase3DayDWrap } from "./phase3Days";
import { positionGroup, type PositionGroup } from "./position";
export { positionGroup };
export type { PositionGroup };

export type TrainingTrack = "FULL" | "MULTI_SPORT";
export type PullupMode = "BODYWEIGHT" | "WEIGHTED";
export type EntryKind = "weight" | "reps" | "time" | "check" | "info";
export type PlanSection = "warmup" | "main" | "accessory" | "finisher";

export const BACKOFF_BASE = 100; // back-off sets are stored as setNumber 101, 102...

// Deadlift alternates with Romanian Deadlift every other week in Phases 1 and 2,
// as the written program states: conventional deadlift on even week numbers
// (so each phase's first training week, Week 2, is the tested lift), RDL on odd ones.
export const RDL_ON_ODD_WEEKS = true;
// Phase 1 weeks with a Monday closure (MLK Day, staff in-service, Presidents' Day): Day A runs Tuesday and
// Day B Wednesday (lib/schedule.ts), so the week has one Nordic session (Day C).
export const PHASE1_CLOSED_MONDAY_WEEKS = [4, 7, 8];
// Phase 2-3 Bridge Week 13 (period 2): Memorial Day, Mon May 31. Same rule.
export const BRIDGE_CLOSED_MONDAY_PERIODS = [2];

export type PlanExercise = {
  lift: string; // storage key: a LiftKey for barbell lifts, or an item key like "acc_cable_row"
  e1Lift: LiftKey | null; // which tested lift's e1RM drives any % target
  section: PlanSection;
  label: string;
  sets: number; // required work sets / rounds (a checkbox item has 1)
  reps: string; // as prescribed, e.g. "5", "3-5", "max", "12-15"
  unit?: string; // "per leg", "per side", "sec"
  pctE1RM: number | string | null;
  pctBW?: number | string; // load as a percentage (or "low-high" range) of the athlete's bodyweight, e.g. Phase 3 sled pulls
  atTestedWeight: boolean; // pull-up phases that say "at tested added weight"
  entry: EntryKind; // weight = weight x reps; reps / time = reps (or seconds) only; check = done/not done; info = display only, never logged or counted
  allowBodyweight?: boolean; // weight entry where reps alone also counts (bodyweight allowed)
  optional?: boolean; // never blocks day completion
  ramp: boolean; // show the 50/65/75% ramp sets
  rampCapped?: boolean; // Phase 4 (In-Season, key phase5): drop ramp steps at or above the work-set percentage
  backoff: { sets: number; reps: string; pctE1RM: number | string | null } | null;
  note?: string;
  details?: string[]; // checklist contents for warm-up parts
};

export type PlanDay = {
  day: string;
  title?: string; // short name shown next to the weekday, e.g. "Day A - Acceleration & Sled"

  isTest: boolean;
  exercises: PlanExercise[];
  notes?: Partial<Record<PlanSection, string>>;
};

export type LoggedSet = {
  lift: string;
  setNumber: number;
  weight: number | null;
  reps: number | null;
};

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_TO_DAYID: Record<string, DayId> = { Monday: "A", Tuesday: "B", Thursday: "C", Friday: "D" };

// Position classification lives in ./position.ts (re-exported here so existing imports keep working).
// Which lane an athlete trains in this week. MIXED athletes (lineman on one side
// of the ball, skill on the other) alternate: odd program weeks skill, even weeks
// lineman (same odd/even idea as the deadlift / RDL alternation).
export function laneFor(position: string | null | undefined, week: number): { group: PositionGroup; lane: "LINE" | "SKILL" | "UNKNOWN"; mixed: boolean } {
  const group = positionGroup(position);
  if (group === "MIXED") return { group, lane: week % 2 === 1 ? "SKILL" : "LINE", mixed: true };
  return { group, lane: group, mixed: false };
}

function asCount(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? parseInt(v, 10) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function exerciseFor(
  key: LiftKey,
  label: string,
  lift: RawLift,
  pullupMode: PullupMode,
  variant: TrainingTrack,
  multiSportEligible: boolean,
  rdlWeek: boolean,
  phaseNum: number,
  rampOn: false | "full" | "capped",
  noCap = false
): PlanExercise | null {
  // Multi-Sport athletes' work sets are capped at 3 in Phases 1-2. The Bridge's data is already written at the
  // track's dose (pull-up bodyweight 4 x max), so it is not capped.
  const cap = (n: number) => (variant === "MULTI_SPORT" && multiSportEligible && phaseNum > 0 && !noCap ? Math.min(n, 3) : n);

  if (key === "pullup") {
    const wantWeighted = pullupMode === "WEIGHTED" && !!lift.weightedPlan;
    if (wantWeighted && lift.weightedPlan) {
      const w = lift.weightedPlan;
      return {
        lift: key,
        e1Lift: "pullup",
        section: "main",
        label: "Weighted Pull-up",
        sets: cap(w.sets),
        reps: String(w.reps),
        pctE1RM: w.pctE1RM ?? null,
        atTestedWeight: !!w.atTestedWeight,
        entry: "weight",
        ramp: false,
        backoff: null,
        note: lift.note ?? undefined,
      };
    }
    const b = lift.bodyweightPlan;
    if (!b) return null;
    return {
      lift: key,
      e1Lift: null,
      section: "main",
      label: "Pull-up (bodyweight / assisted)",
      sets: cap(b.sets),
      reps: String(b.reps),
      pctE1RM: null,
      atTestedWeight: false,
      entry: "reps",
      ramp: false,
      backoff: null,
      note: lift.note ?? undefined,
    };
  }

  const sets = asCount(lift.sets);
  if (sets == null) return null;
  const bo = lift.backoff;
  const boSets = bo ? asCount(bo.sets) : null;
  const isDeadlift = key === "deadlift";
  const isOhpPhase12 = key === "ohp" && phaseNum > 0; // Day D second main lift (Phases 1 and 2)
  let note = lift.note ?? undefined;
  if (isDeadlift && rdlWeek) {
    note =
      "Romanian Deadlift week. The % below is a ceiling, not a target - RDL usually comes in lighter, so let form set the weight. " +
      (note ?? "");
  }
  return {
    lift: key,
    e1Lift: key,
    section: "main",
    label: isDeadlift && rdlWeek ? "Romanian Deadlift (RDL)" : isOhpPhase12 ? "Overhead Press (barbell)" : label,
    sets: cap(sets),
    reps: String(lift.reps ?? ""),
    pctE1RM: lift.pctE1RM ?? null,
    atTestedWeight: false,
    entry: "weight",
    // The 50/65/75% warm-up ramp is written into Phases 1, 2 and 5 (in Phases 1 and 2 also on the Overhead Press,
    // Day D's second main lift). Phase 3/4 maintenance lifts are straight work sets.
    ramp: rampOn !== false && (key === "squat" || key === "bench" || key === "deadlift" || isOhpPhase12),
    rampCapped: rampOn === "capped",
    backoff: bo && boSets ? { sets: boSets, reps: String(bo.reps ?? ""), pctE1RM: bo.pctE1RM ?? null } : null,
    note,
  };
}

function powerLane(key: LiftKey, lift: RawLift, phaseNum: number): PlanExercise | null {
  if (phaseNum !== 2) return null;
  const base = { section: "main" as const, entry: "weight" as const, atTestedWeight: false, ramp: false, backoff: null, optional: false };
  if (key === "squat") {
    return {
      ...base,
      lift: "pl_jump_squat",
      e1Lift: "squat",
      label: "Power Lane: Trap Bar Jump Squat",
      sets: 5,
      reps: "3",
      pctE1RM: "30-40",
      note: "Light enough that speed, not load, is the point. Max intended bar speed, land soft, rest 2 min. Linemen toward 40%, skill toward 30%. If your coach hasn't cleared you for loaded jumps, do unloaded countermovement jumps and enter 0.",
      allowBodyweight: true,
    };
  }
  if (key === "deadlift") {
    return {
      ...base,
      lift: "pl_jump_shrug",
      e1Lift: "deadlift",
      label: "Power Lane: Trap Bar Jump Shrug",
      sets: 5,
      reps: "3",
      pctE1RM: "30-40",
      note: "Explosive hip-hinge to triple extension - shrug and let the bar float, land soft, rest 2 min. Linemen toward 40%, skill toward 30%. Not cleared for loaded jumps? Do unloaded and enter 0.",
      allowBodyweight: true,
    };
  }
  if (key === "bench" && lift.powerLaneCAT) {
    const c = lift.powerLaneCAT;
    const sets = asCount(c.sets);
    if (!sets) return null;
    return {
      ...base,
      lift: "pl_cat_bench",
      e1Lift: "bench",
      label: "Power Lane: CAT Bench Press",
      sets,
      reps: String(c.reps ?? "3"),
      pctE1RM: c.pctE1RM ?? null,
      note: "Maximal intended bar speed, full range of motion, controlled on the way down. Rest 2 min.",
    };
  }
  return null;
}

function rotationalPower(): PlanExercise {
  return {
    lift: "pl_rotational",
    e1Lift: null,
    section: "main",
    label: "Power Lane: Landmine Rotational Press or Med-Ball Rotational Throw",
    sets: 4,
    reps: "5",
    unit: "per side",
    pctE1RM: null,
    atTestedWeight: false,
    entry: "weight",
    allowBodyweight: true,
    ramp: false,
    backoff: null,
    note: "Pick one for the week and keep it consistent. Maximal explosive intent every rep, rest 90 sec. Enter the implement weight (or 0 if none).",
  };
}

export function isTestPeriod(period: Period | undefined): boolean {
  if (!period) return false;
  return LIFTS.some((l) => {
    const m = (period.lifts?.[l.key] as RawLift | undefined)?.mode;
    return m === "test" || m === "retest";
  });
}

export function buildPlanDays(args: {
  trackKey: string;
  period: Period | undefined;
  variant: TrainingTrack;
  pullupMode: PullupMode;
  position?: string | null;
}): PlanDay[] {
  const { trackKey, period, variant, pullupMode } = args;
  if (!period) return [];
  const lifts = period.lifts ?? {};

  const isTestWeek = isTestPeriod(period);
  // Phase 2-3 Bridge: Phase 2 Weeks 12-15 (period 1-4), run as Phase 2 Week 11 for the warm-up, ramp, Power Lane,
  // circuit, finisher and Nordic, in both versions: standard 4-day athletes get the Phase 2 week (Days A-D),
  // Multi-Sport athletes get the Multi-Sport track days (Tuesday Day 1, Friday Day 2). The hinge is the Romanian
  // Deadlift every week (Week 11's lift; the % is a ceiling). Week 13 has a closed Monday (Memorial Day).
  const isBridge = trackKey === "bridge_2_3";
  const phaseNum = trackKey === "phase1" ? 1 : trackKey === "phase2" || isBridge ? 2 : 0;
  const week = isBridge ? 11 : period.index; // the program week the session content follows
  const rdlWeek = isBridge || (phaseNum > 0 && (week % 2 === 1) === RDL_ON_ODD_WEEKS);
  const rampOn: false | "full" | "capped" = phaseNum > 0 ? "full" : trackKey === "phase5" ? "capped" : false;
  const skill = laneFor(args.position, week).lane === "SKILL";

  let beforeRetest = false;
  if (phaseNum > 0 && !isBridge) {
    const next = getPeriod(trackKey, period.index + 1);
    beforeRetest = !!next && next.index !== period.index && isTestPeriod(next);
  }

  // Multi-Sport Maintenance Track only exists in Phase 1 and Phase 2's
  // training weeks: 2 days (Squat+Bench / Deadlift+Pull-up), work sets capped
  // at 3, no Overhead Press line. Testing weeks keep their normal test days.
  const multiSport = variant === "MULTI_SPORT" && phaseNum > 0 && !isTestWeek;

  const byDay = new Map<string, PlanDay>();
  const dayFor = (name: string, isTest: boolean) => {
    const d = byDay.get(name) ?? { day: name, isTest, exercises: [] };
    byDay.set(name, d);
    return d;
  };

  // OHP last: in Phases 1 and 2 it is Day D's second main lift, after the pull-up and (Phase 2) the
  // rotational power work.
  const order = [...LIFTS.filter((l) => l.key !== "ohp"), ...LIFTS.filter((l) => l.key === "ohp")];
  for (const l of order) {
    const rawLift = lifts[l.key] as RawLift | undefined;
    if (!rawLift) continue;
    if (multiSport && l.key === "ohp") continue;
    const lift: RawLift = multiSport && rawLift.multiSport ? { ...rawLift, ...rawLift.multiSport } : rawLift;

    let dayName = lift.day ?? "Session";
    if (multiSport) dayName = l.key === "squat" || l.key === "bench" ? "Multi-Sport Day 1" : "Multi-Sport Day 2";

    const testLift = lift.mode === "test" || lift.mode === "retest";
    if (testLift) {
      dayFor(dayName, true);
      continue; // test days list their lifts via the existing test cards, not set rows
    }
    const ex = exerciseFor(l.key, l.label, lift, pullupMode, variant, multiSport, rdlWeek, phaseNum, rampOn, isBridge);
    if (!ex) continue;
    const d = dayFor(dayName, false);
    d.exercises.push(ex);
    const pl = powerLane(l.key, lift, phaseNum);
    if (pl) d.exercises.push(pl);
    // Phase 2 Day D: rotational power follows the pull-up, ahead of the OHP station.
    if (phaseNum === 2 && l.key === "pullup" && !multiSport) d.exercises.push(rotationalPower()); // Phase 2 and the Bridge
  }

  // Wrap the barbell work with the warm-up, accessory circuit and finisher.
  if (phaseNum > 0 && !isTestWeek) {
    for (const d of byDay.values()) {
      if (d.isTest) continue;
      const dayId: DayId | undefined = multiSport
        ? d.day === "Multi-Sport Day 1"
          ? "MS1"
          : "MS2"
        : WEEKDAY_TO_DAYID[d.day];
      if (!dayId) continue;
      const closedMonday = isBridge
        ? BRIDGE_CLOSED_MONDAY_PERIODS.includes(period.index)
        : phaseNum === 1 && PHASE1_CLOSED_MONDAY_WEEKS.includes(week);
      const extras = buildSessionExtras({ phase: phaseNum as 1 | 2, week, dayId, skill, beforeRetest, closedMonday, bridge: isBridge });
      d.exercises = [...extras.warmup, ...d.exercises, ...extras.accessory, ...extras.finisher];
      d.notes = extras.notes;
    }
  }

  // Phase 3: Wednesday's Day D lift gets a display-only warm-up and shoulder finisher, and the field days
  // (Day A sled load logged; every other field day display-only) join the week.
  if (trackKey === "phase3") {
    const wrap = phase3DayDWrap();
    const wed = byDay.get("Wednesday");
    if (wed && !wed.isTest) {
      wed.exercises = [...wrap.warmup, ...wed.exercises, ...wrap.finisher];
      wed.notes = wrap.notes;
      wed.title = wrap.title;
    }
    for (const fd of phase3FieldDays(period.index)) {
      const existing = byDay.get(fd.day);
      if (existing) {
        // Wednesday is the only shared day; field days never collide with it.
        existing.title = existing.title ?? fd.title;
      } else {
        byDay.set(fd.day, fd);
      }
    }
  }

  // Phase 4 (In-Season, key phase5): the lift days carry display-only warm-up and finisher blocks.
  if (trackKey === "phase5" && !isTestWeek) {
    for (const d of byDay.values()) {
      if (d.isTest) continue;
      const extras = inSeasonExtras();
      d.exercises = [...extras.warmup, ...d.exercises, ...extras.finisher];
      d.notes = extras.notes;
    }
  }

  return Array.from(byDay.values()).sort((a, b) => {
    const ai = DAY_ORDER.indexOf(a.day);
    const bi = DAY_ORDER.indexOf(b.day);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    // "GD-4 (Lift Day 1)" before "GD-2 (Lift Day 2)", "Multi-Sport Day 1" before "Multi-Sport Day 2"
    const an = /Day\s*(\d+)/i.exec(a.day);
    const bn = /Day\s*(\d+)/i.exec(b.day);
    if (an && bn) return Number(an[1]) - Number(bn[1]);
    return a.day.localeCompare(b.day);
  });
}

export type DayProgress = { done: number; total: number; complete: boolean; started: boolean };

// Is a given logged row enough to count that set as done?
export function isLoggedRow(ex: PlanExercise, s: { weight: number | null; reps: number | null }): boolean {
  if (ex.entry === "weight") return ex.allowBodyweight ? s.weight != null || s.reps != null : s.weight != null;
  return s.reps != null; // reps, time and check items
}

// A set counts as logged per isLoggedRow. Back-off sets and anything flagged
// optional never block completion.
export function dayProgress(day: PlanDay, logged: LoggedSet[]): DayProgress {
  let done = 0;
  let total = 0;
  let started = false;
  for (const ex of day.exercises) {
    if (!ex.optional) total += ex.sets;
    for (const s of logged) {
      if (s.lift !== ex.lift) continue;
      if (s.setNumber >= 1 && s.setNumber <= ex.sets && !ex.optional) {
        if (isLoggedRow(ex, s)) done++;
      }
      started = true;
    }
  }
  return { done, total, complete: total > 0 && done >= total, started };
}

export function labelForKey(key: string, liftLabels: Record<string, string>): string {
  return ITEM_LABEL[key] ?? liftLabels[key] ?? key;
}
