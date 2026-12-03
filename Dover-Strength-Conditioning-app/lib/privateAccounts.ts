// Player accounts kept off the leaderboard (every lift board and the 40-yard dash). Everything else works as
// normal for them: This Week, At Home, Calendar, Progress, tests and the coach pages.
// Keyed by user id, so renaming the account (or changing its username) does not put it back on the board.
export const PRIVATE_ATHLETE_IDS = new Set<string>([
  "cmwqvofgy0000iirnxgkxo7we", // Coach Quinones's own player profile (created as "test athlete"), Dec 3, 2026
]);

export function onLeaderboard(athleteId: string): boolean {
  return !PRIVATE_ATHLETE_IDS.has(athleteId);
}
