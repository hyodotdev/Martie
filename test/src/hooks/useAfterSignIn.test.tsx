import {act, renderHook} from '@testing-library/react-native';
import {ConvexError} from 'convex/values';
import type {FunctionReference} from 'convex/server';
import {useAfterSignIn} from '../../../src/hooks/useAfterSignIn';

const mockStore: Record<string, string | undefined> = {};
const mockComplete = jest.fn();
const mockCreateProfile = jest.fn().mockResolvedValue({isNew: false});
const mockLogError = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({replace: jest.fn(), dismissAll: jest.fn()}),
}));
jest.mock('convex/react', () => ({
  useConvexAuth: () => ({isAuthenticated: true}),
  useMutation: (reference: FunctionReference<'mutation'>) =>
    jest
      .requireActual<typeof import('convex/server')>('convex/server')
      .getFunctionName(reference)
      .endsWith('completeDailyChallenge')
      ? mockComplete
      : mockCreateProfile,
}));
jest.mock('@backpackapp-io/react-native-toast', () => ({
  toast: {success: jest.fn()},
}));
jest.mock('../../../src/STRINGS', () => ({t: (key: string) => key}));
jest.mock('../../../src/utils/analytics', () => ({
  LOG_EVENTS: {},
  logEvent: jest.fn(),
  registerAnalyticsSuperProperties: jest.fn(),
}));
jest.mock('../../../src/utils/error', () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));
jest.mock('../../../src/utils/acquisition', () => ({
  getAcquisitionSource: () => undefined,
}));
jest.mock('../../../src/utils/storage', () => ({
  Storage: {GuestDailyResult: 'GuestDailyResult'},
  storage: {
    delete: (key: string) => {
      delete mockStore[key];
    },
    getBoolean: () => true,
    getString: (key: string) => mockStore[key],
    set: jest.fn(),
  },
}));

const results = [{quizId: 'quiz-1', isCorrect: true}];
const signIn = async (date: string) => {
  mockStore.GuestDailyResult = JSON.stringify({date, results});
  await renderHook(() =>
    useAfterSignIn({method: 'email_otp', enabled: true, onFailed: jest.fn()}),
  );
  await act(async () => {});
};

beforeEach(() => {
  jest.useFakeTimers({now: new Date('2026-12-22T00:01:00Z')});
  mockComplete.mockReset().mockResolvedValue(undefined);
  mockLogError.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('guest daily result at sign-in', () => {
  it.each(['2026-12-22', '2026-12-21'])(
    'hands in the quiz of %s just after the day changed',
    async (date) => {
      await signIn(date);
      expect(mockComplete).toHaveBeenCalledWith({results});
      expect(mockStore.GuestDailyResult).toBeUndefined();
    },
  );

  it('drops an older quiz', async () => {
    await signIn('2026-12-20');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockStore.GuestDailyResult).toBeUndefined();
  });

  it('drops a quiz the server refuses but keeps one that failed to send', async () => {
    mockComplete.mockRejectedValueOnce(new ConvexError('too late'));
    await signIn('2026-12-21');
    expect(mockStore.GuestDailyResult).toBeUndefined();
    expect(mockLogError).not.toHaveBeenCalled();

    mockComplete.mockRejectedValueOnce(new Error('offline'));
    await signIn('2026-12-22');
    expect(mockStore.GuestDailyResult).toBeDefined();
  });
});
