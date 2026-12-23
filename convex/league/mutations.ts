import {internal} from '../_generated/api';
import {internalMutation, mutation} from '../_generated/server';
import {getAuthUserId} from '../utils/auth';
import {createSeatFinder, getCurrentLeague, settleGroup} from './helpers';
import {getWeekStart} from './logic';

// Groups closed per run of the weekly reset, so one run stays small.
const GROUPS_PER_RESET_RUN = 5;

/**
 * 유저를 리그에 배정 (첫 참여 시)
 */
export const joinLeague = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;

    const existing = await getCurrentLeague(ctx, userId);
    if (existing) return existing._id;

    const weekStart = getWeekStart();
    return await ctx.db.insert('leagues', {
      userId,
      tier: 'bronze',
      weeklyXp: 0,
      weekStart,
      groupId: await createSeatFinder(ctx, weekStart)('bronze'),
    });
  },
});

/**
 * 주간 리그 리셋 (Cron에서 호출)
 * 끝난 주에 남아 있는 그룹을 몇 개씩 마감하고, 남으면 이어서 실행한다.
 */
export const weeklyReset = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const weekStart = getWeekStart();
    const findSeat = createSeatFinder(ctx, weekStart);
    for (let i = 0; i < GROUPS_PER_RESET_RUN; i++) {
      const league = await ctx.db
        .query('leagues')
        .withIndex('by_weekStart', (q) => q.lt('weekStart', weekStart))
        .first();
      if (!league) return;
      await settleGroup(
        ctx,
        league.groupId,
        league.weekStart,
        weekStart,
        findSeat,
      );
    }
    await ctx.scheduler.runAfter(0, internal.league.mutations.weeklyReset, {});
  },
});

/**
 * 스트릭 프리즈 구매 (벌브 10개)
 */
export const purchaseStreakFreeze = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;

    const userProfile = await ctx.db
      .query('userProfiles')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    if (!userProfile) throw new Error('User profile not found');

    const bulbCount = userProfile.bulbCount ?? 0;
    if (bulbCount < 10) throw new Error('Not enough bulbs (need 10)');

    const streakFreezeCount = userProfile.streakFreezeCount ?? 0;

    await ctx.db.patch(userProfile._id, {
      bulbCount: bulbCount - 10,
      streakFreezeCount: streakFreezeCount + 1,
      updatedAt: new Date().toISOString(),
    });

    return {streakFreezeCount: streakFreezeCount + 1};
  },
});
