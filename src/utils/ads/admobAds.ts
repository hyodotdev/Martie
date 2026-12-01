import mobileAds, {
  AdEventType,
  MaxAdContentRating,
  RewardedInterstitialAd,
  RewardedAdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

import {BATTLE_AD_PURPOSE} from '../../../convex/utils/levelPlay';
import {admobIds} from './adProvider';
import type {AdSdkModule} from './types';

// Debug builds always request Google's test ads.
export const admobBannerUnitId = __DEV__
  ? TestIds.ADAPTIVE_BANNER
  : admobIds.bannerAdUnitId;
// Martie's AdMob reward units are rewarded interstitials (ads.config.js).
const rewardedUnitId = __DEV__
  ? TestIds.REWARDED_INTERSTITIAL
  : admobIds.rewardedAdUnitId;

const admobAds: AdSdkModule = {
  initialize: async () => {
    // Preserve the existing child-directed treatment for users of unknown age.
    await mobileAds().setRequestConfiguration({
      tagForChildDirectedTreatment: true,
      tagForUnderAgeOfConsent: true,
      maxAdContentRating: MaxAdContentRating.G,
    });
    await mobileAds().initialize();
  },
  openTestTool: async () => {
    if (__DEV__) await mobileAds().openAdInspector();
  },
  createRewardedAd: async ({userId, purpose}, listener) => {
    if (!rewardedUnitId) throw new Error('No AdMob rewarded ad unit');
    // The server-side verification callback carries these to Convex.
    const ad = RewardedInterstitialAd.createForAdRequest(rewardedUnitId, {
      serverSideVerificationOptions:
        purpose === 'battle'
          ? {customData: BATTLE_AD_PURPOSE}
          : userId
            ? {userId}
            : undefined,
    });
    let opened = false;
    ad.addAdEventListener(RewardedAdEventType.LOADED, () =>
      listener.onLoaded(),
    );
    ad.addAdEventListener(AdEventType.ERROR, (error) =>
      opened ? listener.onDisplayFailed(error) : listener.onLoadFailed(error),
    );
    ad.addAdEventListener(AdEventType.OPENED, () => {
      opened = true;
      listener.onDisplayed();
    });
    ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () =>
      listener.onRewarded(),
    );
    ad.addAdEventListener(AdEventType.CLOSED, listener.onClosed);
    return {
      creditsUser: purpose !== 'battle' && Boolean(userId),
      load: async () => ad.load(),
      show: () => ad.show(),
      remove: async () => {
        ad.removeAllListeners();
        ad.destroy();
      },
    };
  },
};

export default admobAds;
