/**
 * Weekly league rules, kept free of Convex so they can be unit tested. The
 * league screen and the weekly reset rank a group with the same functions, so
 * the place a player sees is the place that decides promotion.
 */

export const LEAGUE_TIERS = [
  'bronze',
  'silver',
  'gold',
  'diamond',
  'master',
] as const;
export const GROUP_SIZE = 30;
export const PROMOTE_COUNT = 5;
export const DEMOTE_COUNT = 5;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const BOT_NAMES = [
  'QuizMaster_Kim', 'BrainPower_J', 'SmartOwl_99', 'TriviaKing',
  'CuriousCat_7', 'WiseFox_21', 'QuizNinja', 'BrainStorm_X',
  'ThinkFast_88', 'KnowItAll_3', 'MindBlown_42', 'QuizWhiz_5',
  'BrightStar_11', 'CleverBee_22', 'SharpMind_33', 'QuizHero_44',
  'SmartCookie', 'BrainWave_55', 'GeniusMode', 'QuizBolt_66',
  'FastThinker', 'WiseSage_77', 'TopBrain_88', 'QuizAce_99',
  'MindReader', 'BrainBox_12', 'QuizPro_34', 'SmartAlec_56',
  'ThinkBig_78', 'QuizStar_90',
];

/** The Monday (UTC, YYYY-MM-DD) of the week `date` falls in. */
export function getWeekStart(date: Date = new Date()): string {
  const day = date.getUTCDay();
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return monday.toISOString().split('T')[0];
}

/** How much of the week has passed, from 0 to 1. */
export function weekElapsed(weekStart: string, now: number): number {
  const start = Date.parse(`${weekStart}T00:00:00.000Z`);
  return Math.max(0, Math.min(1, (now - start) / WEEK_MS));
}

/** A bot's XP at the end of the week: fixed per seat, mostly under 80. */
export function generateBotXp(groupId: string, botIndex: number): number {
  let hash = 0;
  const seed = `${groupId}_bot_${botIndex}_xp`;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  const raw = Math.abs(hash) % 1000;
  if (raw < 300) return Math.abs(hash >> 3) % 20; // 30%: 0~19 XP
  if (raw < 700) return 20 + (Math.abs(hash >> 5) % 60); // 40%: 20~79 XP
  if (raw < 900) return 80 + (Math.abs(hash >> 7) % 50); // 20%: 80~129 XP
  return 130 + (Math.abs(hash >> 9) % 70); // 10%: 130~199 XP
}

export type Standing<T> = {rank: number; weeklyXp: number} & (
  | {member: T; bot: null}
  | {member: null; bot: {id: string; name: string}}
);

/**
 * The group from first to last, with bots in the empty seats. Bots collect
 * their XP over the week, and a player goes ahead of a bot on equal XP.
 */
export function rankGroup<T extends {weeklyXp: number}>(
  members: readonly T[],
  groupId: string,
  elapsed: number,
): Standing<T>[] {
  const players = members.map((member) => ({
    weeklyXp: member.weeklyXp,
    member,
    bot: null,
  }));
  const bots = Array.from(
    {length: Math.max(0, GROUP_SIZE - members.length)},
    (_, i) => ({
      weeklyXp: Math.floor(generateBotXp(groupId, i) * elapsed),
      member: null,
      bot: {id: `bot_${i}`, name: BOT_NAMES[i % BOT_NAMES.length]},
    }),
  );
  return [...players, ...bots]
    .sort((a, b) => b.weeklyXp - a.weeklyXp)
    .map((entry, i) => ({...entry, rank: i + 1}));
}

export const canPromote = (tier: string): boolean =>
  tier !== LEAGUE_TIERS[LEAGUE_TIERS.length - 1];

export const canDemote = (tier: string): boolean => tier !== LEAGUE_TIERS[0];

/** The tier a final place leads to. A week without XP never promotes. */
export function nextTier(
  tier: string,
  {rank, weeklyXp}: {rank: number; weeklyXp: number},
  totalMembers: number,
): string {
  const index = LEAGUE_TIERS.findIndex((name) => name === tier);
  if (index === -1) return tier;
  if (rank <= PROMOTE_COUNT) {
    return canPromote(tier) && weeklyXp > 0 ? LEAGUE_TIERS[index + 1] : tier;
  }
  if (rank > totalMembers - DEMOTE_COUNT && canDemote(tier)) {
    return LEAGUE_TIERS[index - 1];
  }
  return tier;
}
