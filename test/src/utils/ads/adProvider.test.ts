import {Platform} from 'react-native';

const adsConfig = jest.requireActual<typeof import('../../../../ads.config')>(
  '../../../../ads.config',
);

const providerWith = (
  extra: unknown,
  os: typeof Platform.OS,
  linksLevelPlay = true,
) => {
  let provider: string | undefined;
  jest.isolateModules(() => {
    jest.doMock('expo-constants', () => ({
      __esModule: true,
      default: {expoConfig: {extra}},
    }));
    jest.doMock('../../../../src/utils/ads/levelPlayModule', () => ({
      hasLevelPlayModule: () => linksLevelPlay,
    }));
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', {value: os, configurable: true});
    try {
      provider = jest.requireActual<
        typeof import('../../../../src/utils/ads/adProvider')
      >('../../../../src/utils/ads/adProvider').adProvider;
    } finally {
      Object.defineProperty(Platform, 'OS', {
        value: original,
        configurable: true,
      });
    }
  });
  return provider;
};

describe('adProvider', () => {
  it('uses the provider the binary was built with', () => {
    const extra = {adProviders: {android: 'admob', ios: 'levelplay'}};
    expect(providerWith(extra, 'android')).toBe('admob');
    expect(providerWith(extra, 'ios')).toBe('levelplay');
  });

  it('falls back to LevelPlay for binaries built before the setting', () => {
    expect(providerWith({}, 'android')).toBe('levelplay');
    expect(providerWith(undefined, 'ios')).toBe('levelplay');
  });

  it('never picks LevelPlay in a binary that lacks it', () => {
    const extra = {adProviders: {android: 'levelplay'}};
    expect(providerWith(extra, 'android', false)).toBe('admob');
    expect(providerWith({}, 'android', false)).toBe('admob');
  });

  it('shows no ads on the web', () => {
    expect(providerWith({adProviders: {android: 'admob'}}, 'web')).toBe('none');
  });
});

describe('ads.config', () => {
  it('maps each build to its store', () => {
    expect(adsConfig.storeFor('ios', {})).toBe('appStore');
    expect(adsConfig.storeFor('android', {})).toBe('googlePlay');
    expect(adsConfig.storeFor('android', {AMAZON_APPSTORE: '1'})).toBe(
      'amazon',
    );
    expect(adsConfig.storeFor('android', {HORIZON_OS: '1'})).toBe('horizon');
  });

  it('ships AdMob on Amazon, whose review rejects LevelPlay', () => {
    expect(adsConfig.providerFor('android', {AMAZON_APPSTORE: '1'})).toBe(
      'admob',
    );
  });
});
