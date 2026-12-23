import {sendEmailAction} from '../../convex/internals';
import {sendResendEmail} from '../../convex/utils/resendClient';

jest.mock('../../convex/utils/resendClient', () => ({
  sendResendEmail: jest.fn(async () => ({id: 'email'})),
}));

const send = (
  sendEmailAction as unknown as {
    _handler: (ctx: unknown, args: Record<string, string>) => Promise<unknown>;
  }
)._handler;

it("sends a player's letter from the verified domain and replies to them", async () => {
  await send({}, {
    fromEmail: 'player@example.com',
    subject: 'Letter',
    message: 'Hello',
  });

  expect(sendResendEmail).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({
      from: 'Martie <martie@hyo.dev>',
      reply_to: 'player@example.com',
    }),
  );
});

it('tries again later instead of losing the letter', async () => {
  jest.mocked(sendResendEmail).mockRejectedValueOnce(new Error('429'));
  const runAfter = jest.fn();
  await send(
    {scheduler: {runAfter}},
    {fromEmail: 'player@example.com', subject: 'Letter', message: 'Hello'},
  );
  expect(runAfter).toHaveBeenCalledWith(
    60 * 1000,
    expect.anything(),
    expect.objectContaining({message: 'Hello', attempt: 1}),
  );
});
