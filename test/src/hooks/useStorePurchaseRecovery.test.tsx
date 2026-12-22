import {act, renderHook} from '@testing-library/react-native';
import {AppState, Platform} from 'react-native';
import {
  forgetAmazonBuyer,
  getAmazonBuyer,
  rememberAmazonBuyer,
} from '../../../src/utils/amazonBuyer';
import type {FunctionReference} from 'convex/server';
import {
  listUnfinishedPurchases,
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
  useQuery: () => (mockUserId ? {_id: mockUserId} : undefined),
  useConvexAuth: () => ({isAuthenticated: !!mockUserId}),
}));
jest.mock('@backpackapp-io/react-native-toast', () => ({
  toast: {success: jest.fn()},
}));
jest.mock('../../../src/utils/analytics', () => ({logEvent: jest.fn()}));
jest.mock('../../../src/stores/userStore', () => ({
  useUserStore: {
    getState: () => ({setCertifiedBadge: jest.fn(), checkPremium: jest.fn()}),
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
    rememberAmazonBuyer(BULBS, 'user-a');
    await launch();
    expect(mockVerify['amazon:verifyAmazonPurchase']).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptId: 'receipt',
        amazonUserId: 'amazon-user',
      }),
    );
    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(getAmazonBuyer(BULBS)).toBeUndefined();
  });

  it.each([['user-b'], [undefined]])(
    'never grants an Amazon receipt started by %s to this account',
    async (buyer) => {
      setOS('android');
      if (buyer) rememberAmazonBuyer(BULBS, buyer);
      mockAvailable.mockResolvedValue([
        paid({store: 'amazon', userIdAmazon: 'amazon-user'}),
      ]);
      await launch();
      expect(mockVerify['amazon:verifyAmazonPurchase']).not.toHaveBeenCalled();
      expect(mockFinish).not.toHaveBeenCalled();
    },
  );

  it('trusts neither account when two started the same product', () => {
    rememberAmazonBuyer(BULBS, 'user-a');
    rememberAmazonBuyer(BULBS, 'user-b');
    expect(getAmazonBuyer(BULBS)).toBe('');
    forgetAmazonBuyer(BULBS, 'user-b');
    expect(getAmazonBuyer(BULBS)).toBe('');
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
