import {act, renderHook} from '@testing-library/react-native';
import {useDailyCheckIn} from '../../../src/hooks/useDailyCheckIn';

const mockStore: Record<string, string | undefined> = {};
jest.mock('react-native-mmkv', () => ({
  useMMKVString: (key: string) => [
    mockStore[key],
    (value: string) => {
      mockStore[key] = value;
    },
  ],
}));
jest.mock('@backpackapp-io/react-native-toast', () => ({
  toast: {success: jest.fn()},
}));
jest.mock('../../../src/STRINGS', () => ({t: (key: string) => key}));
jest.mock('../../../src/utils/error', () => ({logError: jest.fn()}));
jest.mock('../../../src/utils/storage', () => ({
  Storage: {
    LastCheckInDate: 'LastCheckInDate',
    LastAccountCheckIn: 'LastAccountCheckIn',
  },
}));

const claim = jest.fn();
const visitHome = async (at: string, userId?: string) => {
  jest.setSystemTime(new Date(at));
  const {unmount} = await renderHook(() =>
    useDailyCheckIn({
      claimDailyCheckIn: claim,
      isBulbLoading: false,
      isPremium: false,
      userId,
    }),
  );
  await act(async () => {});
  await unmount();
};

beforeEach(() => {
  jest.useFakeTimers();
  claim.mockReset().mockResolvedValue({granted: 3});
  for (const key of Object.keys(mockStore)) delete mockStore[key];
});
afterEach(() => {
  jest.useRealTimers();
});

describe('useDailyCheckIn', () => {
  it('claims again once the server day changes at 09:00 in Korea', async () => {
    await visitHome('2026-12-21T10:00:00+09:00', 'user-a');
    await visitHome('2026-12-22T08:00:00+09:00', 'user-a');
    expect(claim).toHaveBeenCalledTimes(1);
    await visitHome('2026-12-22T09:30:00+09:00', 'user-a');
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it('tries a failed claim again on the next visit', async () => {
    claim.mockRejectedValueOnce(new Error('offline'));
    await visitHome('2026-12-22T10:00:00+09:00', 'user-a');
    await visitHome('2026-12-22T10:05:00+09:00', 'user-a');
    await visitHome('2026-12-22T10:10:00+09:00', 'user-a');
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it('gives each account its own check-in', async () => {
    await visitHome('2026-12-22T10:00:00+09:00', 'user-a');
    await visitHome('2026-12-22T10:05:00+09:00', 'user-b');
    expect(claim).toHaveBeenCalledTimes(2);
  });
});
