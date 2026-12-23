import {
  MAX_LEVEL,
  levelForPoints,
  levelProgress,
} from '../../convex/user/levels';
import {rankPositions} from '../../src/utils/rank';

describe('levels', () => {
  it.each([
    [0, 1],
    [99, 1],
    [100, 2],
    [300, 3],
    [700, 4],
    [25500, 9],
    [51099, 9],
    [51100, MAX_LEVEL],
    [999999, MAX_LEVEL],
  ])('%i points is level %i', (points, level) => {
    expect(levelForPoints(points)).toBe(level);
  });

  it('measures progress inside the level', () => {
    expect(levelProgress(1, 50)).toEqual({progress: 50, pointsNeeded: 50});
    expect(levelProgress(3, 500)).toEqual({progress: 50, pointsNeeded: 200});
  });

  it('has nothing left to reach at the top', () => {
    expect(levelProgress(MAX_LEVEL, 60000)).toEqual({
      progress: 100,
      pointsNeeded: null,
    });
  });
});

describe('rankPositions', () => {
  it('shares a rank between equal scores', () => {
    expect(rankPositions([9, 7, 7, 7, 3])).toEqual([1, 2, 2, 2, 5]);
    expect(rankPositions([])).toEqual([]);
  });
});
