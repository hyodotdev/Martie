import {
  LevelPlay,
  LevelPlayInitRequest,
  LevelPlayPrivacySettings,
  LevelPlayRewardedAd,
} from 'unity-levelplay-mediation';

import {
  BATTLE_AD_PURPOSE,
  REWARD_PURPOSE_PARAM,
  REWARD_USER_PARAM,
} from '../../../convex/utils/levelPlay';
import {logError} from '../error';
import {levelPlayIds} from './adProvider';
import type {AdSdkModule} from './types';

const REWARDED_SERVER_PARAMS = 'LevelPlay_Rewarded_Server_Params';

async function initialize(): Promise<void> {
  // Preserve the existing child-directed treatment for users of unknown age.
  await LevelPlayPrivacySettings.setCOPPA(true);
  await LevelPlay.setMetaData('UnityAds_coppa', ['true']);
  await LevelPlay.setMetaData('is_deviceid_optout', ['true']);
  await LevelPlay.setMetaData('Google_Family_Self_Certified_SDKS', ['true']);
  if (__DEV__) {
    await LevelPlay.setAdaptersDebug(true);
    await LevelPlay.setMetaData('is_test_suite', ['enable']);
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('LevelPlay initialization timed out')),
      30000,
    );
    void LevelPlay.init(
      LevelPlayInitRequest.builder(levelPlayIds.appKey).build(),
      {
        onInitSuccess: () => {
          clearTimeout(timer);
          resolve();
        },
        onInitFailed: (error) => {
          clearTimeout(timer);
          reject(
            new Error(`LevelPlay ${error.errorCode}: ${error.errorMessage}`),
          );
        },
      },
    ).catch((error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

// Server-to-server rewards are keyed to the signed-in account: the user id
// travels as the `custom_userId` callback param. The SDK keeps the last dynamic
// user id, which the server reads when that param is missing, so guests name
// themselves: a previous account is never credited.
async function attachRequest({
  userId,
  purpose,
}: Parameters<AdSdkModule['createRewardedAd']>[0]): Promise<boolean> {
  if (purpose === 'battle') {
    await LevelPlay.setMetaData(REWARDED_SERVER_PARAMS, [
      `${REWARD_PURPOSE_PARAM}=${BATTLE_AD_PURPOSE}`,
    ]);
    return false;
  }
  try {
    await LevelPlay.setMetaData(REWARDED_SERVER_PARAMS, [
      `${REWARD_USER_PARAM}=${userId ?? 'guest'}`,
    ]);
    if (!userId) return false;
    await LevelPlay.setDynamicUserId(userId);
    return true;
  } catch (error) {
    logError(error, 'levelplay_user_id');
    return false;
  }
}

const levelPlayAds: AdSdkModule = {
  initialize,
  openTestTool: async () => {
    if (__DEV__) await LevelPlay.launchTestSuite();
  },
  createRewardedAd: async (request, listener) => {
    const creditsUser = await attachRequest(request);
    const ad = new LevelPlayRewardedAd(levelPlayIds.rewardedAdUnitId);
    ad.setListener({
      onAdLoaded: (info) => listener.onLoaded(info.adNetwork),
      onAdLoadFailed: listener.onLoadFailed,
      onAdDisplayed: (info) => listener.onDisplayed(info.adNetwork),
      onAdDisplayFailed: listener.onDisplayFailed,
      onAdRewarded: (_reward, info) => listener.onRewarded(info.adNetwork),
      onAdClosed: listener.onClosed,
    });
    return {
      creditsUser,
      load: () => ad.loadAd(),
      show: () => ad.showAd(),
      remove: () => ad.remove(),
    };
  },
};

export default levelPlayAds;
