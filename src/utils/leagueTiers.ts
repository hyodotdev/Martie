import {t} from '../STRINGS';

export const TIER_EMOJIS: Record<string, string> = {
  bronze: '🥉',
  silver: '🥈',
  gold: '🥇',
  diamond: '💎',
  master: '👑',
};

export const TIER_COLORS: Record<string, string> = {
  bronze: '#CD7F32',
  silver: '#C0C0C0',
  gold: '#FFD700',
  diamond: '#B9F2FF',
  master: '#FF6B6B',
};

/** Localized tier name; a tier this version does not know keeps its own name. */
export function getLeagueTierName(tier: string): string {
  switch (tier) {
    case 'bronze':
      return t('league.bronze');
    case 'silver':
      return t('league.silver');
    case 'gold':
      return t('league.gold');
    case 'diamond':
      return t('league.diamond');
    case 'master':
      return t('league.master');
    default:
      return tier;
  }
}
