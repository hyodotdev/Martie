import {
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
  type AdsConsentInfo,
} from 'react-native-google-mobile-ads';

import {logError} from './error';
import {getAdSdk} from './ads/adSdk';

let initializationPromise: Promise<void> | null = null;

// Starts the ad SDK this build ships (ads.config.js). A build without one
// resolves at once and shows no ads.
export function initializeMobileAds(): Promise<void> {
  if (initializationPromise) return initializationPromise;

  initializationPromise = Promise.resolve()
    .then(() => getAdSdk()?.initialize())
    .catch((error: unknown) => {
      initializationPromise = null;
      throw error;
    });

  return initializationPromise;
}

export async function launchAdTestSuite(): Promise<void> {
  if (__DEV__) {
    await initializeMobileAds();
    await getAdSdk()?.openTestTool();
  }
}

export type AdConsent = {
  canRequestAds: boolean;
  privacyOptionsRequired: boolean;
};

function toAdConsent(info: AdsConsentInfo): AdConsent {
  return {
    canRequestAds: info.canRequestAds,
    privacyOptionsRequired:
      info.privacyOptionsRequirementStatus ===
      AdsConsentPrivacyOptionsRequirementStatus.REQUIRED,
  };
}

export async function gatherAdConsent(): Promise<AdConsent> {
  try {
    return toAdConsent(await AdsConsent.gatherConsent());
  } catch (error) {
    logError(error, 'ad_consent_gather_error');
    // Offline or a form failure: consent stored by an earlier launch still counts.
    return toAdConsent(await AdsConsent.getConsentInfo());
  }
}

export async function showAdPrivacyOptions(): Promise<AdConsent> {
  return toAdConsent(await AdsConsent.showPrivacyOptionsForm());
}
