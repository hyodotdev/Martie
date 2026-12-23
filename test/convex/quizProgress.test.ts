import {getQuizzesPaginated} from '../../convex/quiz/queries';
import {displayedOptions} from '../../convex/quizResult/grading';
import {saveQuizResult} from '../../convex/quizResult/mutation';
import {updateUserLevel} from '../../convex/user/mutations';
import {getAuthUserId} from '../../convex/utils/auth';
import {createFakeCtx, handlerOf, type FakeCtx} from './battle/fakeDb';

jest.mock('../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

const USER = 'users:me';
const feed = handlerOf<
  {paginationOpts: {numItems: number; cursor: null}; lastKey?: string},
  {page: {key: string}[]}
>(getQuizzesPaginated);
const save = handlerOf<Record<string, unknown>, string>(saveQuizResult);
const levelUp = handlerOf<
  Record<string, never>,
  {newLevel: number; totalPoints: number; levelUp: boolean}
>(updateUserLevel);

const OPTIONS = [{key: 'a', isAnswer: true}, {key: 'b'}];
let fake: ReturnType<typeof createFakeCtx>;
let ctx: FakeCtx;
let profileId: string;
let quizIds: string[];
let science: string;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-23T03:00:00Z'));
  jest.mocked(getAuthUserId).mockResolvedValue(USER as never);
  fake = createFakeCtx();
  ctx = fake.ctx;
  profileId = await ctx.db.insert('userProfiles', {
    userId: USER,
    email: 'me@example.com',
    level: 1,
  });
  science = await ctx.db.insert('categories', {name: 'SCIENCE'});
  const sports = await ctx.db.insert('categories', {name: 'SPORTS'});
  quizIds = [];
  for (let i = 0; i < 4; i++) {
    quizIds.push(
      await ctx.db.insert('quizzes', {
        categoryId: i < 2 ? science : sports,
        level: 1,
        key: `q${i}`,
        answerKey: `q${i}_answer`,
        options: OPTIONS,
      }),
    );
  }
});
afterEach(() => {
  jest.useRealTimers();
});

describe('quiz feed', () => {
  // Convex rejects a function that paginates twice.
  async function keysAfter(cursor?: string): Promise<string[]> {
    await ctx.db.patch(profileId, {lastQuizCursor: cursor});
    let paginated = 0;
    const query = ctx.db.query;
    ctx.db.query = (name: string) => {
      const chain = query(name);
      const {paginate} = chain;
      chain.paginate = async (opts) => {
        if (++paginated > 1) throw new Error('multiple paginated queries');
        return paginate(opts);
      };
      return chain;
    };
    const {page} = await feed(ctx, {paginationOpts: {numItems: 10, cursor: null}});
    ctx.db.query = query;
    return page.map((quiz) => quiz.key);
  }

  it('continues after the cursor and starts over at the end', async () => {
    await expect(keysAfter()).resolves.toEqual(['q0', 'q1', 'q2', 'q3']);
    await expect(keysAfter('q1')).resolves.toEqual(['q2', 'q3']);
    await expect(keysAfter('q3')).resolves.toEqual(['q0', 'q1', 'q2', 'q3']);
  });

  it('starts over when the chosen categories are finished', async () => {
    await ctx.db.insert('userCategories', {userId: USER, categoryId: science});
    await expect(keysAfter('q0')).resolves.toEqual(['q1']);
    await expect(keysAfter('q1')).resolves.toEqual(['q0', 'q1']);
  });
});

describe('scoring', () => {
  const answer = (quizId: string, correct: boolean) =>
    save(ctx, {
      quizId,
      isCorrect: correct,
      selectedOptionIndex: displayedOptions(quizId, OPTIONS).findIndex(
        (option) => !!option.isAnswer === correct,
      ),
    });
  const rank = () => fake.table('ranks')[0];
  const league = () => fake.table('leagues')[0];

  it('counts each quiz once a day, however often a set is replayed', async () => {
    await ctx.db.insert('leagues', {
      userId: USER,
      tier: 'bronze',
      weeklyXp: 0,
      weekStart: '2026-12-21',
      groupId: 'bronze_2026-12-21_0',
    });
    await answer(quizIds[0], false);
    await answer(quizIds[0], true);
    await answer(quizIds[0], true);
    await answer(quizIds[1], true);
    expect(rank().correctCount).toBe(2);
    expect(league().weeklyXp).toBe(10);
    expect(fake.table('quizResults')).toHaveLength(4);

    jest.setSystemTime(new Date('2026-12-24T03:00:00Z'));
    await answer(quizIds[0], true);
    expect(rank().correctCount).toBe(3);
    expect(league().weeklyXp).toBe(15);
  });

  it('levels up on the shared thresholds and never drops a level', async () => {
    await answer(quizIds[0], true);
    await expect(levelUp(ctx, {})).resolves.toEqual({
      newLevel: 2,
      totalPoints: 100,
      levelUp: true,
    });
    await ctx.db.patch(profileId, {level: 5});
    await expect(levelUp(ctx, {})).resolves.toMatchObject({
      newLevel: 5,
      levelUp: false,
    });
  });
});
