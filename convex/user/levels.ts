/**
 * Level thresholds shared by the server and the level screen: 100 points for
 * the first level up, then 200, 400, 800, ... more for each next one.
 */
export const MAX_LEVEL = 10;

const LEVEL_THRESHOLDS = Array.from(
  {length: MAX_LEVEL - 1},
  (_, i) => 100 + 200 * (2 ** i - 1),
);

export function levelForPoints(totalPoints: number): number {
  return LEVEL_THRESHOLDS.filter((points) => totalPoints >= points).length + 1;
}

/** Progress toward the next level; `pointsNeeded` is null at the top level. */
export function levelProgress(
  level: number,
  totalPoints: number,
): {progress: number; pointsNeeded: number | null} {
  if (level >= MAX_LEVEL) return {progress: 100, pointsNeeded: null};
  const from = level > 1 ? LEVEL_THRESHOLDS[level - 2] : 0;
  const to = LEVEL_THRESHOLDS[level - 1];
  const progress = ((totalPoints - from) / (to - from)) * 100;
  return {
    progress: Math.min(100, Math.max(0, progress)),
    pointsNeeded: Math.max(0, to - totalPoints),
  };
}
