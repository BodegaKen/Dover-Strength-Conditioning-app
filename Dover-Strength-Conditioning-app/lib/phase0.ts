// Phase 0 (Transition & Pre-Testing Prep) is display-only in the app: a weekly outline of the
// coach-run sessions with the actual exercises, laid out like the Phase 1 day cards but with nothing
// to log (the sessions are optional; attendance is taken on the coach Attendance page).
// Transcribed from the Pre-Testing Prep wall poster and Program Design section 3.
// Dates assume the final game is Sunday Oct 25, 2026. Recovery runs Oct 26 - Nov 29; the eight
// Pre-Testing Prep sessions run Mon/Tue/Thu/Fri at 3:30 PM, Nov 30 - Dec 11, laid out like the Phase 1 week
// (Day A squat Mon, Day B hinge Tue, Day C push Thu, Day D pull + OHP Fri). Rebuilt Nov 30, 2026 (Ken).
// Athlete-facing text says what and when only: no optional/required wording, no rationale.

export type Phase0Item = { name: string; detail?: string };
export type Phase0Block = { heading: string; intro?: string; items: Phase0Item[] };
export type Phase0Day = { day: string; blocks: Phase0Block[] };

export type Phase0Week = {
  label: string;
  dates: string;
  title: string;
  note?: string;
  days: Phase0Day[]; // empty for the recovery weeks
  footer?: string[];
};

const WARMUP: Phase0Block = {
  heading: "Warm-up - do before everything else",
  intro: "About 5 min, every session, usually as a team.",
  items: [
    { name: "Plank hold with alternating shoulder taps", detail: "20-30 sec, 2 sets" },
    { name: "Side plank each side", detail: "20-30 sec, 2 sets" },
    { name: "Neck 4-way isometric hold", detail: "Press your own flat hand against forehead, back of head and each side, 6-8 sec each direction, 1 set" },
    { name: "Single-leg balance reach", detail: "Touch cone/ball in front, side, back; 6-8 reps per leg, 2 sets" },
    { name: "Bodyweight squat to calf/toe raise", detail: "10 reps, 2 sets" },
    { name: "Build-up sprints", detail: "2 reps: jog to stride to about 85-90% effort over about 20 yards. Never all-out." },
  ],
};

const lift = (name: string, sets: string, intensity: string): Phase0Item => ({ name, detail: `${sets}. ${intensity}` });

// Prep days follow the Phase 1 week: Day A squat (Mon), Day B hinge (Tue), Day C push (Thu), Day D pull (Fri).
const MAIN = (what: string, items: Phase0Item[]): Phase0Block => ({ heading: `Main lift - ${what}`, items });
const PULLUP = (sets: string): Phase0Item => ({ name: "Pull-up (band-assisted if needed)", detail: `${sets}. Stop with 2-3 clean reps left` });
const LIGHT = "10-12 reps, light: stop with plenty left";
const circuit = (rounds: string, items: Phase0Item[]): Phase0Block => ({
  heading: `Circuit - ${rounds}`,
  intro: "Go through the stations in order, then repeat if there is a second round.",
  items,
});
const CIRCUIT_A = (r: string) => circuit(r, [
  { name: "Dumbbell bench press", detail: LIGHT },
  { name: "Cable row", detail: LIGHT },
  { name: "Plank", detail: "20-30 sec" },
  { name: "Calf raise", detail: LIGHT },
]);
const CIRCUIT_B = (r: string) => circuit(r, [
  { name: "Dumbbell overhead press", detail: LIGHT },
  { name: "Band-assisted pull-up", detail: "5-8 easy reps" },
  { name: "Leg press", detail: LIGHT },
  { name: "Band Pallof press", detail: "8-10 reps per side" },
]);
const CIRCUIT_C = (r: string) => circuit(r, [
  { name: "Goblet squat", detail: LIGHT },
  { name: "Dumbbell row", detail: LIGHT },
  { name: "Walking lunge", detail: "8-10 reps per leg" },
  { name: "Hanging knee raise", detail: "10 reps (reverse crunch if no bar is free)" },
]);
const CIRCUIT_D = (r: string) => circuit(r, [
  { name: "Single-leg Romanian deadlift", detail: "8-10 reps per leg" },
  { name: "Step-up", detail: "8-10 reps per leg" },
  { name: "Cable woodchopper", detail: "8-10 reps per side" },
]);
const SHOULDER: Phase0Block = {
  heading: "Finisher - shoulders",
  items: [{ name: "Face pull or band pull-apart", detail: "2 x 15-20, light" }],
};

const GENERAL_FOOTER = [
  "RPE = effort on a 1-10 scale. 10 = max, no reps left; 8-9 = 1-2 reps left; 6-7 = several reps left; 3-5 = light, technique only. Every barbell touch in Phase 0 stays at RPE 5-6 or below.",
  "Stop and tell the athletic trainer if anything hurts or feels wrong. A suspected concussion means stop immediately, no same-day return, and no lifting until medical clearance is complete.",
];

export const PHASE0_WEEKS: Phase0Week[] = [
  {
    label: "Week 1 - Recovery",
    dates: "Oct 26 - Nov 1, 2026",
    title: "Active recovery",
    note: "Physical and mental recovery after the season. No formal training, nothing expected. If something hurts, tell the athletic trainer.",
    days: [],
  },
  {
    label: "Week 2 - Recovery",
    dates: "Nov 2 - Nov 8, 2026",
    title: "Active recovery",
    note: "Still recovery. No formal training, nothing expected.",
    days: [],
  },
  {
    label: "Week 3 - Recovery",
    dates: "Nov 9 - Nov 15, 2026",
    title: "Active recovery",
    note: "Still recovery. No formal training, nothing expected.",
    days: [],
  },
  {
    label: "Week 4 - Recovery",
    dates: "Nov 16 - Nov 22, 2026",
    title: "Active recovery",
    note: "Still recovery. No formal training, nothing expected.",
    days: [],
  },
  {
    label: "Week 5 - Recovery",
    dates: "Nov 23 - Nov 29, 2026",
    title: "Active recovery",
    note: "Last recovery week (Thanksgiving Break Nov 26-27). Pre-Testing Prep sessions start Monday, Nov 30 at 3:30 PM.",
    days: [],
  },
  {
    label: "Week 6 - Prep Week 1",
    dates: "Nov 30 - Dec 6, 2026",
    title: "Learn the lifting week",
    note: "Monday, Tuesday, Thursday and Friday at 3:30 PM, about 35-40 min. Same days and order as the Phase 1 week: warm-up, main lift, short circuit, shoulder finisher. Light: empty bar first, then light sets.",
    days: [
      {
        day: "Monday, Nov 30",
        blocks: [WARMUP, MAIN("Squat", [lift("Back squat", "2x5 empty bar, then 2x5", "RPE 4-5")]), CIRCUIT_A("1-2 rounds"), SHOULDER],
      },
      {
        day: "Tuesday, Dec 1",
        blocks: [WARMUP, MAIN("Hinge", [lift("Deadlift", "2x5 with a light technique load (bar on bumper plates), then 2x5", "RPE 4-5")]), CIRCUIT_B("1-2 rounds"), SHOULDER],
      },
      {
        day: "Thursday, Dec 3",
        blocks: [WARMUP, MAIN("Push", [lift("Bench press", "2x5 empty bar, then 2x5", "RPE 4-5")]), CIRCUIT_C("1-2 rounds"), SHOULDER],
      },
      {
        day: "Friday, Dec 4",
        blocks: [
          WARMUP,
          MAIN("Pull", [PULLUP("2-3 sets of 3-5 easy reps"), lift("Overhead press", "2x5 empty bar, then 2x5", "RPE 4-5")]),
          CIRCUIT_D("1-2 rounds"),
          SHOULDER,
        ],
      },
    ],
    footer: GENERAL_FOOTER,
  },
  {
    label: "Week 7 - Prep Week 2",
    dates: "Dec 7 - Dec 13, 2026",
    title: "Same week, a little heavier",
    note: "Monday, Tuesday, Thursday and Friday at 3:30 PM. Same days and lifts as last week, one round of the circuit. Each lift is tested on the same day next week. Testing Week starts Monday, Dec 14.",
    days: [
      { day: "Monday, Dec 7", blocks: [WARMUP, MAIN("Squat", [lift("Back squat", "Warm-up sets, then 3x5", "RPE 5-6")]), CIRCUIT_A("1 round"), SHOULDER] },
      { day: "Tuesday, Dec 8", blocks: [WARMUP, MAIN("Hinge", [lift("Deadlift", "Warm-up sets, then 3x5", "RPE 5-6")]), CIRCUIT_B("1 round"), SHOULDER] },
      { day: "Thursday, Dec 10", blocks: [WARMUP, MAIN("Push", [lift("Bench press", "Warm-up sets, then 3x5", "RPE 5-6")]), CIRCUIT_C("1 round"), SHOULDER] },
      {
        day: "Friday, Dec 11",
        blocks: [
          WARMUP,
          MAIN("Pull", [PULLUP("3 sets of 3-5 easy reps"), lift("Overhead press", "Warm-up sets, then 3x5", "RPE 5-6")]),
          CIRCUIT_D("1 round"),
          SHOULDER,
        ],
      },
    ],
    footer: GENERAL_FOOTER,
  },
];

export function phase0Week(week: number): Phase0Week | null {
  return PHASE0_WEEKS[Math.min(Math.max(week, 1), PHASE0_WEEKS.length) - 1] ?? null;
}
