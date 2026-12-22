import {internalAction} from './_generated/server';
import {v} from 'convex/values';
import {sendResendEmail} from './utils/resendClient';

const RESEND_API_KEY = process.env.AUTH_RESEND_KEY;

export const sendEmailAction = internalAction({
  args: v.object({
    fromEmail: v.string(),
    subject: v.string(),
    message: v.string(),
  }),
  handler: async (ctx, {fromEmail, subject, message}) => {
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
      throw new Error(`Failed to send email`);
    }
  },
});
