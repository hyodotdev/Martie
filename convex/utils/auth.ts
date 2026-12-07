import {components} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import type {ActionCtx, MutationCtx, QueryCtx} from '../_generated/server';

/** The signed-in user. */
export async function getAuthUserId(
  ctx: QueryCtx | MutationCtx | ActionCtx,
): Promise<Id<'users'> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  // A Convex Auth 2 token names a session, which lives until sign-out,
  // revocation or expiry. This is the lookup of its `getAuthUserId`.
  const session = await ctx.runQuery(components.auth.public.getSession, {
    sessionId: identity.subject,
  });
  return session === null ? null : (session.userId as Id<'users'>);
}
