import Constants from 'expo-constants';
import {Platform} from 'react-native';

import {admob, levelPlay, type AdSdk} from '../../../ads.config';
import {hasLevelPlayModule} from './levelPlayModule';

export type AdProvider = AdSdk | 'none';

// The ad SDK this binary was built with (ads.config.js through app.config.ts),
// so an update never selects an SDK the binary lacks. Binaries built before
// the setting existed ship LevelPlay. Web and Vega have no ad SDK.
function resolveAdProvider(): AdProvider {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return 'none';
  const providers: unknown = Constants.expoConfig?.extra?.adProviders;
  const configured =
    providers && typeof providers === 'object'
      ? (providers as Record<string, unknown>)[Platform.OS]
      : undefined;
  if (configured === 'admob') return 'admob';
  // LevelPlay's JS throws on import without its native module, so a binary
  // that lacks it falls back to AdMob, which every build links.
  return hasLevelPlayModule() ? 'levelplay' : 'admob';
}

export const adProvider: AdProvider = resolveAdProvider();

const nativePlatform = Platform.OS === 'ios' ? 'ios' : 'android';
export const admobIds = admob[nativePlatform];
export const levelPlayIds = levelPlay[nativePlatform];
