import type {StyleProp, ViewStyle} from 'react-native';

import {adProvider} from '../utils/ads/adProvider';

type Props = {style?: StyleProp<ViewStyle>};

// Requires only the banner of the SDK this build ships (ads.config.js).
function loadBanner(): ((props: Props) => JSX.Element) | null {
  if (adProvider === 'admob') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./AdMobBannerAd') as typeof import('./AdMobBannerAd'))
      .default;
  }
  if (adProvider === 'levelplay') {
    return (
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('./LevelPlayBannerAd') as typeof import('./LevelPlayBannerAd'))
        .default
    );
  }
  return null;
}

const Banner = loadBanner();

export default function BannerAd(props: Props): JSX.Element | null {
  return Banner ? <Banner {...props} /> : null;
}
