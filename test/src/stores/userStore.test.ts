import {useUserStore} from '../../../src/stores/userStore';

const mockSubscriptions = jest.fn();
const mockPurchases = jest.fn();
jest.mock('../../../src/utils/iap', () => ({
  getActiveSubscriptions: () => mockSubscriptions(),
  getAvailablePurchases: () => mockPurchases(),
}));
jest.mock('../../../src/utils/analytics', () => ({logEvent: jest.fn()}));
jest.mock('../../../src/utils/error', () => ({logError: jest.fn()}));

const premium = {productId: 'dev.hyo.martie.premium'};
const {checkPremium, setServerPremium} = useUserStore.getState();

beforeEach(() => {
  mockSubscriptions.mockResolvedValue([]);
  mockPurchases.mockResolvedValue([]);
  useUserStore.setState({
    isPremium: false,
    premiumPlan: null,
    hasServerPremium: false,
  });
});

it('keeps premium bought in another store when this store has none', async () => {
  setServerPremium(true);
  await checkPremium();
  expect(useUserStore.getState()).toMatchObject({
    isPremium: true,
    premiumPlan: null,
  });
  setServerPremium(false);
  expect(useUserStore.getState().isPremium).toBe(false);
});

it('keeps premium owned in this store whatever the server says', async () => {
  mockPurchases.mockResolvedValue([premium]);
  await checkPremium();
  setServerPremium(false);
  expect(useUserStore.getState()).toMatchObject({
    isPremium: true,
    premiumPlan: 'monthly',
  });
});

it('waits for a payment that is still pending', async () => {
  mockPurchases.mockResolvedValue([{...premium, purchaseState: 'pending'}]);
  await checkPremium();
  expect(useUserStore.getState().isPremium).toBe(false);
});

it('shows no badge while its payment is pending', async () => {
  const badge = {productId: 'dev.hyo.martie.certified'};
  mockPurchases.mockResolvedValue([{...badge, purchaseState: 'pending'}]);
  await checkPremium();
  expect(useUserStore.getState().hasCertifiedBadge).toBe(false);
  mockPurchases.mockResolvedValue([badge]);
  await checkPremium();
  expect(useUserStore.getState().hasCertifiedBadge).toBe(true);
});
