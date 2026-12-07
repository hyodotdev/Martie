import {defineTable} from 'convex/server';
import {v} from 'convex/values';

// Fixed review-code sign-in attempts left per address this hour.
export const reviewCodeAttemptsTable = defineTable({
  email: v.string(),
  lastAttemptTime: v.number(),
  attemptsLeft: v.number(),
}).index('by_email', ['email']);
