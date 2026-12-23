import {Alert, Linking} from 'react-native';
import {storage, Storage} from '../../../src/utils/storage';
import {requestAppReviewIfEligible} from '../../../src/utils/appReview';
import {logEvent} from '../../../src/utils/analytics';

let mockPlatform = 'ios';

jest.mock('react-native', () => ({
  Alert: {
    alert: jest.fn(),
  },
  Linking: {
    canOpenURL: jest.fn(() => Promise.resolve(true)),
    openURL: jest.fn(() => Promise.resolve()),
  },
  Platform: {
    get OS() {
      return mockPlatform;
    },
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {expoConfig: {extra: {iapStore: 'amazon'}}},
}));

jest.mock('../../../src/STRINGS', () => ({
  t: jest.fn((key: string) => key),
}));

jest.mock('../../../src/utils/analytics', () => ({
  logEvent: jest.fn(),
}));

jest.mock('../../../src/utils/storage', () => ({
  storage: {
    getNumber: jest.fn(),
    set: jest.fn(),
  },
  Storage: {
    AppReviewAskCount: 'AppReviewAskCount',
    AppReviewLastAskedAt: 'AppReviewLastAskedAt',
  },
}));

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function setStorageRead(values: Record<string, unknown>) {
  (storage.getNumber as jest.Mock).mockImplementation((key: string) => {
    const value = values[key];
    return typeof value === 'number' ? value : undefined;
  });
}

describe('requestAppReviewIfEligible', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(1700000000000);
    setStorageRead({});
    mockPlatform = 'ios';
  });

  afterEach(() => {
    jest.spyOn(Date, 'now').mockRestore();
  });

  it('shows the prompt, records ask state, and opens the store on accept', () => {
    requestAppReviewIfEligible('perfect_daily');

    expect(Alert.alert).toHaveBeenCalledWith(
      'reviewPrompt.title',
      'reviewPrompt.body',
      expect.any(Array),
    );
    expect(storage.set).toHaveBeenCalledWith(
      Storage.AppReviewLastAskedAt,
      1700000000000,
    );
    expect(storage.set).toHaveBeenCalledWith(Storage.AppReviewAskCount, 1);
    expect(logEvent).toHaveBeenCalledWith('app_review_prompt_shown', {
      reason: 'perfect_daily',
    });

    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
    buttons[1].onPress();

    expect(logEvent).toHaveBeenCalledWith('app_review_prompt_accepted', {
      reason: 'perfect_daily',
    });
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://apps.apple.com/app/id6740057833',
    );
  });

  it('does not show again during the cooldown window', () => {
    setStorageRead({
      [Storage.AppReviewAskCount]: 1,
      [Storage.AppReviewLastAskedAt]: 1700000000000 - THIRTY_DAYS_MS + 1000,
    });

    requestAppReviewIfEligible('streak_milestone');

    expect(Alert.alert).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('does not show after the maximum ask count', () => {
    setStorageRead({
      [Storage.AppReviewAskCount]: 3,
    });

    requestAppReviewIfEligible('perfect_daily');

    expect(Alert.alert).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('sends a Fire OS build to the Amazon Appstore', async () => {
    mockPlatform = 'android';

    requestAppReviewIfEligible('streak_milestone');
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
    await buttons[1].onPress();
    await new Promise((resolve) => setImmediate(resolve));

    expect((Linking.openURL as jest.Mock).mock.calls).toEqual([
      ['amzn://apps/android?p=dev.hyo.martie'],
    ]);
  });
});
