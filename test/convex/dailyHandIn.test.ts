import {completeDailyChallenge} from '../../convex/dailyChallenge/mutations';
import {displayedOptions} from '../../convex/quizResult/grading';
import {getAuthUserId} from '../../convex/utils/auth';
import {createFakeCtx, handlerOf} from './battle/fakeDb';

jest.mock('../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

type Submitted = {
  quizId: string;
  isCorrect: boolean;
  selectedOptionIndex: number;
  timeSpentMs: number;
};
type Outcome = {
  correctCount: number;
  streakOutcome?: string;
  alreadyCompleted?: true;
};

const complete = handlerOf<{results: Submitted[]}, Outcome>(
  completeDailyChallenge,
);

const OPTIONS = [
  {key: 'a', isAnswer: true},
  {key: 'b'},
  {key: 'c'},
  {key: 'd'},
];

async function setUp() {
  const fake = createFakeCtx();
  const {db} = fake.ctx;
  const categoryId = await db.insert('categories', {name: 'SPORTS'});
  const addQuiz = (creatorUserId?: string) =>
    db.insert('quizzes', {
      categoryId,
      level: 1,
      key: 'k',
      answerKey: 'k',
      options: OPTIONS,
      creatorUserId,
    });
  const yesterdayQuiz = await addQuiz('creator');
  const todayQuiz = await addQuiz();
  await db.insert('dailyChallenges', {
    date: '2026-12-21',
    quizIds: [yesterdayQuiz],
    categoryId,
  });
  await db.insert('dailyChallenges', {
    date: '2026-12-22',
    quizIds: [todayQuiz],
    categoryId,
  });
  const profileId = await db.insert('userProfiles', {
    userId: 'solver',
    currentStreak: 4,
    longestStreak: 4,
    lastStreakDate: '2026-12-20',
  });
  const creatorId = await db.insert('userProfiles', {userId: 'creator'});
  const answer = (quizId: string): Submitted => ({
    quizId,
    isCorrect: true,
    selectedOptionIndex: displayedOptions(quizId, OPTIONS).findIndex(
      (option) => option.isAnswer,
    ),
    timeSpentMs: 1000,
  });
  return {...fake, yesterdayQuiz, todayQuiz, profileId, creatorId, answer};
}

describe('completeDailyChallenge around the UTC day change', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(getAuthUserId).mockResolvedValue('solver' as never);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("credits yesterday's quiz to yesterday and leaves today's open", async () => {
    jest.setSystemTime(new Date('2026-12-22T00:03:00Z'));
    const {ctx, find, table, profileId, yesterdayQuiz, todayQuiz, answer} =
      await setUp();

    const late = await complete(ctx, {results: [answer(yesterdayQuiz)]});
    expect(late).toMatchObject({correctCount: 1, streakOutcome: 'continued'});
    expect(find(profileId)).toMatchObject({
      currentStreak: 5,
      lastStreakDate: '2026-12-21',
    });
    expect(table('quizResults')[0].createdAt).toBe('2026-12-21T23:59:59.999Z');

    const today = await complete(ctx, {results: [answer(todayQuiz)]});
    expect(today).toMatchObject({correctCount: 1, streakOutcome: 'continued'});
    expect(find(profileId)).toMatchObject({
      currentStreak: 6,
      lastStreakDate: '2026-12-22',
    });
  });

  it("keeps the streak date when yesterday's quiz arrives after today's", async () => {
    jest.setSystemTime(new Date('2026-12-22T00:10:00Z'));
    const {ctx, find, profileId, yesterdayQuiz, todayQuiz, answer} =
      await setUp();

    await complete(ctx, {results: [answer(todayQuiz)]});
    const late = await complete(ctx, {results: [answer(yesterdayQuiz)]});

    expect(late.streakOutcome).toBe('same_day');
    expect(find(profileId)).toMatchObject({lastStreakDate: '2026-12-22'});
  });

  it("refuses yesterday's quiz once the grace hour is over", async () => {
    jest.setSystemTime(new Date('2026-12-22T01:00:00Z'));
    const {ctx, table, yesterdayQuiz, answer} = await setUp();

    await expect(
      complete(ctx, {results: [answer(yesterdayQuiz)]}),
    ).rejects.toThrow("Results do not match today's quiz");
    expect(table('quizResults')).toHaveLength(0);
  });

  it('gives the quiz author one feather per solver', async () => {
    jest.setSystemTime(new Date('2026-12-21T12:00:00Z'));
    const {ctx, find, creatorId, yesterdayQuiz, answer} = await setUp();
    await ctx.db.insert('quizResults', {
      userId: 'solver',
      quizId: yesterdayQuiz,
      isCorrect: true,
      createdAt: '2026-12-01T00:00:00.000Z',
    });

    await complete(ctx, {results: [answer(yesterdayQuiz)]});

    expect(find(creatorId)?.featherCount).toBeUndefined();
  });
});
