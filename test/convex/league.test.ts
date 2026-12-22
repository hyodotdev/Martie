import {joinLeague, weeklyReset} from '../../convex/league/mutations';
import {getMyLeague} from '../../convex/league/queries';
import {addLeagueXp} from '../../convex/league/helpers';
import {
  GROUP_SIZE,
  generateBotXp,
  rankGroup,
  weekElapsed,
} from '../../convex/league/logic';
import {getAuthUserId} from '../../convex/utils/auth';
import {createFakeCtx, handlerOf, type FakeCtx} from './battle/fakeDb';

jest.mock('../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

type LeagueView = {
  myRank: number;
  totalMembers: number;
  demoteThreshold: number;
  members: {displayName: string; isMe: boolean; isBot: boolean}[];
};

const join = handlerOf<Record<string, never>, string>(joinLeague);
const reset = handlerOf<Record<string, never>, void>(weeklyReset);
const myLeague = handlerOf<Record<string, never>, LeagueView | null>(getMyLeague);

const LAST_WEEK = '2026-12-14';
const THIS_WEEK = '2026-12-21';
const GROUP = `silver_${LAST_WEEK}_0`;

let fake: ReturnType<typeof createFakeCtx>;
let ctx: FakeCtx;

async function addPlayer(
  userId: string,
  league: {weeklyXp?: number; tier?: string; weekStart?: string; groupId?: string} = {},
  profile: Record<string, unknown> = {},
): Promise<string> {
  await ctx.db.insert('userProfiles', {userId, displayName: userId, ...profile});
  return ctx.db.insert('leagues', {
    userId,
    tier: 'silver',
    weeklyXp: 0,
    weekStart: LAST_WEEK,
    groupId: GROUP,
    ...league,
  });
}
const row = (userId: string) =>
  fake.table('leagues').find((league) => league.userId === userId)!;
const addXp = (userId: string, xp: number) =>
  addLeagueXp(ctx as never, userId as never, xp);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(`${THIS_WEEK}T00:00:30Z`));
  fake = createFakeCtx();
  ctx = fake.ctx;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('weekly league standings', () => {
  it('ranks a player ahead of a bot on equal XP', () => {
    const standings = rankGroup([{weeklyXp: 0}], GROUP, 0);
    expect(standings).toHaveLength(GROUP_SIZE);
    expect(standings[0]).toMatchObject({rank: 1, bot: null});
  });

  it('lets bots earn their XP over the week', () => {
    const topBot = (elapsed: number) => rankGroup([], GROUP, elapsed)[0].weeklyXp;
    expect(topBot(0)).toBe(0);
    expect(topBot(0.5)).toBeGreaterThan(0);
    expect(topBot(0.5)).toBeLessThan(topBot(1));
    const best = Math.max(
      ...Array.from({length: GROUP_SIZE}, (_, i) => generateBotXp(GROUP, i)),
    );
    expect(topBot(1)).toBe(best);
    expect(weekElapsed(LAST_WEEK, Date.now())).toBe(1);
  });

  it('shows the place that will decide promotion', async () => {
    jest.setSystemTime(new Date('2026-12-20T23:59:59Z'));
    await addPlayer('low', {weeklyXp: 1});
    await addPlayer('top', {weeklyXp: 1000});
    jest.mocked(getAuthUserId).mockResolvedValue('low' as never);
    const view = (await myLeague(ctx, {}))!;
    expect(view.totalMembers).toBe(GROUP_SIZE);
    expect(view.myRank).toBeGreaterThan(5);

    jest.setSystemTime(new Date(`${THIS_WEEK}T00:00:30Z`));
    await reset(ctx, {});
    expect(row('top').tier).toBe('gold');
    // Second among the real players, but not among the thirty on screen.
    expect(row('low').tier).toBe(
      view.myRank > view.demoteThreshold ? 'bronze' : 'silver',
    );
  });

  it('has no demotion places in bronze and hides deleted accounts', async () => {
    await addPlayer('me', {tier: 'bronze', weekStart: THIS_WEEK});
    await addPlayer(
      'gone',
      {tier: 'bronze', weekStart: THIS_WEEK, weeklyXp: 500},
      {deletedAt: '2026-12-21T00:00:00Z'},
    );
    jest.mocked(getAuthUserId).mockResolvedValue('me' as never);
    const view = (await myLeague(ctx, {}))!;
    expect(view.demoteThreshold).toBe(view.totalMembers);
    expect(view.members.some((m) => m.displayName === 'gone')).toBe(false);
    expect(view.myRank).toBe(1);
  });
});

describe('closing a week', () => {
  it('settles the group before adding XP earned ahead of the reset', async () => {
    await addPlayer('early', {weeklyXp: 1000});
    await addPlayer('idle', {weeklyXp: 0});
    await addXp('early', 15);
    expect(row('early')).toMatchObject({
      tier: 'gold',
      weeklyXp: 15,
      weekStart: THIS_WEEK,
      groupId: `gold_${THIS_WEEK}_0`,
    });
    // Everyone in the group is judged by the same final standings.
    expect(row('idle')).toMatchObject({weekStart: THIS_WEEK, weeklyXp: 0});
    expect(row('idle').tier).not.toBe('gold');

    await reset(ctx, {});
    expect(row('early')).toMatchObject({tier: 'gold', weeklyXp: 15});
  });

  it('also closes weeks an earlier reset missed', async () => {
    await addPlayer('old', {
      weekStart: '2026-11-30',
      groupId: 'silver_2026-11-30_0',
      weeklyXp: 1000,
    });
    await reset(ctx, {});
    expect(row('old')).toMatchObject({tier: 'gold', weekStart: THIS_WEEK});
    expect(ctx.scheduler.runAfter).not.toHaveBeenCalled();
  });

  it('continues in another run when many groups are left', async () => {
    for (let i = 0; i < 6; i++) {
      await addPlayer(`u${i}`, {groupId: `silver_${LAST_WEEK}_${i}`});
    }
    await reset(ctx, {});
    expect(ctx.scheduler.runAfter).toHaveBeenCalledTimes(1);
    await reset(ctx, {});
    expect(
      fake.table('leagues').every((league) => league.weekStart === THIS_WEEK),
    ).toBe(true);
  });
});

describe('seats', () => {
  it('fills a group to its size before opening the next', async () => {
    const groupId = `bronze_${THIS_WEEK}_0`;
    for (let i = 0; i < GROUP_SIZE - 1; i++) {
      await addPlayer(`u${i}`, {tier: 'bronze', weekStart: THIS_WEEK, groupId});
    }
    for (const userId of ['a', 'b']) {
      jest.mocked(getAuthUserId).mockResolvedValue(userId as never);
      await join(ctx, {});
    }
    expect(row('a').groupId).toBe(groupId);
    expect(row('b').groupId).toBe(`bronze_${THIS_WEEK}_1`);
  });
});
