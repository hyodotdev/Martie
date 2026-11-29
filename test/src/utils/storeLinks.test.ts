import {Linking} from 'react-native';

import {
  AMAZON_APPSTORE_URL,
  ANDROID_PACKAGE_NAME,
  APP_STORE_URLS,
  HORIZON_STORE_URL_BASE,
  MARTIE_SHARE_URL,
} from '../../../src/utils/constants';
import {getMartieStoreUrls, openMartieStore} from '../../../src/utils/storeLinks';

let mockExtra: Record<string, string> = {iapStore: 'google'};

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return {extra: mockExtra};
    },
  },
}));

describe('storeLinks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExtra = {iapStore: 'google'};
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uses the Martie Android package for native and web store URLs', () => {
    expect(getMartieStoreUrls('android')).toEqual([
      `market://details?id=${ANDROID_PACKAGE_NAME}`,
      APP_STORE_URLS.android,
    ]);
    expect(getMartieStoreUrls('android').join(' ')).not.toContain(
      'kr.co.captainparrot',
    );
  });

  it('falls back to Play Store when the Android market URL cannot open', async () => {
    await openMartieStore('android');

    expect(Linking.canOpenURL).toHaveBeenCalledWith(
      `market://details?id=${ANDROID_PACKAGE_NAME}`,
    );
    expect(Linking.openURL).toHaveBeenCalledWith(APP_STORE_URLS.android);
  });

  it('opens the Amazon Appstore on Fire OS builds', async () => {
    mockExtra = {iapStore: 'amazon'};

    await openMartieStore('android');

    expect(Linking.canOpenURL).toHaveBeenCalledWith(
      `amzn://apps/android?p=${ANDROID_PACKAGE_NAME}`,
    );
    expect(Linking.openURL).toHaveBeenCalledWith(AMAZON_APPSTORE_URL);
    expect(getMartieStoreUrls('android').join(' ')).not.toContain('google');
  });

  it('opens the Horizon Store page on Horizon builds', async () => {
    mockExtra = {iapStore: 'horizon', horizonAppId: '123'};

    await openMartieStore('android');

    expect(Linking.openURL).toHaveBeenCalledWith(
      `${HORIZON_STORE_URL_BASE}/123/`,
    );
  });

  it('opens the landing page on a Horizon build without an app id', () => {
    mockExtra = {iapStore: 'horizon'};

    expect(getMartieStoreUrls('android')).toEqual([MARTIE_SHARE_URL]);
  });

  it('opens the landing page on unsupported platforms', async () => {
    await openMartieStore('web');

    expect(Linking.canOpenURL).not.toHaveBeenCalled();
    expect(Linking.openURL).toHaveBeenCalledWith(MARTIE_SHARE_URL);
  });
});
