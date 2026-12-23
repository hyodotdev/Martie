import {act, renderHook} from '@testing-library/react-native';
import {AppState, Platform} from 'react-native';
import {
  addAmazonBuyer,
  confirmAmazonBuyer,
  getAmazonBuyers,
  removeAmazonBuyer,
} from '../../../src/utils/amazonBuyer';
import type {FunctionReference} from 'convex/server';
import {
  listUnfinishedPurchases,
  useServerPremium,
  useStorePurchaseRecovery,
} from '../../../src/hooks/useStorePurchaseRecovery';

const mockFinish = jest.fn();
const mockAvailable = jest.fn();
const mockPendingIOS = jest.fn();
const mockVerify: Record<string, jest.Mock> = {
  'iap:verifyPurchase': jest.fn(),
  'apple:verifyApplePurchase': jest.fn(),
  'amazon:verifyAmazonPurchase': jest.fn(),
};
let mockProfile: {isPremium?: boolean; premiumExpiration?: number} = {};
const mockSetServerPremium = jest.fn();
let mockUserId: string | undefined = 'user-a';
const mockStore: Record<string, string> = {};

jest.mock('../../../src/STRINGS', () => ({t: (key: string) => key}));
jest.mock('../../../src/utils/storage', () => ({
  Storage: {AmazonBuyers: 'AmazonBuyers'},
  storage: {
    getString: (key: string) => mockStore[key],
    set: (key: string, value: string) => {
      mockStore[key] = value;
    },
  },
}));

jest.mock('../../../src/utils/iap', () => ({
  finishTransaction: (...args: unknown[]) => mockFinish(...args),
  getAvailablePurchases: () => mockAvailable(),
  getPendingTransactionsIOS: () => mockPendingIOS(),
}));
jest.mock('convex/react', () => ({
  useAction: (reference: FunctionReference<'action'>) =>
    mockVerify[
      jest
        .requireActual<typeof import('convex/server')>('convex/server')
        .getFunctionName(reference)
    ],
  useQuery: () => (mockUserId ? {_id: mockUserId, ...mockProfile} : undefined),
  useConvexAuth: () => ({isAuthenticated: !!mockUserId}),
}));
jest.mock('@backpackapp-io/react-native-toast', () => ({
  toast: {success: jest.fn()},
}));
jest.mock('../../../src/utils/analytics', () => ({logEvent: jest.fn()}));
jest.mock('../../../src/stores/userStore', () => ({
  useUserStore: {
    getState: () => ({
      setCertifiedBadge: jest.fn(),
      checkPremium: jest.fn(),
      setServerPremium: mockSetServerPremium,
    }),
  },
}));

const BULBS = 'dev.hyo.martie.10bulbs';
const originalOS = Platform.OS;
const setOS = (value: string) =>
  Object.defineProperty(Platform, 'OS', {value, configurable: true});
const launch = async () => {
  await renderHook(() => useStorePurchaseRecovery(true));
  await act(async () => {});
};
const paid = (fields: object) => ({
  id: 'tx-1',
  transactionId: 'tx-1',
  productId: BULBS,
  purchaseToken: 'receipt',
  purchaseState: 'purchased',
  ...fields,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 'user-a';
  mockProfile = {};
  delete mockStore.AmazonBuyers;
  mockFinish.mockResolvedValue(undefined);
});
afterEach(() => setOS(originalOS));

describe('useStorePurchaseRecovery', () => {
  it('grants an iOS bulb pack that was paid but never confirmed', async () => {
    setOS('ios');
    mockPendingIOS.mockResolvedValue([paid({store: 'apple'})]);
    mockVerify['apple:verifyApplePurchase'].mockResolvedValue({
      alreadyRecorded: false,
      bulbsGranted: 10,
    });
    await launch();
    expect(mockVerify['apple:verifyApplePurchase']).toHaveBeenCalledWith({
      productId: BULBS,
      signedTransaction: 'receipt',
    });
    expect(mockFinish).toHaveBeenCalledWith(
      expect.objectContaining({isConsumable: true}),
    );
  });

  it('verifies an unfulfilled Amazon receipt before fulfilling it', async () => {
    setOS('android');
    mockAvailable.mockResolvedValue([
      paid({store: 'amazon', userIdAmazon: 'amazon-user'}),
    ]);
    mockVerify['amazon:verifyAmazonPurchase'].mockResolvedValue({
      bulbsGranted: 10,
    });
    addAmazonBuyer(BULBS, 'user-a');
    await launch();
    expect(mockVerify['amazon:verifyAmazonPurchase']).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptId: 'receipt',
        amazonUserId: 'amazon-user',
      }),
    );
    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(getAmazonBuyers(BULBS)).toEqual([]);
  });

  it.each([['user-b'], [undefined]])(
    'never grants an Amazon receipt started by %s to this account',
    async (buyer) => {
      setOS('android');
      if (buyer) addAmazonBuyer(BULBS, buyer);
      mockAvailable.mockResolvedValue([
        paid({store: 'amazon', userIdAmazon: 'amazon-user'}),
      ]);
      await launch();
      expect(mockVerify['amazon:verifyAmazonPurchase']).not.toHaveBeenCalled();
      expect(mockFinish).not.toHaveBeenCalled();
    },
  );

  it('grants nobody a product two accounts have open', async () => {
    setOS('android');
    addAmazonBuyer(BULBS, 'user-a');
    addAmazonBuyer(BULBS, 'user-b');
    mockAvailable.mockResolvedValue([
      paid({store: 'amazon', userIdAmazon: 'amazon-user'}),
    ]);
    await launch();
    expect(mockVerify['amazon:verifyAmazonPurchase']).not.toHaveBeenCalled();
  });

  it('still recovers for the buyer after another account gave up', async () => {
    setOS('android');
    addAmazonBuyer(BULBS, 'user-a');
    expect(addAmazonBuyer(BULBS, 'user-b')).toBe(true);
    removeAmazonBuyer(BULBS, 'user-b');
    mockAvailable.mockResolvedValue([
      paid({store: 'amazon', userIdAmazon: 'amazon-user'}),
    ]);
    mockVerify['amazon:verifyAmazonPurchase'].mockResolvedValue({
      bulbsGranted: 10,
    });
    await launch();
    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  it('replaces older buyers once Amazon sells to a new one', () => {
    addAmazonBuyer(BULBS, 'user-a');
    confirmAmazonBuyer(BULBS, 'user-b');
    expect(getAmazonBuyers(BULBS)).toEqual(['user-b']);
  });

  it('checks an owned Amazon badge only while its purchase is open', async () => {
    setOS('android');
    const badge = 'dev.hyo.martie.certified';
    mockAvailable.mockResolvedValue([
      paid({store: 'amazon', productId: badge}),
    ]);
    expect(await listUnfinishedPurchases()).toEqual([]);
    addAmazonBuyer(badge, 'user-a');
    expect(await listUnfinishedPurchases()).toHaveLength(1);
  });

  it('recovers an Amazon plan its buyer never got', async () => {
    setOS('android');
    const plan = 'dev.hyo.martie.premium_year';
    mockAvailable.mockResolvedValue([paid({store: 'amazon', productId: plan})]);
    expect(await listUnfinishedPurchases()).toEqual([]);
    addAmazonBuyer(plan, 'user-a');
    expect(await listUnfinishedPurchases()).toHaveLength(1);
  });

  it('looks again when the app returns to the foreground', async () => {
    setOS('ios');
    const listen = jest.spyOn(AppState, 'addEventListener');
    mockPendingIOS.mockResolvedValue([]);
    await launch();
    mockPendingIOS.mockResolvedValue([paid({store: 'apple'})]);
    mockVerify['apple:verifyApplePurchase'].mockResolvedValue({
      bulbsGranted: 10,
    });
    const [, onChange] = listen.mock.calls.at(-1)!;
    await act(async () => onChange('active'));
    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  it('leaves a purchase unfinished when the server refuses it', async () => {
    setOS('ios');
    mockPendingIOS.mockResolvedValue([paid({store: 'apple'})]);
    mockVerify['apple:verifyApplePurchase'].mockRejectedValue(
      new Error('belongs to another account'),
    );
    await launch();
    expect(mockFinish).not.toHaveBeenCalled();
  });

  it('does not touch a Google payment that has not cleared', async () => {
    setOS('android');
    mockAvailable.mockResolvedValue([
      paid({store: 'google', purchaseState: 'pending'}),
    ]);
    await launch();
    expect(mockVerify['iap:verifyPurchase']).not.toHaveBeenCalled();
    expect(mockFinish).not.toHaveBeenCalled();
  });

  it('waits for a signed-in account', async () => {
    setOS('ios');
    mockUserId = undefined;
    await launch();
    expect(mockPendingIOS).not.toHaveBeenCalled();
  });

  it('lists only what still needs confirming', async () => {
    setOS('android');
    mockAvailable.mockResolvedValue([
      paid({id: 'bulbs', store: 'google', isAcknowledgedAndroid: true}),
      paid({
        id: 'done',
        store: 'google',
        productId: 'dev.hyo.martie.premium',
        isAcknowledgedAndroid: true,
      }),
      paid({
        id: 'unacknowledged',
        store: 'google',
        productId: 'dev.hyo.martie.premium',
        isAcknowledgedAndroid: false,
      }),
    ]);
    const listed = await listUnfinishedPurchases();
    expect(listed.map((purchase) => purchase.id)).toEqual([
      'bulbs',
      'unacknowledged',
    ]);
  });
});

describe('useServerPremium', () => {
  const PREMIUM = 'dev.hyo.martie.premium_year';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const open = async () => {
    await renderHook(() => useServerPremium(true));
    await act(async () => {});
  };

  it('applies the premium the server verified', async () => {
    mockProfile = {isPremium: true, premiumExpiration: Date.now() + 9 * DAY_MS};
    await open();
    expect(mockSetServerPremium).toHaveBeenLastCalledWith(true);
    expect(mockAvailable).not.toHaveBeenCalled();
    mockUserId = undefined;
    await open();
    expect(mockSetServerPremium).toHaveBeenLastCalledWith(false);
  });

  it.each([
    ['google', 'iap:verifyPurchase', {completePurchase: true}],
    ['amazon', 'amazon:verifyAmazonPurchase', {renewalOnly: true}],
  ])(
    'has the server look at a renewed %s plan',
    async (store, action, args) => {
      setOS('android');
      mockProfile = {isPremium: false, premiumExpiration: Date.now() - DAY_MS};
      mockAvailable.mockResolvedValue([
        paid({store, productId: PREMIUM, userIdAmazon: 'amazon-user'}),
        paid({store}),
      ]);
      await open();
      expect(mockVerify[action]).toHaveBeenCalledTimes(1);
      expect(mockVerify[action]).toHaveBeenCalledWith(
        expect.objectContaining({productId: PREMIUM, ...args}),
      );
    },
  );

  it('ends premium on its date while the app stays open', async () => {
    jest.useFakeTimers();
    try {
      const expiration = Date.now() + 60 * DAY_MS;
      mockProfile = {isPremium: true, premiumExpiration: expiration};
      const listen = jest.spyOn(AppState, 'addEventListener');
      await renderHook(() => useServerPremium(true));
      await act(async () => jest.advanceTimersByTime(40 * DAY_MS));
      expect(mockSetServerPremium).toHaveBeenLastCalledWith(true);

      jest.setSystemTime(expiration + 1);
      await act(async () =>
        listen.mock.calls.forEach(([, onChange]) => onChange('active')),
      );
      expect(mockSetServerPremium).toHaveBeenLastCalledWith(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('checks the next plan and the next return after a failed check', async () => {
    setOS('android');
    const listen = jest.spyOn(AppState, 'addEventListener');
    listen.mockClear();
    mockProfile = {isPremium: false, premiumExpiration: Date.now() - DAY_MS};
    mockAvailable.mockResolvedValue([
      paid({store: 'google', productId: PREMIUM}),
      paid({store: 'google', productId: PREMIUM}),
    ]);
    const verify = mockVerify['iap:verifyPurchase'];
    verify.mockRejectedValue(new Error('offline'));
    await open();
    expect(verify).toHaveBeenCalledTimes(2);
    await act(async () =>
      listen.mock.calls.forEach(([, onChange]) => onChange('active')),
    );
    expect(verify).toHaveBeenCalledTimes(4);
  });
});
