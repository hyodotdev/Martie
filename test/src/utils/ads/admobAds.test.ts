import admobAds from '../../../../src/utils/ads/admobAds';
import type {RewardedAdListener} from '../../../../src/utils/ads/types';

type Listener = (payload?: unknown) => void;

const mockAd = {
  listeners: new Map<string, Listener>(),
  addAdEventListener: jest.fn((type: string, listener: Listener) => {
    mockAd.listeners.set(type, listener);
    return () => undefined;
  }),
  load: jest.fn(),
  show: jest.fn().mockResolvedValue(undefined),
  removeAllListeners: jest.fn(),
  destroy: jest.fn(),
};
const mockMobileAds = {
  setRequestConfiguration: jest.fn().mockResolvedValue(undefined),
  initialize: jest.fn().mockResolvedValue([]),
  openAdInspector: jest.fn().mockResolvedValue(undefined),
};

jest.mock('react-native-google-mobile-ads', () => ({
  __esModule: true,
  default: () => mockMobileAds,
  AdEventType: {ERROR: 'error', OPENED: 'opened', CLOSED: 'closed'},
  RewardedAdEventType: {
    LOADED: 'rewarded_loaded',
    EARNED_REWARD: 'rewarded_earned_reward',
  },
  MaxAdContentRating: {G: 'G'},
  TestIds: {
    REWARDED_INTERSTITIAL: 'test-rewarded',
    ADAPTIVE_BANNER: 'test-banner',
  },
  RewardedInterstitialAd: {createForAdRequest: jest.fn(() => mockAd)},
}));

const {RewardedInterstitialAd: RewardedAd} = jest.requireMock<{
  RewardedInterstitialAd: {createForAdRequest: jest.Mock};
}>('react-native-google-mobile-ads');

const listener = (): jest.Mocked<RewardedAdListener> => ({
  onLoaded: jest.fn(),
  onLoadFailed: jest.fn(),
  onDisplayed: jest.fn(),
  onDisplayFailed: jest.fn(),
  onRewarded: jest.fn(),
  onClosed: jest.fn(),
});

describe('admobAds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAd.listeners.clear();
  });

  it('starts AdMob with child-directed treatment', async () => {
    await admobAds.initialize();
    expect(mockMobileAds.setRequestConfiguration).toHaveBeenCalledWith({
      tagForChildDirectedTreatment: true,
      tagForUnderAgeOfConsent: true,
      maxAdContentRating: 'G',
    });
    expect(mockMobileAds.initialize).toHaveBeenCalled();
  });

  it('sends the account for server-side verification', async () => {
    const ad = await admobAds.createRewardedAd({userId: 'user-a'}, listener());
    expect(RewardedAd.createForAdRequest).toHaveBeenCalledWith(
      'test-rewarded',
      {serverSideVerificationOptions: {userId: 'user-a'}},
    );
    expect(ad.creditsUser).toBe(true);
  });

  it('tags battle invite ads and credits nobody', async () => {
    const ad = await admobAds.createRewardedAd(
      {userId: 'user-a', purpose: 'battle'},
      listener(),
    );
    expect(RewardedAd.createForAdRequest).toHaveBeenCalledWith(
      'test-rewarded',
      {serverSideVerificationOptions: {customData: 'battle'}},
    );
    expect(ad.creditsUser).toBe(false);
  });

  it('maps AdMob events to the shared listener', async () => {
    const events = listener();
    const ad = await admobAds.createRewardedAd({}, events);
    await ad.load();
    expect(mockAd.load).toHaveBeenCalled();
    mockAd.listeners.get('rewarded_loaded')?.();
    mockAd.listeners.get('error')?.(new Error('no fill'));
    expect(events.onLoaded).toHaveBeenCalled();
    expect(events.onLoadFailed).toHaveBeenCalled();

    mockAd.listeners.get('opened')?.();
    mockAd.listeners.get('error')?.(new Error('display'));
    mockAd.listeners.get('rewarded_earned_reward')?.();
    mockAd.listeners.get('closed')?.();
    expect(events.onDisplayed).toHaveBeenCalled();
    expect(events.onDisplayFailed).toHaveBeenCalled();
    expect(events.onRewarded).toHaveBeenCalled();
    expect(events.onClosed).toHaveBeenCalled();

    await ad.remove();
    expect(mockAd.removeAllListeners).toHaveBeenCalled();
    expect(mockAd.destroy).toHaveBeenCalled();
  });
});
