import Constants from 'expo-constants';
import {Linking, Platform} from 'react-native';

import {
  AMAZON_APPSTORE_URL,
  ANDROID_PACKAGE_NAME,
  APP_STORE_URLS,
  HORIZON_STORE_URL_BASE,
  MARTIE_SHARE_URL,
} from './constants';

export type StorePlatform = typeof Platform.OS;

export function getMartieStoreUrls(platform: StorePlatform): string[] {
  if (platform === 'android') {
    // Fire OS and Horizon builds have no Play Store.
    const extra = Constants.expoConfig?.extra;
    const store: unknown = extra?.iapStore;

    if (store === 'amazon') {
      return [
        `amzn://apps/android?p=${ANDROID_PACKAGE_NAME}`,
        AMAZON_APPSTORE_URL,
      ];
    }

    if (store === 'horizon') {
      const horizonAppId: unknown = extra?.horizonAppId;
      return [
        typeof horizonAppId === 'string' && horizonAppId
          ? `${HORIZON_STORE_URL_BASE}/${horizonAppId}/`
          : MARTIE_SHARE_URL,
      ];
    }

    return [
      `market://details?id=${ANDROID_PACKAGE_NAME}`,
      APP_STORE_URLS.android,
    ];
  }

  if (platform === 'ios') {
    return [APP_STORE_URLS.ios];
  }

  return [MARTIE_SHARE_URL];
}

export async function openFirstAvailableUrl(urls: string[]): Promise<boolean> {
  let lastError: unknown;

  for (const [index, url] of urls.entries()) {
    const isFallbackUrl = index === urls.length - 1;
    const canOpenUrl = isFallbackUrl
      ? true
      : await Linking.canOpenURL(url).catch((error) => {
          lastError = error;
          return false;
        });

    if (!canOpenUrl) {
      continue;
    }

    try {
      await Linking.openURL(url);
      return true;
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    console.error('Failed to open Martie store URL:', lastError);
  }

  return false;
}

export function openMartieStore(
  platform: StorePlatform = Platform.OS,
): Promise<boolean> {
  return openFirstAvailableUrl(getMartieStoreUrls(platform));
}
