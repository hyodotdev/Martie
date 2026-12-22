import type {Doc} from '../_generated/dataModel';

export const isPremiumActive = (profile: Doc<'userProfiles'>): boolean =>
  !!profile.isPremium &&
  (!profile.premiumExpiration || profile.premiumExpiration > Date.now());
