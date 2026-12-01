import {defineTable} from 'convex/server';
import {v} from 'convex/values';

// Rewarded-ad server callbacks (LevelPlay, and AdMob as `admob:<id>`), one
// row per delivered event so retries never grant twice.
export const adRewardEventsTable = defineTable({
  eventId: v.string(),
  userId: v.id('users'),
  bulbsGranted: v.number(),
  createdAt: v.number(),
})
  .index('by_eventId', ['eventId'])
  .index('by_user_and_created', ['userId', 'createdAt']);
