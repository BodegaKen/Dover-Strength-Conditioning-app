import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getPeriod, getTrack, computeTargetWeight, formatSetsReps, type RawLift } from "@/lib/prescription";
import { LIFTS, todayISO, mondayOf, type LiftKey } from "@/lib/calc";
import { selfTestWindow, selfTestOpenOn } from "@/lib/testWindow";
import { buildPlanDays, isTestPeriod, laneFor, type TrainingTrack, type PullupMode } from "@/lib/plan";
import { weekInfo } from "@/lib/schedule";
import NavBar from "@/components/NavBar";
import DayCards from "@/components/DayCards";
import LogForms from "./LogForms";
import Phase0Days from "@/components/Phase0Days";
import DayPicker from "@/components/DayPicker";
import HomeWeek from "@/app/home/HomeWeek";
import { homeDayViews } from "@/lib/homeViews";
import { prepWeekOf } from "@/lib/homePlan";
import { phase0Week } from "@/lib/phase0";

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type LiftItem = { key: LiftKey; label: string; lift: RawLift };

// Pull-up test and retest days (Phase 1 Weeks 1 and 6, Phase 2 test and retest): the program's
// bodyweight-then-weighted protocol (program-data "scheme"), in athlete wording (Phase 1 Wall Poster).
const PULLUP_TEST: { lead?: string; text: string }[] = [
  { text: "2 easy warm-up sets (3-5 reps), then as many strict bodyweight reps as you can: no added weight, no band." },
  { lead: "8 or more:", text: "rest 5 min, then work up to a heavy 5 with added weight (belt or vest). Log the added weight and your bodyweight with \u201cLog a test max.\u201d" },
  { lead: "Under 8:", text: "log your rep count with \u201cLog a test max\u201d (Pull-up, Under 8 reps)." },
  { lead: "Can\u2019t do one yet:", text: "your coach will test you on the lat pulldown or an assisted pull-up." },
];

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!user) redirect("/login");
  if (user.mustChangePin) redirect("/change-pin");

  const state = await prisma.programState.findUnique({ where: { id: "current" } });
  const trackKey = state?.trackKey ?? "phase1";
  const week = state?.week ?? 1;
  const track = getTrack(trackKey);
  const period = getPeriod(trackKey, week);
  const variant = (user.trainingTrack ?? "FULL") as TrainingTrack;
  const pullupMode = (user.pullupTrack ?? "BODYWEIGHT") as PullupMode;

  const latestTests = await prisma.testEntry.findMany({
    where: { athleteId: user.id },
    orderBy: [{ date: "desc" }, { enteredAt: "desc" }], // same-date entries: the newest one counts
  });
  const latestByLift: Record<string, (typeof latestTests)[number]> = {};
  for (const t of latestTests) {
    if (!latestByLift[t.lift]) latestByLift[t.lift] = t;
  }

  const testWeek = isTestPeriod(period);
  // The test form is offered only on the test week's own dates (same rule the /api/tests route enforces).
  const testWin = selfTestWindow(trackKey, week);
  const testFormOpen = selfTestOpenOn(testWin, todayISO());
  const planDays = buildPlanDays({ trackKey, period, variant, pullupMode, position: user.position }).filter((d) => !d.isTest);
  const setRows = await prisma.setLog.findMany({ where: { athleteId: user.id, trackKey, week } });

  // Post-session rating (RPE x minutes) is only asked for in Phase 4 (In-Season, key phase5) and the
  // Camp Bridge: it feeds the in-season load tracking. Earlier phases never prompt for it.
  const askRpe = trackKey === "phase5" || trackKey === "camp_bridge";
  const ratings: Record<string, { rpe: number; durationMin: number }> = {};
  if (askRpe) {
    const rated = await prisma.sessionEntry.findMany({ where: { athleteId: user.id, type: "lift" } });
    for (const r of rated) ratings[r.date] = { rpe: r.rpe, durationMin: r.durationMin };
  }

  // Testing / retest weeks: max-effort tests spread across specific days,
  // logged with the test form below rather than set by set.
  const liftItems: LiftItem[] = LIFTS.map(
    (l): { key: LiftKey; label: string; lift: RawLift | undefined } => ({
      key: l.key,
      label: l.label,
      lift: period?.lifts?.[l.key] as RawLift | undefined,
    })
  ).filter((item): item is LiftItem => Boolean(item.lift));
  const testGroups: { day: string; items: LiftItem[] }[] = [];
  if (testWeek) {
    const byDay = new Map<string, LiftItem[]>();
    for (const item of liftItems) {
      const day = item.lift.day ?? "Unscheduled";
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day)!.push(item);
    }
    for (const [day, items] of byDay.entries()) testGroups.push({ day, items });
    testGroups.sort((a, b) => {
      const ai = DAY_ORDER.indexOf(a.day);
      const bi = DAY_ORDER.indexOf(b.day);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
  }

  function TestCard({ item }: { item: LiftItem }) {
    const { key, label, lift } = item;
    const e1rm = latestByLift[key]?.e1RM;
    const target = e1rm != null ? computeTargetWeight(e1rm, lift.pctE1RM) : null;
    return (
      <div className="border border-line rounded-lg p-3">
        <div className="font-bold">{label}</div>
        <div className="text-sm text-muted">
          {formatSetsReps(lift)} {lift.pctE1RM != null ? `@ ${lift.pctE1RM}% e1RM` : ""}
        </div>
        {target ? (
          <div className="num text-xl font-semibold mt-1">
            {target.high ? `${target.low}–${target.high}` : target.low} lb
          </div>
        ) : key === "pullup" && (lift.mode === "test" || lift.mode === "retest") && !lift.note ? (
          <div className="text-sm text-muted mt-1 flex flex-col gap-1">
            {PULLUP_TEST.map((p, i) => (
              <p key={i}>
                {p.lead && <span className="font-semibold text-fg">{p.lead} </span>}
                {p.text}
              </p>
            ))}
          </div>
        ) : (
          <div className="text-sm text-muted mt-1">{lift.note}</div>
        )}
      </div>
    );
  }

  const trackLabel =
    trackKey === "phase1" || trackKey === "phase2"
      ? variant === "MULTI_SPORT"
        ? "Your track: Multi-Sport Maintenance (2 days/week)"
        : "Your track: Full (4 days/week)"
      : null;

  const info = weekInfo(trackKey, week);
  // Prep (Phase 0 Weeks 6-7): the weight-room day is loggable here, like Phase 1. Saved through /api/home as the
  // Full gym version (HomeLog); a complete day counts on the attendance page (Present tap = weight room, else App).
  const prepLog = prepWeekOf(trackKey, week) ? await homeDayViews(user, trackKey, week, ["GYM"], true) : null;
  const p0w = trackKey === "phase0" ? phase0Week(week, user.position ?? null) : null;
  const testWeekStart = mondayOf(todayISO()); // a test logged this week marks its day done on the buttons
  const todayName = DAY_ORDER[(new Date(todayISO() + "T00:00:00").getDay() + 6) % 7];

  return (
    <div>
      <NavBar role="PLAYER" name={user.name} />
      <main className="max-w-3xl mx-auto px-4 py-5 flex flex-col gap-5">
        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="text-xs uppercase tracking-wide text-accent font-display font-semibold">
            {track?.name ?? "Program"}
          </div>
          <h2 className="text-lg mt-0.5">{period?.label ?? "This week"}</h2>
          {info?.dates && <div className="text-sm text-muted mt-0.5">{info.dates}</div>}
          {info?.note && <p className="text-sm mt-2">{info.note}</p>}
          {trackLabel && <div className="text-sm text-muted mt-1">{trackLabel}</div>}
          {(trackKey === "phase1" || trackKey === "phase2") && !testWeek && (
            <p className="text-xs text-muted mt-2">
              Load bias: linemen train at the upper end of the +/-2.5 percentage-point band around the prescribed %, skill
              positions at the lower end (never above 87% of your e1RM in the heaviest weeks). Your coach will tell you which you are.
            </p>
          )}
          {(trackKey === "phase1" || trackKey === "phase2") && !testWeek && laneFor(user.position, period?.index ?? 1).mixed && (
            <p className="text-xs text-muted mt-1">
              You play a lineman spot on one side of the ball and a skill spot on the other, so you alternate: this is a{" "}
              <span className="text-fg font-semibold">
                {laneFor(user.position, period?.index ?? 1).lane === "LINE" ? "lineman" : "skill"}
              </span>{" "}
              week
              {trackKey === "phase1"
                ? laneFor(user.position, period?.index ?? 1).lane === "LINE"
                  ? " (standard circuit stations)."
                  : " (Jump Station replaces one circuit station)."
                : "."}
            </p>
          )}
          {track?.trailingNote && <p className="text-sm text-muted mt-2">{track.trailingNote}</p>}

        </div>

        {trackKey === "phase0" ? (
          prepLog?.days && p0w ? (
            <div className="flex flex-col gap-3">
              <div className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-1.5">
                <div className="text-xs uppercase tracking-wide text-muted font-semibold">
                  Phase 0 &middot; {p0w.label} &middot; {p0w.title}
                </div>
                <p className="text-sm">Log your sets for the day below, then tap Save.</p>
                {!prepLog.ok && <p className="text-sm text-warning">Logging isn&rsquo;t switched on yet. Tell your coach.</p>}
              </div>
              <HomeWeek days={prepLog.days} readOnly={user.role !== "PLAYER" || !prepLog.ok} todayName={todayName} versions={["GYM"]} where="week" />
              {p0w.footer && (
                <div className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-2 text-sm text-muted">
                  {p0w.footer.map((f, i) => (
                    <p key={i}>{f}</p>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <Phase0Days week={week} position={user.position ?? null} />
          )
        ) : testWeek ? (
          <div className="flex flex-col gap-3">
            <DayPicker
              days={testGroups.map((g) => {
                const done = g.items.filter((it) => (latestByLift[it.key]?.date ?? "") >= testWeekStart).length;
                return { day: g.day, complete: done === g.items.length, started: done > 0, done, total: g.items.length };
              })}
              initial={(testGroups.find((g) => g.day === todayName) ?? testGroups[0])?.day ?? ""}
            >
              {testGroups.map((group) => (
                <div key={group.day} className="bg-surface border border-line rounded-xl p-4 flex flex-col gap-3">
                  <h3 className="text-base uppercase tracking-wide font-display">{group.day}</h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {group.items.map((item) => (
                      <TestCard key={item.key} item={item} />
                    ))}
                  </div>
                </div>
              ))}
            </DayPicker>
            <p className="text-sm text-muted px-1">
              No test is scheduled Wednesday. Friday is for the overhead press and any make-ups (a missed squat or deadlift
              only if the other lower-body test was at least 48 hours earlier; otherwise it moves to Week 2). Log each max with
              &ldquo;Log a test max&rdquo; below. Start every test day with the NMT warm-up, and warm up to the top set with
              an empty-bar set and 2-3 ascending sets.
            </p>
          </div>
        ) : planDays.length === 0 ? (
          <div className="bg-surface border border-line rounded-xl p-4 text-sm text-muted">
            No barbell lifts are scheduled for this period.
          </div>
        ) : (
          <DayCards
            days={planDays}
            rows={setRows}
            latest={latestByLift}
            dayNotes={info?.dayNotes}
            bodyweight={user.bodyweight}
            askRpe={askRpe}
            ratings={ratings}
          />
        )}

        {trackKey !== "phase0" && (
          <LogForms
            currentE1RMs={Object.fromEntries(LIFTS.map((l) => [l.key, latestByLift[l.key]?.e1RM ?? null]))}
            bodyweight={user.bodyweight}
            showSession={askRpe}
            showTest={testFormOpen}
          />
        )}
        {testWeek && !testFormOpen && testWin.open && (
          <p className="text-sm text-muted">
            Test entry is open {testWin.label ?? "during the test week"} only. For a make-up or an older test, ask a coach to enter it.
          </p>
        )}
      </main>
    </div>
  );
}
