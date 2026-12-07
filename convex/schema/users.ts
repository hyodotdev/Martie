import {defineTable} from 'convex/server';
import {v} from 'convex/values';

// The users table of Convex Auth 0.0.x, which created every account before
// 2.8.0. Convex Auth 2 adds users through `convex/emailAuth.ts`.
export const usersTable = defineTable({
  name: v.optional(v.string()),
  image: v.optional(v.string()),
  email: v.optional(v.string()),
  emailVerificationTime: v.optional(v.number()),
  phone: v.optional(v.string()),
  phoneVerificationTime: v.optional(v.number()),
  isAnonymous: v.optional(v.boolean()),
})
  .index('email', ['email'])
  .index('phone', ['phone']);
