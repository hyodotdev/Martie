import {internalAction} from './_generated/server';
import {internal} from './_generated/api';
import {v} from 'convex/values';
import {sendResendEmail} from './utils/resendClient';

const RESEND_API_KEY = process.env.AUTH_RESEND_KEY;
// The player was already told the letter went out, so keep trying for a day.
const SEND_RETRY_DELAYS_MS = [
  60 * 1000,
  10 * 60 * 1000,
  60 * 60 * 1000,
  24 * 60 * 60 * 1000,
];

export const sendEmailAction = internalAction({
  args: v.object({
    fromEmail: v.string(),
    subject: v.string(),
    message: v.string(),
    attempt: v.optional(v.number()),
  }),
  handler: async (
    ctx,
    {fromEmail, subject, message, attempt = 0},
  ): Promise<{success: boolean}> => {
    try {
      await sendResendEmail(RESEND_API_KEY, {
        // Resend only sends from a verified domain, so the player's address
        // goes in the reply-to.
        from: 'Martie <martie@hyo.dev>',
        reply_to: fromEmail,
        to: ['hyo@hyo.dev'],
        subject: subject,
        text: `${message}\n\nFrom: ${fromEmail}`,
      });
      return {success: true};
    } catch (error) {
      console.error('Email sending error:', error);
      const delay = SEND_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) throw new Error(`Failed to send email`);
      await ctx.scheduler.runAfter(delay, internal.internals.sendEmailAction, {
        fromEmail,
        subject,
        message,
        attempt: attempt + 1,
      });
      return {success: false};
    }
  },
});
