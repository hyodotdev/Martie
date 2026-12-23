import {getAuthUserId} from '../../../convex/utils/auth';
import {
  advance,
  buzz,
  createRoom,
  heartbeat,
  joinRoom,
  kickGuest,
  launch,
  leave,
  requestRematch,
  setReady,
  sweepStaleRooms,
} from '../../../convex/battle/mutations';
import {
  getMyBattleStats,
  getRoom,
  listMyBattles,
  listMyRivals,
} from '../../../convex/battle/queries';
import {
  BATTLE_BUZZ_GRACE_MS,
  BATTLE_JUDGE_MS,
  BATTLE_COUNTDOWN_MS,
  BATTLE_LAUNCH_MS,
  BATTLE_PRESENCE_STALE_MS,
  BATTLE_QUESTION_COUNT,
  BATTLE_ROOM_IDLE_MS,
} from '../../../convex/battle/logic';
import {createFakeCtx, handlerOf, type FakeCtx} from './fakeDb';

jest.mock('../../../convex/utils/auth', () => ({getAuthUserId: jest.fn()}), {
  virtual: true,
});

const HOST = 'users:host';
const GUEST = 'users:guest';

type Result = {ok: boolean; [key: string]: unknown};
type CodeArgs = {code: string};

const call = {
  createRoom: handlerOf<Record<string, never>, Result & {code?: string}>(createRoom),
  joinRoom: handlerOf<CodeArgs, Result>(joinRoom),
  setReady: handlerOf<CodeArgs & {ready: boolean}, Result>(setReady),
  // Tests name options by their quiz key; clients send the shuffled slot.
  buzz: (c: FakeCtx, args: CodeArgs & {index: number; optionKey: string}) =>
    handlerOf<CodeArgs & {index: number; optionKey: string}, Result>(buzz)(c, {
      ...args,
      optionKey: String(
        (currentRound().optionKeys as string[]).indexOf(args.optionKey),
      ),
    }),
  leave: handlerOf<CodeArgs, Result>(leave),
  heartbeat: handlerOf<CodeArgs, {serverNow: number}>(heartbeat),
  kickGuest: handlerOf<CodeArgs, Result>(kickGuest),
  requestRematch: handlerOf<CodeArgs, Result & {code?: string}>(requestRematch),
  advance: handlerOf<{battleId: string; phaseVersion: number}, void>(advance),
  launch: handlerOf<{battleId: string; launchAt: number}, void>(launch),
  sweep: handlerOf<Record<string, never>, number>(sweepStaleRooms),
  getRoom: handlerOf<CodeArgs & {language?: 'en'}, Record<string, unknown> | null>(
    getRoom,
  ),
  getMyBattleStats: handlerOf<Record<string, never>, Record<string, number> | null>(
    getMyBattleStats,
  ),
  listMyBattles: handlerOf<
    {paginationOpts: {numItems: number; cursor: string | null}},
    {page: Record<string, unknown>[]}
  >(listMyBattles),
  listMyRivals: handlerOf<
    {paginationOpts: {numItems: number; cursor: string | null}},
    {page: Record<string, unknown>[]}
  >(listMyRivals),
};

let clock = 1_000_000;
let fake: ReturnType<typeof createFakeCtx>;
let ctx: FakeCtx;

const as = (userId: string | null) => {
  (getAuthUserId as jest.Mock).mockResolvedValue(userId);
};
// The match being played is the newest room (a rematch opens a new one).
const battle = () => fake.table('battles').at(-1)!;
const profile = (userId: string) =>
  fake.table('userProfiles').find((p) => p.userId === userId)!;
const currentRound = () =>
  fake
    .table('battleRounds')
    .find((r) => r.battleId === battle()._id && r.index === battle().currentIndex)!;
const wrongKey = () =>
  (currentRound().optionKeys as string[]).find(
    (key) => key !== currentRound().correctOptionKey,
  )!;

async function runScheduled() {
  const {_id, phaseVersion, phaseEndsAt} = battle();
  clock = phaseEndsAt as number;
  await call.advance(ctx, {
    battleId: _id,
    phaseVersion: phaseVersion as number,
  });
}

// The lobby countdown reaching zero.
async function runLaunch() {
  const {_id, launchAt} = battle();
  clock = launchAt as number;
  await call.launch(ctx, {battleId: _id, launchAt: launchAt as number});
}

async function openMatch(): Promise<string> {
  as(HOST);
  const created = await call.createRoom(ctx, {});
  const code = created.code!;
  as(GUEST);
  await expect(call.joinRoom(ctx, {code})).resolves.toMatchObject({
    ok: true,
    role: 'guest',
  });
  as(HOST);
  await expect(call.setReady(ctx, {code, ready: true})).resolves.toEqual({
    ok: true,
    launching: false,
  });
  as(GUEST);
  await expect(call.setReady(ctx, {code, ready: true})).resolves.toEqual({
    ok: true,
    launching: true,
  });
  await runLaunch();
  return code;
}

beforeEach(async () => {
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  fake = createFakeCtx();
  ctx = fake.ctx;
  for (const userId of [HOST, GUEST]) {
    await ctx.db.insert('userProfiles', {
      userId,
      email: `${userId}@example.com`,
      displayName: userId === HOST ? 'Host' : 'Guest',
      level: 1,
      totalPoints: 0,
      bulbCount: 3,
    });
  }
  const categoryId = await ctx.db.insert('categories', {name: 'SCIENCE'});
  for (let i = 0; i < 12; i++) {
    await ctx.db.insert('quizzes', {
      categoryId,
      level: 1,
      key: `q${i}`,
      answerKey: `q${i}_answer`,
      indexes: [],
      options: [
        {key: `q${i}_a`, isAnswer: true},
        {key: `q${i}_b`},
        {key: `q${i}_c`},
      ],
    });
  }
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('battle match', () => {
  it('plays a full buzzer match and pays the winner both stakes', async () => {
    const code = await openMatch();
    expect(battle()).toMatchObject({status: 'playing', phase: 'countdown'});
    expect(battle().quizIds).toHaveLength(BATTLE_QUESTION_COUNT);
    expect(profile(HOST).bulbCount).toBe(2);
    expect(profile(GUEST).bulbCount).toBe(2);
    expect(fake.scheduled.at(-1)!.runAt).toBe(clock + BATTLE_COUNTDOWN_MS);

    // No question is visible during the countdown.
    as(GUEST);
    expect(await call.getRoom(ctx, {code})).toMatchObject({round: null});

    await runScheduled();
    expect(battle()).toMatchObject({phase: 'question', currentIndex: 0});
    const asked = await call.getRoom(ctx, {code});
    expect(asked).toMatchObject({
      round: {index: 0, correctOptionKey: null, first: null},
    });

    // Host misses, guest takes the second chance.
    clock += 2000;
    as(HOST);
    await expect(
      call.buzz(ctx, {code, index: 0, optionKey: wrongKey()}),
    ).resolves.toEqual({ok: true, correct: false});
    // Both see who buzzed, but not the verdict, during the judging pause.
    expect(battle().phase).toBe('judging');
    as(GUEST);
    expect(await call.getRoom(ctx, {code})).toMatchObject({
      hostScore: 0,
      round: {first: {role: 'host', correct: null}, winner: null},
    });
    await expect(
      call.buzz(ctx, {code, index: 0, optionKey: wrongKey()}),
    ).resolves.toEqual({ok: false, reason: 'not_in_round'});
    await runScheduled();
    expect(battle().phase).toBe('second_chance');
    expect(await call.getRoom(ctx, {code})).toMatchObject({
      round: {first: {role: 'host', correct: false}},
    });
    as(HOST);
    await expect(
      call.buzz(ctx, {code, index: 0, optionKey: wrongKey()}),
    ).resolves.toEqual({ok: false, reason: 'not_your_turn'});

    clock += 1500;
    as(GUEST);
    await expect(
      call.buzz(ctx, {
        code,
        index: 0,
        optionKey: currentRound().correctOptionKey as string,
      }),
    ).resolves.toEqual({ok: true, correct: true});
    expect(battle()).toMatchObject({phase: 'judging', guestScore: 0});
    await runScheduled();
    expect(battle()).toMatchObject({
      phase: 'reveal',
      guestScore: 1,
      guestCorrectMs: 1500,
    });
    expect(await call.getRoom(ctx, {code})).toMatchObject({
      round: {
        winner: 'guest',
        correctOptionKey: String(
          (currentRound().optionKeys as string[]).indexOf(
            currentRound().correctOptionKey as string,
          ),
        ),
      },
    });

    // Host answers every remaining question first and right.
    for (let index = 1; index < BATTLE_QUESTION_COUNT; index++) {
      await runScheduled();
      expect(battle()).toMatchObject({phase: 'question', currentIndex: index});
      clock += 1000;
      as(HOST);
      await call.buzz(ctx, {
        code,
        index,
        optionKey: currentRound().correctOptionKey as string,
      });
      await runScheduled(); // judging ends
    }
    await runScheduled();

    expect(battle()).toMatchObject({
      status: 'finished',
      outcome: 'host',
      endReason: 'completed',
      hostScore: 9,
      guestScore: 1,
    });
    expect(profile(HOST).bulbCount).toBe(4);
    expect(profile(GUEST).bulbCount).toBe(2);
    expect(
      fake.table('battlePlayers').map((p) => [p.userId, p.result, p.myScore]),
    ).toEqual([
      [HOST, 'win', 9],
      [GUEST, 'loss', 1],
    ]);

    as(HOST);
    const history = await call.listMyBattles(ctx, {
      paginationOpts: {numItems: 10, cursor: null},
    });
    expect(history.page).toEqual([
      expect.objectContaining({
        code,
        result: 'win',
        myScore: 9,
        opponentScore: 1,
        opponentName: 'Guest',
      }),
    ]);
  });

  it('keeps the question open for answers sent inside the grace window', async () => {
    const code = await openMatch();
    await runScheduled();
    const {phaseEndsAt} = battle();
    expect(fake.scheduled.at(-1)?.runAt).toBe(
      (phaseEndsAt as number) + BATTLE_BUZZ_GRACE_MS,
    );

    clock = (phaseEndsAt as number) + BATTLE_BUZZ_GRACE_MS - 100;
    as(HOST);
    await expect(
      call.buzz(ctx, {code, index: 0, optionKey: wrongKey()}),
    ).resolves.toEqual({ok: true, correct: false});
    expect(battle()).toMatchObject({phase: 'judging'});
    expect(fake.scheduled.at(-1)?.runAt).toBe(clock + BATTLE_JUDGE_MS);

    await runScheduled();
    expect(battle().phase).toBe('second_chance');
    expect(fake.scheduled.at(-1)?.runAt).toBe(
      (battle().phaseEndsAt as number) + BATTLE_BUZZ_GRACE_MS,
    );
  });

  it('reveals with no point when nobody answers, and ignores stale timers', async () => {
    await openMatch();
    await runScheduled();
    const staleVersion = battle().phaseVersion as number;
    await runScheduled();
    expect(battle()).toMatchObject({phase: 'reveal', hostScore: 0, guestScore: 0});

    await call.advance(ctx, {battleId: battle()._id, phaseVersion: staleVersion});
    expect(battle()).toMatchObject({phase: 'reveal', currentIndex: 0});
  });

  it('a draw refunds both stakes', async () => {
    await openMatch();
    await runScheduled();
    for (let index = 0; index < BATTLE_QUESTION_COUNT; index++) {
      await runScheduled(); // question times out
      await runScheduled(); // reveal ends
    }
    expect(battle()).toMatchObject({status: 'finished', outcome: 'draw'});
    expect(profile(HOST).bulbCount).toBe(3);
    expect(profile(GUEST).bulbCount).toBe(3);
    as(GUEST);
    expect(await call.getMyBattleStats(ctx, {})).toEqual({
      wins: 0,
      losses: 0,
      draws: 1,
      streak: 0,
      bestStreak: 0,
    });
  });

  it('keeps lifetime and head-to-head records across matches', async () => {
    const winAll = async (code: string, winner: string) => {
      await runScheduled();
      for (let index = 0; index < BATTLE_QUESTION_COUNT; index++) {
        as(winner);
        await call.buzz(ctx, {
          code,
          index,
          optionKey: currentRound().correctOptionKey as string,
        });
        await runScheduled(); // judging ends
        await runScheduled(); // reveal ends
      }
    };

    const first = await openMatch();
    await winAll(first, HOST);
    as(HOST);
    const second = (await call.requestRematch(ctx, {code: first})).code!;
    as(GUEST);
    await call.joinRoom(ctx, {code: second});
    for (const user of [HOST, GUEST]) {
      as(user);
      await call.setReady(ctx, {code: second, ready: true});
    }
    await runLaunch();
    await winAll(second, HOST);

    as(HOST);
    expect(await call.getMyBattleStats(ctx, {})).toEqual({
      wins: 2,
      losses: 0,
      draws: 0,
      streak: 2,
      bestStreak: 2,
    });
    as(GUEST);
    expect(await call.getRoom(ctx, {code: second})).toMatchObject({
      headToHead: {wins: 0, losses: 2, draws: 0},
      host: {record: {wins: 2, losses: 0, draws: 0}},
      guest: {record: {wins: 0, losses: 2, draws: 0}},
    });
    expect(fake.table('battleRivals')).toHaveLength(2);

    // Each player sees the other once in their rivals, from their own side.
    const rivals = await call.listMyRivals(ctx, {
      paginationOpts: {numItems: 10, cursor: null},
    });
    expect(rivals.page).toEqual([
      expect.objectContaining({
        opponentName: 'Host',
        avatarUrl: null,
        wins: 0,
        losses: 2,
        draws: 0,
      }),
    ]);
  });

  it('leaving a running match forfeits it to the other player', async () => {
    const code = await openMatch();
    await runScheduled();
    as(GUEST);
    await call.leave(ctx, {code});
    expect(battle()).toMatchObject({
      status: 'finished',
      outcome: 'host',
      endReason: 'forfeit',
      forfeitedBy: 'guest',
    });
    expect(profile(HOST).bulbCount).toBe(4);
    // A forfeit counts as a loss in the record.
    expect(await call.getMyBattleStats(ctx, {})).toMatchObject({losses: 1});
  });

  it('does not start or charge when the opponent has no bulb', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    await call.setReady(ctx, {code: code!, ready: true});
    await ctx.db.patch(profile(HOST)._id, {bulbCount: 0});
    as(GUEST);
    await call.setReady(ctx, {code: code!, ready: false});
    await call.setReady(ctx, {code: code!, ready: true});
    as(HOST);
    await expect(call.setReady(ctx, {code: code!, ready: true})).resolves.toEqual({
      ok: false,
      reason: 'insufficient_bulbs',
    });
    expect(battle()).toMatchObject({status: 'waiting', hostReady: false});
    expect(profile(GUEST).bulbCount).toBe(3);
  });
});

describe('battle fairness', () => {
  it('never sends quiz option keys, only shuffled slots', async () => {
    const code = await openMatch();
    await runScheduled();
    as(GUEST);
    const room = (await call.getRoom(ctx, {code})) as {
      round: {options: {key: string}[]; correctOptionKey: string | null};
    };
    expect(room.round.options.map((o) => o.key)).toEqual(['0', '1', '2']);
    expect(room.round.correctOptionKey).toBeNull();

    const correct = currentRound().correctOptionKey as string;
    await call.buzz(ctx, {code, index: 0, optionKey: correct});
    await runScheduled(); // judging ends
    const revealed = (await call.getRoom(ctx, {code})) as {
      round: {first: {optionKey: string}; correctOptionKey: string};
    };
    const slot = String((currentRound().optionKeys as string[]).indexOf(correct));
    expect(revealed.round.correctOptionKey).toBe(slot);
    expect(revealed.round.first.optionKey).toBe(slot);
  });

  it('rejects answers that are not a slot of this round', async () => {
    const code = await openMatch();
    await runScheduled();
    as(HOST);
    const raw = handlerOf<CodeArgs & {index: number; optionKey: string}, Result>(
      buzz,
    );
    for (const optionKey of ['9', '-1', '1.5', '', ' 1', currentRound().correctOptionKey as string]) {
      await expect(raw(ctx, {code, index: 0, optionKey})).resolves.toEqual({
        ok: false,
        reason: 'invalid_option',
      });
    }
  });
});

describe('battle costs', () => {
  it('starts a match without reading whole categories', async () => {
    for (let c = 0; c < 4; c++) {
      const categoryId = await ctx.db.insert('categories', {name: `C${c}`});
      for (let i = 0; i < 60; i++) {
        await ctx.db.insert('quizzes', {
          categoryId,
          level: 1,
          key: `c${c}_q${i}`,
          answerKey: `c${c}_q${i}_answer`,
          indexes: [],
          options: [{key: `c${c}_q${i}_a`, isAnswer: true}, {key: `c${c}_q${i}_b`}],
        });
      }
    }
    // Any full read of the quiz table would fail the match start.
    const query = ctx.db.query.bind(ctx.db);
    jest.spyOn(ctx.db, 'query').mockImplementation((name: string) => {
      const chain = query(name);
      if (name !== 'quizzes') return chain;
      const guarded: typeof chain = new Proxy(chain, {
        get: (target, prop, receiver) => {
          if (prop === 'collect') {
            return () => Promise.reject(new Error('collected all quizzes'));
          }
          const value = Reflect.get(target, prop, receiver);
          if (typeof value !== 'function') return value;
          // Keep guarding through withIndex/order, which return the chain.
          return (...args: unknown[]) => {
            const result = value.apply(target, args);
            return result === target ? guarded : result;
          };
        },
      });
      return guarded;
    });

    await openMatch();
    expect(battle().quizIds).toHaveLength(BATTLE_QUESTION_COUNT);
    expect(new Set(battle().quizIds as string[]).size).toBe(BATTLE_QUESTION_COUNT);
  });

  it('writes presence in the lobby but not during a match', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    clock += 5000;
    await call.heartbeat(ctx, {code: code!});
    expect(battle().hostSeenAt).toBe(clock);

    await ctx.db.patch(battle()._id, {status: 'playing'});
    const seenAt = battle().hostSeenAt;
    clock += 5000;
    await expect(call.heartbeat(ctx, {code: code!})).resolves.toEqual({
      serverNow: clock,
    });
    expect(battle().hostSeenAt).toBe(seenAt);
  });
});

describe('battle lobby', () => {
  it('needs sign-in and a bulb to open a room', async () => {
    as(null);
    await expect(call.createRoom(ctx, {})).resolves.toEqual({
      ok: false,
      reason: 'not_authenticated',
    });
    as(HOST);
    await ctx.db.patch(profile(HOST)._id, {bulbCount: 0});
    await expect(call.createRoom(ctx, {})).resolves.toEqual({
      ok: false,
      reason: 'insufficient_bulbs',
    });
  });

  it('a guest leaving frees the seat; the host leaving closes the room', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    as('users:third');
    await ctx.db.insert('userProfiles', {
      userId: 'users:third',
      email: 'third@example.com',
      displayName: 'Third',
      level: 1,
      totalPoints: 0,
      bulbCount: 1,
    });
    await expect(call.joinRoom(ctx, {code: code!})).resolves.toEqual({
      ok: false,
      reason: 'full',
    });

    as(GUEST);
    await call.leave(ctx, {code: code!});
    expect(battle().guestUserId).toBeUndefined();

    as(HOST);
    await call.leave(ctx, {code: code!});
    expect(battle()).toMatchObject({status: 'closed', endReason: 'host_left'});
  });

  it('counts down once both are ready and starts nothing if one backs out', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    await call.setReady(ctx, {code: code!, ready: true});
    as(HOST);
    await call.setReady(ctx, {code: code!, ready: true});
    expect(battle()).toMatchObject({
      status: 'waiting',
      launchAt: clock + BATTLE_LAUNCH_MS,
    });
    await expect(call.getRoom(ctx, {code: code!})).resolves.toMatchObject({
      launchAt: clock + BATTLE_LAUNCH_MS,
    });
    const {launchAt} = battle();

    as(GUEST);
    await call.setReady(ctx, {code: code!, ready: false});
    expect(battle().launchAt).toBeUndefined();
    clock = launchAt as number;
    await call.launch(ctx, {battleId: battle()._id, launchAt: launchAt as number});
    expect(battle().status).toBe('waiting');
    expect(profile(HOST).bulbCount).toBe(3);

    // Readying again restarts the countdown from the top.
    await call.setReady(ctx, {code: code!, ready: true});
    expect(battle().launchAt).toBe(clock + BATTLE_LAUNCH_MS);
    await runLaunch();
    expect(battle()).toMatchObject({status: 'playing', phase: 'countdown'});
  });

  it('unreadies an opponent who went offline so the lobby can start again', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    await call.setReady(ctx, {code: code!, ready: true});
    clock += BATTLE_PRESENCE_STALE_MS + 1;
    as(HOST);
    await expect(call.setReady(ctx, {code: code!, ready: true})).resolves.toEqual({
      ok: false,
      reason: 'opponent_offline',
    });
    expect(battle()).toMatchObject({hostReady: true, guestReady: false});

    // Once the guest is back and readies, the countdown starts as usual.
    as(GUEST);
    await call.heartbeat(ctx, {code: code!});
    await expect(call.setReady(ctx, {code: code!, ready: true})).resolves.toEqual({
      ok: true,
      launching: true,
    });
  });

  it('drops the countdown when a bulb is spent before it ends', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    await call.setReady(ctx, {code: code!, ready: true});
    as(HOST);
    await call.setReady(ctx, {code: code!, ready: true});
    await ctx.db.patch(profile(GUEST)._id, {bulbCount: 0});
    await runLaunch();
    expect(battle()).toMatchObject({
      status: 'waiting',
      hostReady: true,
      guestReady: false,
    });
    expect(battle().launchAt).toBeUndefined();
    expect(profile(HOST).bulbCount).toBe(3);
  });

  it('only the host can kick the guest, who then cannot come back', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    await call.setReady(ctx, {code: code!, ready: true});

    await expect(call.kickGuest(ctx, {code: code!})).resolves.toEqual({ok: false});

    as(HOST);
    await expect(call.kickGuest(ctx, {code: code!})).resolves.toEqual({ok: true});
    expect(battle()).toMatchObject({status: 'waiting', guestReady: false});
    expect(battle().guestUserId).toBeUndefined();

    as(GUEST);
    await expect(call.getRoom(ctx, {code: code!})).resolves.toMatchObject({
      myRole: null,
      kicked: true,
    });
    await expect(call.joinRoom(ctx, {code: code!})).resolves.toEqual({
      ok: false,
      reason: 'kicked',
    });

    as(HOST);
    await expect(call.kickGuest(ctx, {code: code!})).resolves.toEqual({ok: false});
    await expect(call.getRoom(ctx, {code: code!})).resolves.toMatchObject({
      myRole: 'host',
      kicked: false,
    });
  });

  it('a new room replaces the host’s open one', async () => {
    as(HOST);
    await call.createRoom(ctx, {});
    await call.createRoom(ctx, {});
    expect(fake.table('battles').map((b) => b.status)).toEqual([
      'closed',
      'waiting',
    ]);
  });

  it('keeps the room for a host who left the app to send the invite', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    clock += BATTLE_PRESENCE_STALE_MS + 1;
    await expect(call.sweep(ctx, {})).resolves.toBe(0);
    as(GUEST);
    await expect(call.joinRoom(ctx, {code: code!})).resolves.toMatchObject({
      ok: true,
      role: 'guest',
    });
  });

  it('lets another player take the seat of a guest who is gone', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    as(GUEST);
    await call.joinRoom(ctx, {code: code!});
    as(HOST);
    await call.setReady(ctx, {code: code!, ready: true});
    clock += BATTLE_PRESENCE_STALE_MS + 1;
    await ctx.db.insert('userProfiles', {
      userId: 'users:third',
      displayName: 'Third',
      bulbCount: 1,
    });
    as('users:third');
    await expect(call.joinRoom(ctx, {code: code!})).resolves.toMatchObject({
      ok: true,
      role: 'guest',
    });
    // The host readied against someone else, so they confirm again.
    expect(battle()).toMatchObject({
      guestUserId: 'users:third',
      hostReady: false,
      guestReady: false,
    });
    as(GUEST);
    await expect(call.getRoom(ctx, {code: code!})).resolves.toMatchObject({
      myRole: null,
      kicked: false,
    });
  });

  it('lets a premium player without bulbs battle, but not an expired one', async () => {
    await ctx.db.patch(profile(HOST)._id, {
      bulbCount: 0,
      isPremium: true,
      premiumExpiration: clock + 60_000,
    });
    const code = await openMatch();
    expect(battle()).toMatchObject({status: 'playing', stake: 0});
    await expect(call.getRoom(ctx, {code})).resolves.toMatchObject({stake: 0});
    // Nothing went in, so nothing comes out: neither side gains or loses.
    as(GUEST);
    await call.leave(ctx, {code});
    expect(battle().outcome).toBe('host');
    expect(profile(HOST).bulbCount).toBe(0);
    expect(profile(GUEST).bulbCount).toBe(3);

    await ctx.db.patch(profile(HOST)._id, {premiumExpiration: clock - 1});
    as(HOST);
    await expect(call.createRoom(ctx, {})).resolves.toMatchObject({
      reason: 'insufficient_bulbs',
    });
  });

  it('closes rooms whose host never came back', async () => {
    as(HOST);
    const {code} = await call.createRoom(ctx, {});
    clock += BATTLE_ROOM_IDLE_MS + 1;
    as(GUEST);
    await expect(call.joinRoom(ctx, {code: code!})).resolves.toEqual({
      ok: false,
      reason: 'host_offline',
    });
    await expect(call.sweep(ctx, {})).resolves.toBe(1);
    expect(battle().status).toBe('closed');
  });

  it('a rematch opens one shared room for both players', async () => {
    const code = await openMatch();
    as(GUEST);
    await call.leave(ctx, {code});

    as(GUEST);
    const first = await call.requestRematch(ctx, {code});
    as(HOST);
    const second = await call.requestRematch(ctx, {code});
    expect(first).toMatchObject({ok: true});
    expect(second.code).toBe(first.code);
    expect(fake.table('battles')[0].rematchCode).toBe(first.code);
  });

  it('opens a new rematch when the host of the asked one is gone', async () => {
    const code = await openMatch();
    as(GUEST);
    await call.leave(ctx, {code});
    const first = await call.requestRematch(ctx, {code});
    clock += BATTLE_PRESENCE_STALE_MS + 1;
    // The player who opened it finds their own room again.
    expect((await call.requestRematch(ctx, {code})).code).toBe(first.code);
    as(HOST);
    const second = await call.requestRematch(ctx, {code});
    expect(second).toMatchObject({ok: true});
    expect(second.code).not.toBe(first.code);
  });

  it('offers a new rematch after the asked one closed', async () => {
    const code = await openMatch();
    as(GUEST);
    await call.leave(ctx, {code});
    const first = await call.requestRematch(ctx, {code});
    as(HOST);
    expect(await call.getRoom(ctx, {code})).toMatchObject({
      rematchCode: first.code,
    });
    as(GUEST);
    await call.leave(ctx, {code: first.code!});
    as(HOST);
    expect(await call.getRoom(ctx, {code})).toMatchObject({rematchCode: null});
    await expect(call.requestRematch(ctx, {code})).resolves.toMatchObject({
      ok: true,
    });
  });
});
