import type {Doc, Id} from '../_generated/dataModel';
import type {MutationCtx, QueryCtx} from '../_generated/server';
import {GROUP_SIZE, getWeekStart, nextTier, rankGroup} from './logic';

export type LeagueMember = {
  league: Doc<'leagues'>;
  weeklyXp: number;
  displayName: string;
};

/** A group's players for one week. Deleted accounts take no place in it. */
export async function getGroupMembers(
  ctx: QueryCtx,
  groupId: string,
  weekStart: string,
): Promise<{members: LeagueMember[]; deleted: Doc<'leagues'>[]}> {
  const leagues = (
    await ctx.db
      .query('leagues')
      .withIndex('by_group_and_xp', (q) => q.eq('groupId', groupId))
      .collect()
  ).filter((league) => league.weekStart === weekStart);
  const profiles = await Promise.all(
    leagues.map((league) =>
      ctx.db
        .query('userProfiles')
        .withIndex('by_user', (q) => q.eq('userId', league.userId))
        .first(),
    ),
  );

  const members: LeagueMember[] = [];
  const deleted: Doc<'leagues'>[] = [];
  leagues.forEach((league, i) => {
    const profile = profiles[i];
    if (!profile || profile.deletedAt) deleted.push(league);
    else {
      members.push({
        league,
        weeklyXp: league.weeklyXp,
        displayName: profile.displayName,
      });
    }
  });
  return {members, deleted};
}

/** Hands out seats in the first groups of the week that still have room. */
export function createSeatFinder(
  ctx: QueryCtx,
  weekStart: string,
): (tier: string) => Promise<string> {
  const open = new Map<string, {index: number; free: number}>();
  const groupIdOf = (tier: string, index: number) =>
    `${tier}_${weekStart}_${index}`;
  const freeSeats = async (tier: string, index: number) => {
    const taken = await ctx.db
      .query('leagues')
      .withIndex('by_group_and_xp', (q) =>
        q.eq('groupId', groupIdOf(tier, index)),
      )
      .take(GROUP_SIZE);
    return GROUP_SIZE - taken.length;
  };

  return async (tier) => {
    let group = open.get(tier) ?? {index: 0, free: await freeSeats(tier, 0)};
    while (group.free <= 0) {
      const index = group.index + 1;
      group = {index, free: await freeSeats(tier, index)};
    }
    open.set(tier, {index: group.index, free: group.free - 1});
    return groupIdOf(tier, group.index);
  };
}

/**
 * Closes a finished week for one group: promotes and demotes by the final
 * standings and seats everyone in the current week.
 */
export async function settleGroup(
  ctx: MutationCtx,
  groupId: string,
  weekStart: string,
): Promise<void> {
  const currentWeek = getWeekStart();
  if (weekStart >= currentWeek) return;

  const {members, deleted} = await getGroupMembers(ctx, groupId, weekStart);
  const findSeat = createSeatFinder(ctx, currentWeek);
  const standings = rankGroup(members, groupId, 1);
  for (const standing of standings) {
    if (!standing.member) continue;
    const {league} = standing.member;
    const tier = nextTier(league.tier, standing, standings.length);
    await ctx.db.patch(league._id, {
      tier,
      weeklyXp: 0,
      weekStart: currentWeek,
      groupId: await findSeat(tier),
    });
  }
  // Kept out of the groups people play in, but not left behind in an old week.
  for (const league of deleted) {
    await ctx.db.patch(league._id, {
      weeklyXp: 0,
      weekStart: currentWeek,
      groupId: `inactive_${currentWeek}`,
    });
  }
}

/** My league row for the current week, closing last week first if needed. */
export async function getCurrentLeague(
  ctx: MutationCtx,
  userId: Id<'users'>,
): Promise<Doc<'leagues'> | null> {
  const league = await ctx.db
    .query('leagues')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .first();
  if (!league || league.weekStart >= getWeekStart()) return league;
  await settleGroup(ctx, league.groupId, league.weekStart);
  return ctx.db.get(league._id);
}

/** Adds weekly XP for players who joined the league. */
export async function addLeagueXp(
  ctx: MutationCtx,
  userId: Id<'users'>,
  xp: number,
): Promise<void> {
  const league = await getCurrentLeague(ctx, userId);
  if (!league) return;
  await ctx.db.patch(league._id, {weeklyXp: league.weeklyXp + xp});
}
