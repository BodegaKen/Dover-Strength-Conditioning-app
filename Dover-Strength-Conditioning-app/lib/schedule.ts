// Calendar alignment for the weeks the app can display, taken from the Phase 1
// and Phase 2 Coaching Copies and the Dover Public Schools 2026-27 district
// calendar. Display-only: the coach still sets the active week by hand.

import { phase0Week, PHASE0_WEEKS } from "./phase0";

export type WeekInfo = {
  dates: string;
  note?: string; // shown under the week header
  dayNotes?: Record<string, string>; // keyed by plan day name
};

const P1: Record<number, WeekInfo> = {
  1: {
    dates: "Dec 14-18, 2026",
    note: "Testing Week: Mon squat, Tue bench + pull-up, Wed none, Thu deadlift, Fri overhead press + make-ups. Timed to land before Winter Break (district closure Dec 24 - Jan 1; Dec 21-23 are intentionally left unprogrammed).",
  },
  2: { dates: "Jan 4-8, 2027", note: "First week back after Winter Break: 3 work sets instead of 4, same prescribed %." },
  3: { dates: "Jan 11-15, 2027" },
  4: {
    dates: "Jan 18-22, 2027",
    note: "MLK Day (Mon Jan 18) is a district closure and a scheduled 3-set week. No session is dropped: Day A (Back Squat) moves to Tuesday, Jan 19 and Day B (Bench Press) to Wednesday, Jan 20. Day C and D stay Thursday and Friday. One Nordic session this week, on Thursday (Day C).",
    dayNotes: {
      Monday: "No school Mon Jan 18 (MLK Day). Do this day (Day A, Back Squat) on Tuesday, Jan 19.",
      Tuesday: "Do this day (Day B, Bench Press) on Wednesday, Jan 20, after Tuesday's squat.",
    },
  },
  5: { dates: "Jan 25-29, 2027", note: "Heaviest week: 4 reps per set instead of 5." },
  6: { dates: "Feb 1-5, 2027", note: "Retest week." },
  7: {
    dates: "Feb 8-12, 2027",
    note: "Staff In-Service, no school for students on Mon Feb 8. Day A (Back Squat) moves to Tuesday, Feb 9 and Day B (Bench Press) to Wednesday, Feb 10. Day C and D stay Thursday and Friday. One Nordic session this week, on Thursday (Day C).",
    dayNotes: {
      Monday: "No school Mon Feb 8. Do this day (Day A, Back Squat) on Tuesday, Feb 9.",
      Tuesday: "Do this day (Day B, Bench Press) on Wednesday, Feb 10, after Tuesday's squat.",
    },
  },
  8: {
    dates: "Feb 15-19, 2027",
    note: "Presidents' Day (Mon Feb 15) is a district closure and a scheduled 3-set week. Day A (Back Squat) moves to Tuesday, Feb 16 and Day B (Bench Press) to Wednesday, Feb 17. Day C and D stay Thursday and Friday. One Nordic session this week, on Thursday (Day C).",
    dayNotes: {
      Monday: "No school Mon Feb 15 (Presidents' Day). Do this day (Day A, Back Squat) on Tuesday, Feb 16.",
      Tuesday: "Do this day (Day B, Bench Press) on Wednesday, Feb 17, after Tuesday's squat.",
    },
  },
  9: { dates: "Feb 22-26, 2027", note: "Heaviest week: 4 reps per set instead of 5. Closes Phase 1. These e1RMs carry into Phase 2." },
};

const P2: Record<number, WeekInfo> = {
  1: { dates: "Mar 1-5, 2027", note: "Testing Week (adds Vertical Jump on Monday, before the squat; it is not tracked in this app)." },
  2: { dates: "Mar 8-12, 2027" },
  3: { dates: "Mar 15-19, 2027" },
  4: {
    dates: "Mar 22-26, 2027",
    note: "Spring Break starts Fri Mar 26 (Mar 29 - Apr 2 is a full break).",
    dayNotes: {
      Thursday: "Thu Mar 25 is a contingent emergency day - closed by default. Plan on training; if it's closed, skip it.",
      Friday: "Fri Mar 26 is the first Spring Break day (no school). Day D is skipped - it's absorbed into the break.",
    },
  },
  5: {
    dates: "Apr 5-9, 2027",
    note: "First week back from Spring Break: Strength Lane runs 78% x 3 (not 84% x 4). The Power Lane stays as written.",
    dayNotes: {
      Friday: "Fri Apr 9 is a staff in-service, single-session day for students. Day D still runs - your coach will set the time (after school or a shortened session).",
    },
  },
  6: { dates: "Apr 12-16, 2027" },
  7: { dates: "Apr 19-23, 2027", note: "Retest week." },
  8: { dates: "Apr 26-30, 2027" },
  9: { dates: "May 3-7, 2027" },
  10: { dates: "May 10-14, 2027" },
  11: {
    dates: "May 17-21, 2027",
    note: "Closes Phase 2.",
    dayNotes: {
      Monday: "Mon May 17 is a contingent emergency day - closed by default. Plan on training; if it's closed, skip it.",
    },
  },
};

// Phase 3 (Early Summer) 2027 dates: Test Week Mon-Thu Jun 21-24, four training weeks, Retest Week
// Mon-Thu Jul 26-29. Dates only; the field days are run by the coaches.
const P3: Record<number, WeekInfo> = {
  1: { dates: "Jun 21-24, 2027" },
  2: { dates: "Jun 28-Jul 1, 2027" },
  3: { dates: "Jul 5-8, 2027" },
  4: { dates: "Jul 12-15, 2027" },
  5: { dates: "Jul 19-22, 2027" },
  6: { dates: "Jul 26-29, 2027" },
};

// Phase 2-3 Bridge 2027 = Phase 2 Weeks 12-15 (period 1-4), matching data/program-data.json bridge_2_3 and the
// Phase 2 Coaching Copy. Standard 4-day athletes run Days A-D (Week 13: Memorial Day moves Day A to Tuesday and
// Day B to Wednesday, below in DAY_ON_DATE); Multi-Sport athletes run Tuesdays (Multi-Sport Day 1) and Fridays
// (Multi-Sport Day 2). May 27, May 28 and Jun 1 are contingent emergency days.
const EMERGENCY = "is a contingent emergency day - closed by default. Plan on training; if it's closed, skip it.";
const BRIDGE: Record<number, WeekInfo> = {
  1: {
    dates: "May 24-28, 2027",
    note: "Phase 2-3 Bridge: Week 11's sessions and loads, held.",
    dayNotes: {
      Thursday: `Thu May 27 ${EMERGENCY}`,
      Friday: `Fri May 28 ${EMERGENCY}`,
      "Multi-Sport Day 2": `Fri May 28 ${EMERGENCY}`,
    },
  },
  2: {
    dates: "May 31-Jun 4, 2027",
    note: "No school Mon May 31 (Memorial Day).",
    dayNotes: {
      Monday: `No school Mon May 31 (Memorial Day). Do this day (Day A, Back Squat) on Tuesday, Jun 1. Tue Jun 1 ${EMERGENCY}`,
      Tuesday: "Do this day (Day B, Bench Press) on Wednesday, Jun 2.",
      "Multi-Sport Day 1": `Tue Jun 1 ${EMERGENCY}`,
    },
  },
  3: { dates: "Jun 7-11, 2027" },
  4: { dates: "Jun 14-15, 2027", note: "Last Bridge week: 78% x3. Tue Jun 15 is the last session before Phase 3's Test Week (Mon Jun 21)." },
};
// Multi-Sport athletes' Bridge days by date (Tuesdays Day 1, Fridays Day 2).
const BRIDGE_MS_DAY_ON: Record<string, string> = {
  "2027-05-25": "Multi-Sport Day 1",
  "2027-05-28": "Multi-Sport Day 2",
  "2027-06-01": "Multi-Sport Day 1",
  "2027-06-04": "Multi-Sport Day 2",
  "2027-06-08": "Multi-Sport Day 1",
  "2027-06-11": "Multi-Sport Day 2",
  "2027-06-15": "Multi-Sport Day 1",
};
export const BRIDGE_WEEKS = BRIDGE;

export function weekInfo(trackKey: string, week: number): WeekInfo | null {
  if (trackKey === "phase0") {
    const w = phase0Week(week);
    return w ? { dates: w.dates, note: w.note } : null;
  }
  if (trackKey === "phase1") return P1[week] ?? null;
  if (trackKey === "phase2") return P2[week] ?? null;
  if (trackKey === "phase3") return P3[week] ?? null;
  if (trackKey === "bridge_2_3") return BRIDGE[week] ?? null;
  return null;
}

const MONTH_NUM: Record<string, number> = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

// ISO start/end dates of a week, parsed from its display string ("Jan 11-15, 2027", "Jun 28-Jul 1, 2027",
// "Oct 26 - Nov 1, 2026"). Null when the week has no dates (e.g. in-season weeks).
export function weekRangeISO(trackKey: string, week: number): { start: string; end: string } | null {
  const info = weekInfo(trackKey, week);
  if (!info) return null;
  const m = info.dates.match(/^([A-Z][a-z]{2}) (\d{1,2})\s*-\s*(?:([A-Z][a-z]{2}) )?(\d{1,2}), (\d{4})$/);
  if (!m) return null;
  const sm = MONTH_NUM[m[1]];
  const em = m[3] ? MONTH_NUM[m[3]] : sm;
  if (!sm || !em) return null;
  const year = Number(m[5]);
  const startYear = sm > em ? year - 1 : year;
  const p = (n: number) => String(n).padStart(2, "0");
  return { start: `${startYear}-${p(sm)}-${p(Number(m[2]))}`, end: `${year}-${p(em)}-${p(Number(m[4]))}` };
}

// Which program week (Phases 0-3) a calendar date falls in, from the dated week tables above. Null
// for dates outside them (in-season weeks follow the game schedule and have no fixed dates).
export function weekForDate(iso: string): { trackKey: string; week: number } | null {
  const tracks: [string, number][] = [
    ["phase0", PHASE0_WEEKS.length],
    ["phase1", Object.keys(P1).length],
    ["phase2", Object.keys(P2).length],
    ["phase3", Object.keys(P3).length],
    ["bridge_2_3", Object.keys(BRIDGE).length],
  ];
  for (const [trackKey, n] of tracks) {
    for (let week = 1; week <= n; week++) {
      const r = weekRangeISO(trackKey, week);
      if (r && iso >= r.start && iso <= r.end) return { trackKey, week };
    }
  }
  return null;
}

// Which plan day (named for the weekday it is written for) runs on a date. Normally that is the date's
// own weekday; these are the weeks where a closure moves it. null = no session that date.
const DAY_ON_DATE: Record<string, string | null> = {
  "2027-01-18": null, // MLK Day: Day A moves to Tuesday
  "2027-01-19": "Monday",
  "2027-01-20": "Tuesday",
  "2027-02-08": null, // Staff in-service: Day A moves to Tuesday
  "2027-02-09": "Monday",
  "2027-02-10": "Tuesday",
  "2027-02-15": null, // Presidents' Day: Day A moves to Tuesday
  "2027-02-16": "Monday",
  "2027-02-17": "Tuesday",
  "2027-03-26": null, // First Spring Break day: Day D is skipped
  "2027-05-31": null, // Memorial Day (Bridge Week 13): Day A moves to Tuesday
  "2027-06-01": "Monday",
  "2027-06-02": "Tuesday",
};

// variant: the athlete's training track. In the Phase 2-3 Bridge, Multi-Sport athletes' days are named
// Multi-Sport Day 1 / 2 and fall on Tuesdays and Fridays only; everyone else (and the default) follows the weekday.
export function planDayForDate(iso: string, weekday: string, variant?: string | null): string | null {
  if (variant === "MULTI_SPORT" && weekForDate(iso)?.trackKey === "bridge_2_3") return BRIDGE_MS_DAY_ON[iso] ?? null;
  return iso in DAY_ON_DATE ? DAY_ON_DATE[iso] : weekday;
}
