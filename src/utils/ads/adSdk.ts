import {adProvider} from './adProvider';
import type {AdSdkModule} from './types';

// Requires only the SDK this binary ships: LevelPlay's JS throws on import
// when its native module was left out of the build.
function loadAdSdk(): AdSdkModule | null {
  if (adProvider === 'admob') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./admobAds') as typeof import('./admobAds')).default;
  }
  if (adProvider === 'levelplay') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./levelPlayAds') as typeof import('./levelPlayAds'))
      .default;
  }
  return null;
}

let adSdk: AdSdkModule | null | undefined;

/** The ad SDK module this build uses, or null when it ships none. */
export function getAdSdk(): AdSdkModule | null {
  if (adSdk === undefined) adSdk = loadAdSdk();
  return adSdk;
}
