import {finalizeAmazonPurchase} from '../../convex/purchase/mutations';
import {getToday} from '../../convex/dailyChallenge/queries';
import {getResultsStatsByCategory} from '../../convex/quizResult/query';
import {getMySubmissionsPaginated} from '../../convex/quizSubmission/queries';
import {currentUser, getUserCategories} from '../../convex/user/queries';
import {getAuthUserId} from '../../convex/utils/auth';
import {createFakeCtx, handlerOf} from './battle/fakeDb';

jest.mock('../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

const NOW = Date.parse('2026-12-23T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const me = handlerOf<
  Record<string, never>,
  {currentStreak: number; isPremium: boolean} | null
>(currentUser);
const amazon = handlerOf<Record<string, unknown>, {alreadyRecorded: boolean}>(
  finalizeAmazonPurchase,
);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});
afterEach(() => jest.useRealTimers());

async function setup(profile: Record<string, unknown> = {}) {
  const fake = createFakeCtx();
  const userId = await fake.ctx.db.insert('users', {email: 'me@example.com'});
  jest.mocked(getAuthUserId).mockResolvedValue(userId as never);
  const profileId = await fake.ctx.db.insert('userProfiles', {
    userId,
    displayName: 'Me',
    ...profile,
  });
  return {...fake, userId, profile: () => fake.find(profileId)!};
}

it('gives a guest no categories instead of an error', async () => {
  const {ctx} = await setup({categoryIds: ['science']});
  const categories = handlerOf<Record<string, never>, string[]>(
    getUserCategories,
  );
  expect(await categories(ctx, {})).toEqual(['science']);
  jest.mocked(getAuthUserId).mockResolvedValue(null);
  expect(await categories(ctx, {})).toEqual([]);
});

describe('currentUser', () => {
  it.each([
    ['played today', {lastStreakDate: '2026-12-23'}, 5],
    ['played yesterday', {lastStreakDate: '2026-12-22'}, 5],
    ['missed a day', {lastStreakDate: '2026-12-21'}, 0],
    [
      'missed a day with a freeze',
      {lastStreakDate: '2026-12-21', streakFreezeCount: 1},
      5,
    ],
  ])('shows the streak that is alive: %s', async (_label, fields, expected) => {
    const {ctx} = await setup({currentStreak: 5, ...fields});
    expect((await me(ctx, {}))?.currentStreak).toBe(expected);
  });

  it('reports premium only until it expires', async () => {
    const active = await setup({isPremium: true, premiumExpiration: NOW + 1});
    expect((await me(active.ctx, {}))?.isPremium).toBe(true);
    const expired = await setup({isPremium: true, premiumExpiration: NOW - 1});
    expect((await me(expired.ctx, {}))?.isPremium).toBe(false);
  });
});

describe('getToday', () => {
  // Released quiz screens swap their questions when this query runs again, so
  // it may only watch for the next quiz when the screen asks for it.
  it.each([
    [false, 0],
    [true, 1],
  ])(
    'watches the newest quiz only on request: %s',
    async (followDay, reads) => {
      const {ctx} = await setup();
      const categoryId = await ctx.db.insert('categories', {name: 'SCIENCE'});
      for (const date of ['2026-12-22', '2026-12-23'])
        await ctx.db.insert('dailyChallenges', {date, categoryId, quizIds: []});

      const query = ctx.db.query;
      let newestReads = 0;
      ctx.db.query = ((name: string) => {
        const chain = query(name);
        const {order} = chain;
        if (name === 'dailyChallenges')
          chain.order = (direction) => {
            newestReads += 1;
            return order(direction);
          };
        return chain;
      }) as typeof query;

      const today = await handlerOf<
        {followDay?: boolean},
        {date: string} | null
      >(getToday)(ctx, followDay ? {followDay} : {});
      expect(today?.date).toBe('2026-12-23');
      expect(newestReads).toBe(reads);
    },
  );
});

describe('Amazon subscriptions', () => {
  const receipt = {
    productId: 'dev.hyo.martie.premium',
    transactionId: 'amazon:receipt-1',
    amount: 0,
    currency: 'USD',
    sandbox: false,
  };

  it('runs until the renewal date and moves with it, never back', async () => {
    const {ctx, userId, profile, table} = await setup();
    await amazon(ctx, {
      ...receipt,
      userId,
      renewalTimeMillis: NOW + 10 * DAY_MS,
    });
    expect(profile().premiumExpiration).toBe(NOW + 10 * DAY_MS);

    jest.setSystemTime(NOW + 10 * DAY_MS);
    const renewed = {
      ...receipt,
      userId,
      renewalOnly: true,
      renewalTimeMillis: NOW + 40 * DAY_MS,
    };
    await expect(amazon(ctx, renewed)).resolves.toMatchObject({
      alreadyRecorded: true,
    });
    await amazon(ctx, {...renewed, renewalTimeMillis: NOW + 20 * DAY_MS});
    expect(profile().premiumExpiration).toBe(NOW + 40 * DAY_MS);
    expect(table('purchases')).toHaveLength(1);
  });

  it('grants a plan length when Amazon sends no renewal date', async () => {
    const {ctx, userId, profile} = await setup();
    await amazon(ctx, {...receipt, userId});
    expect(profile().premiumExpiration).toBe(NOW + 30 * DAY_MS);
  });

  it('does not hand an unrecorded receipt to whoever is signed in', async () => {
    const {ctx, userId, profile, table} = await setup();
    await expect(
      amazon(ctx, {
        ...receipt,
        userId,
        renewalOnly: true,
        renewalTimeMillis: NOW + DAY_MS,
      }),
    ).rejects.toThrow('not recorded');
    expect(profile().isPremium).toBeUndefined();
    expect(table('purchases')).toHaveLength(0);
  });
});

it('counts one feather per player, however often they answer', async () => {
  const {ctx, userId} = await setup();
  await ctx.db.insert('quizSubmissions', {userId, quizId: 'q1'});
  for (const [solver, isCorrect] of [
    ['a', true],
    ['a', true],
    ['b', false],
    [userId, true],
  ] as const) {
    await ctx.db.insert('quizResults', {
      quizId: 'q1',
      userId: solver,
      isCorrect,
    });
  }
  const list = handlerOf<
    {paginationOpts: {numItems: number; cursor: null}},
    {page: {solveCount: number; feathersEarned: number}[]}
  >(getMySubmissionsPaginated);
  const {page} = await list(ctx, {paginationOpts: {numItems: 5, cursor: null}});
  expect(page[0]).toMatchObject({solveCount: 3, feathersEarned: 1});
});

it('reports category results from the running totals', async () => {
  const {ctx, userId} = await setup();
  const categoryId = await ctx.db.insert('categories', {name: 'HISTORY'});
  await ctx.db.insert('rankCategories', {
    userId,
    categoryId,
    totalAttempts: 3,
    correctAnswers: 2,
  });
  await ctx.db.insert('rankCategories', {
    userId,
    categoryId: 'categories:gone',
    totalAttempts: 1,
    correctAnswers: 1,
  });
  const stats = handlerOf<Record<string, never>, unknown[]>(
    getResultsStatsByCategory,
  );
  expect(await stats(ctx, {})).toEqual([
    {
      categoryId,
      categoryName: 'HISTORY',
      totalAttempts: 3,
      correctAttempts: 2,
      winRate: 66.7,
    },
  ]);
});
