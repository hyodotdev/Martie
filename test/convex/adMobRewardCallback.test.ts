/**
 * @jest-environment node
 */
import {generateKeyPairSync, sign} from 'node:crypto';
import {adMobRewardCallback} from '../../convex/adReward';

// The callback tests below mock verification; these use the real module.
const {derToP1363, resetAdMobKeyCache, verifyAdMobCallback} =
  jest.requireActual<typeof import('../../convex/utils/admob')>(
    '../../convex/utils/admob',
  );

const {privateKey, publicKey} = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
});
const keys = [
  {
    keyId: 3335741209,
    base64: publicKey.export({type: 'spki', format: 'der'}).toString('base64'),
  },
];
const fetchKeys = jest.fn(async () => keys);

// Builds a callback the way AdMob does: the signature covers the query up to
// `&signature=` and is web-safe base64 DER.
const callbackUrl = (params: Record<string, string>, keyId = 3335741209) => {
  const content = new URLSearchParams(params).toString();
  const signature = sign('sha256', Buffer.from(content), privateKey)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `https://example.invalid/admob/reward?${content}&signature=${signature}&key_id=${keyId}`;
};
const now = Date.UTC(2026, 11, 2, 12, 0);
const params = (extra: Record<string, string> = {}) => ({
  ad_network: '5450213213286189855',
  ad_unit: '9139457607',
  reward_amount: '2',
  reward_item: 'bulb',
  timestamp: String(now - 60000),
  transaction_id: 'tx-1',
  ...extra,
});

describe('verifyAdMobCallback', () => {
  beforeEach(() => {
    resetAdMobKeyCache();
    fetchKeys.mockClear();
  });

  it('accepts a signature made by the published key', async () => {
    await expect(
      verifyAdMobCallback(callbackUrl(params({user_id: 'user-a'})), fetchKeys),
    ).resolves.toBe(true);
  });

  it('rejects tampered content, unknown keys and a missing signature', async () => {
    const url = callbackUrl(params({user_id: 'user-a'}));
    await expect(
      verifyAdMobCallback(url.replace('user-a', 'user-b'), fetchKeys),
    ).resolves.toBe(false);
    await expect(
      verifyAdMobCallback(callbackUrl(params(), 1), fetchKeys),
    ).resolves.toBe(false);
    await expect(
      verifyAdMobCallback(
        `https://example.invalid/admob/reward?${new URLSearchParams(params())}`,
        fetchKeys,
      ),
    ).resolves.toBe(false);
  });

  it('refetches the keys for an unknown key id at most every ten minutes', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await verifyAdMobCallback(callbackUrl(params()), fetchKeys);
    await verifyAdMobCallback(callbackUrl(params(), 1), fetchKeys);
    expect(fetchKeys).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 11 * 60 * 1000);
    await verifyAdMobCallback(callbackUrl(params(), 1), fetchKeys);
    expect(fetchKeys).toHaveBeenCalledTimes(2);
    clock.mockRestore();
  });

  it('keeps the cached keys when a refresh fails', async () => {
    await verifyAdMobCallback(callbackUrl(params()), fetchKeys);
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.now() + 11 * 60 * 1000);
    fetchKeys.mockRejectedValueOnce(new Error('offline'));
    await expect(
      verifyAdMobCallback(callbackUrl(params(), 1), fetchKeys),
    ).resolves.toBe(false);
    await expect(
      verifyAdMobCallback(callbackUrl(params()), fetchKeys),
    ).resolves.toBe(true);
    clock.mockRestore();
  });

  it('converts DER signatures with padded integers', () => {
    const r = new Uint8Array(33).fill(0x80);
    r[0] = 0;
    const s = new Uint8Array(31).fill(0x01);
    const der = Uint8Array.from([0x30, 68, 0x02, 33, ...r, 0x02, 31, ...s]);
    const out = derToP1363(der);
    expect(out.slice(0, 32)).toEqual(r.slice(1));
    expect(out.slice(32)).toEqual(Uint8Array.from([0, ...s]));
  });
});

jest.mock('../../convex/utils/admob', () => ({
  ...jest.requireActual('../../convex/utils/admob'),
  verifyAdMobCallback: jest.fn(),
}));

describe('adMobRewardCallback', () => {
  const callback = (
    adMobRewardCallback as unknown as {
      _handler: (
        ctx: {runMutation: jest.Mock},
        request: Request,
      ) => Promise<Response>;
    }
  )._handler;
  const verify = jest.requireMock<{verifyAdMobCallback: jest.Mock}>(
    '../../convex/utils/admob',
  ).verifyAdMobCallback;
  const env = {...process.env};
  const request = (extra: Record<string, string> = {}) =>
    new Request(callbackUrl(params(extra)));
  jest.spyOn(console, 'log').mockImplementation(() => undefined);

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    verify.mockResolvedValue(true);
  });

  afterEach(() => {
    process.env = {...env};
    (Date.now as jest.Mock).mockRestore();
  });

  it('grants the signed-in account in grant mode', async () => {
    process.env.ADMOB_SSV_MODE = 'grant';
    const runMutation = jest.fn().mockResolvedValue('granted');
    const response = await callback(
      {runMutation},
      request({user_id: 'user-a'}),
    );
    expect(response.status).toBe(200);
    expect(runMutation).toHaveBeenCalledWith(expect.anything(), {
      eventId: 'admob:tx-1',
      appUserId: 'user-a',
      dryRun: false,
    });
  });

  it('runs in shadow mode until grant mode is on', async () => {
    const runMutation = jest.fn().mockResolvedValue('granted');
    await callback({runMutation}, request({user_id: 'user-a'}));
    expect(runMutation).toHaveBeenCalledWith(expect.anything(), {
      eventId: 'admob:tx-1',
      appUserId: 'user-a',
      dryRun: true,
    });
  });

  it('acknowledges battle ads and guests without granting', async () => {
    const runMutation = jest.fn();
    for (const extra of [{custom_data: 'battle', user_id: 'user-a'}, {}]) {
      expect((await callback({runMutation}, request(extra))).status).toBe(200);
    }
    expect(runMutation).not.toHaveBeenCalled();
  });

  it("ignores other publishers' ad units", async () => {
    process.env.ADMOB_SSV_MODE = 'grant';
    const runMutation = jest.fn();
    const response = await callback(
      {runMutation},
      request({user_id: 'user-a', ad_unit: '1234567890'}),
    );
    expect(response.status).toBe(200);
    expect(runMutation).not.toHaveBeenCalled();
  });

  it('rejects bad signatures and expired events', async () => {
    const runMutation = jest.fn();
    verify.mockResolvedValueOnce(false);
    expect(
      (await callback({runMutation}, request({user_id: 'user-a'}))).status,
    ).toBe(403);
    expect(
      (
        await callback(
          {runMutation},
          request({user_id: 'user-a', timestamp: String(now - 8 * 86400000)}),
        )
      ).status,
    ).toBe(410);
    expect(runMutation).not.toHaveBeenCalled();
  });
});
