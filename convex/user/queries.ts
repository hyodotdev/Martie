import {query} from '../_generated/server';
import type {Doc} from '../_generated/dataModel';
import {getAuthUserId} from '../utils/auth';
import {isPremiumActive} from '../utils/premium';
import {streakToday, streakYesterday} from '../utils/streakDate';

/**
 * The streak still alive today. The stored count is only rewritten by the next
 * daily quiz, so a missed day without a freeze has to be noticed here.
 */
function liveStreak(profile: Doc<'userProfiles'>): number {
  const isAlive =
    profile.lastStreakDate === streakToday() ||
    profile.lastStreakDate === streakYesterday() ||
    (profile.streakFreezeCount ?? 0) > 0;
  return isAlive ? (profile.currentStreak ?? 0) : 0;
}

export const currentUser = query({
  handler: async (ctx) => {
    try {
      const userId = await getAuthUserId(ctx);
      // 로그인되지 않은 경우 null 반환
      if (!userId) return null;

      const user = await ctx.db.get(userId);

      // 사용자를 찾을 수 없는 경우 null 반환
      if (!user?.email) return null;

      const profile = await ctx.db
        .query('userProfiles')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .first();

      let avatarUrl: string | null = null;

      if (profile?.avatarUrlId) {
        try {
          avatarUrl = await ctx.storage.getUrl(profile.avatarUrlId);
        } catch (error) {
          console.error('Failed to fetch avatar URL:', error);
        }
      }

      return {
        ...user,
        level: profile?.level ?? 1,
        totalPoints: profile?.totalPoints ?? 0,
        displayName: profile?.displayName,
        deletedAt: profile?.deletedAt,
        avatarUrl,
        lastQuizCursor: profile?.lastQuizCursor,
        // Streak fields
        currentStreak: profile ? liveStreak(profile) : 0,
        longestStreak: profile?.longestStreak ?? 0,
        lastStreakDate: profile?.lastStreakDate,
        streakFreezeCount: profile?.streakFreezeCount ?? 0,
        // Feather
        featherCount: profile?.featherCount ?? 0,
        // Premium verified by the server, whichever store sold it.
        isPremium: profile ? isPremiumActive(profile) : false,
        premiumExpiration: profile?.premiumExpiration,
        hasCertifiedBadge: profile?.hasCertifiedBadge ?? false,
      };
    } catch (error) {
      console.error('Failed to fetch current user:', error);
      return null;
    }
  },
});

export const getUserCategories = query({
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const profile = await ctx.db
      .query('userProfiles')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    return profile?.categoryIds || [];
  },
});

// Get user's bulb count from server
export const getBulbCount = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);

    if (!userId) {
      return null; // User not logged in
    }

    const userProfile = await ctx.db
      .query('userProfiles')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    return userProfile?.bulbCount ?? 0;
  },
});
