import {mutation} from './_generated/server';
import {internal} from './_generated/api';
import {v} from 'convex/values';
import {getAuthUserId} from './utils/auth';

const MAX_INQUIRIES_PER_DAY = 10;

export const sendInquiry = mutation({
  args: v.object({
    message: v.string(),
  }),
  handler: async (ctx, {message}) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error('Authentication is required to send an inquiry.');
    }

    if (!message.trim() || message.length > 2000) {
      throw new Error('Inquiry message must be 1-2000 characters.');
    }

    const user = await ctx.db.get(userId);

    if (!user?.email) {
      throw new Error('Failed to retrieve user email.');
    }

    const profile = await ctx.db
      .query('userProfiles')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();
    if (!profile) throw new Error('User profile not found.');

    // Letters share the email quota with the sign-in links.
    const today = new Date().toISOString().slice(0, 10);
    const sentToday =
      profile.inquiryDate === today ? (profile.inquiryCount ?? 0) : 0;
    if (sentToday >= MAX_INQUIRIES_PER_DAY) {
      throw new Error('Too many inquiries today.');
    }
    await ctx.db.patch(profile._id, {
      inquiryDate: today,
      inquiryCount: sentToday + 1,
    });

    await ctx.scheduler.runAfter(0, internal.internals.sendEmailAction, {
      fromEmail: user.email,
      subject: '[Martie] 편지쓰기',
      message,
    });

    return {success: true};
  },
});
