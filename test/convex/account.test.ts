import {sendInquiry} from '../../convex/actions';
import {deleteAccount, updateProfile} from '../../convex/user/mutations';
import {getAuthUserId} from '../../convex/utils/auth';
import {createFakeCtx, handlerOf} from './battle/fakeDb';

jest.mock('../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

type ProfileArgs = {
  displayName?: string;
  description?: string;
  jobTitle?: string;
};
const update = handlerOf<ProfileArgs, string>(updateProfile);
const remove = handlerOf<Record<string, never>, {success: boolean}>(
  deleteAccount,
);
const inquire = handlerOf<{message: string}, {success: boolean}>(sendInquiry);

async function setup() {
  const fake = createFakeCtx();
  const userId = await fake.ctx.db.insert('users', {email: 'me@example.com'});
  jest.mocked(getAuthUserId).mockResolvedValue(userId as never);
  const profileId = await fake.ctx.db.insert('userProfiles', {
    userId,
    email: 'me@example.com',
    displayName: 'Me',
    level: 3,
    totalPoints: 700,
  });
  return {...fake, userId, profile: () => fake.find(profileId)!};
}

describe('updateProfile', () => {
  it('trims the name and leaves everything else alone', async () => {
    const {ctx, profile} = await setup();
    await update(ctx, {displayName: '  Quiz King ', jobTitle: 'King'});
    expect(profile()).toMatchObject({
      displayName: 'Quiz King',
      level: 3,
      totalPoints: 700,
    });
    expect(profile()).not.toHaveProperty('jobTitle');
  });

  it('keeps the old name when the new one is blank', async () => {
    const {ctx, profile} = await setup();
    await update(ctx, {displayName: '   '});
    expect(profile().displayName).toBe('Me');
  });

  it('refuses a name that is taken or text that is too long', async () => {
    const {ctx} = await setup();
    await ctx.db.insert('userProfiles', {userId: 'x', displayName: 'Taken'});
    await expect(update(ctx, {displayName: 'Taken'})).rejects.toThrow();
    await expect(
      update(ctx, {displayName: 'a'.repeat(41)}),
    ).rejects.toThrow();
    await expect(
      update(ctx, {description: 'a'.repeat(501)}),
    ).rejects.toThrow();
  });
});

it('signs out the other devices of a deleted account', async () => {
  const {ctx, profile} = await setup();
  const runMutation = jest.fn(async (_ref: unknown, _args: unknown) => []);
  await remove(
    Object.assign(ctx, {
      auth: {getUserIdentity: async () => ({subject: 'this-device'})},
      runQuery: async () => [
        {sessionId: 'this-device'},
        {sessionId: 'tablet'},
      ],
      runMutation,
    }),
    {},
  );
  expect(profile().deletedAt).toBeDefined();
  expect(runMutation.mock.calls[0][1]).toEqual({sessionIds: ['tablet']});
});

it('takes ten letters a day from one player', async () => {
  const {ctx} = await setup();
  for (let i = 0; i < 10; i++) await inquire(ctx, {message: 'Hello'});
  await expect(inquire(ctx, {message: 'Hello'})).rejects.toThrow();
  expect(ctx.scheduler.runAfter).toHaveBeenCalledTimes(10);
});
