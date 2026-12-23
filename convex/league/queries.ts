import {getAuthUserId} from '../utils/auth';
import {query} from '../_generated/server';
import {getGroupMembers} from './helpers';
import {
  DEMOTE_COUNT,
  PROMOTE_COUNT,
  canDemote,
  rankGroup,
  weekElapsed,
} from './logic';

/**
 * 내 리그 정보 + 같은 그룹 랭킹 (봇 포함)
 */
export const getMyLeague = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const myLeague = await ctx.db
      .query('leagues')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .first();

    if (!myLeague) return null;

    const {groupId, tier, weekStart, weeklyXp} = myLeague;
    const {members} = await getGroupMembers(ctx, groupId, weekStart);
    const standings = rankGroup(
      members,
      groupId,
      weekElapsed(weekStart, Date.now()),
    ).map((standing) => {
      const shared = {weeklyXp: standing.weeklyXp, tier, rank: standing.rank};
      return standing.member
        ? {
            ...shared,
            odI: standing.member.league.userId as string,
            displayName: standing.member.displayName,
            isMe: standing.member.league.userId === userId,
            isBot: false,
          }
        : {
            ...shared,
            odI: standing.bot.id,
            displayName: standing.bot.name,
            isMe: false,
            isBot: true,
          };
    });
    const totalMembers = standings.length;

    return {
      tier,
      weeklyXp,
      weekStart,
      myRank: standings.findIndex((member) => member.isMe) + 1,
      totalMembers,
      promoteThreshold: PROMOTE_COUNT,
      // Nobody drops below bronze, so bronze has no demotion places.
      demoteThreshold: canDemote(tier)
        ? totalMembers - DEMOTE_COUNT
        : totalMembers,
      members: standings,
    };
  },
});
