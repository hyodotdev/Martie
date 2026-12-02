import {useEffect, useRef, useState} from 'react';
import {
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {styled} from 'kstyled';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  BannerAd as GoogleBannerAd,
  BannerAdSize,
} from 'react-native-google-mobile-ads';

import {admobBannerUnitId} from '../utils/ads/admobAds';
import {logError} from '../utils/error';
import {logEvent} from '../utils/analytics';

type Props = {style?: StyleProp<ViewStyle>};

export default function AdMobBannerAd({style}: Props): JSX.Element {
  const {width} = useWindowDimensions();
  const {bottom, left, right} = useSafeAreaInsets();
  const availableWidth = Math.floor(width - left - right);
  const [height, setHeight] = useState(0);
  // A failed banner never asks again on its own: remount it with backoff.
  const [attempt, setAttempt] = useState(0);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (retryRef.current) clearTimeout(retryRef.current);
    },
    [],
  );

  if (!admobBannerUnitId) {
    return <Container style={{height: bottom}} pointerEvents="none" />;
  }

  return (
    <Container
      testID="banner-container"
      pointerEvents={height ? 'auto' : 'none'}
      style={[
        {
          height: height + bottom,
          paddingBottom: bottom,
          opacity: height ? 1 : 0,
        },
        style,
      ]}
    >
      <GoogleBannerAd
        key={`${availableWidth}:${attempt}`}
        unitId={admobBannerUnitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        width={availableWidth}
        onAdLoaded={(size) => {
          setHeight(size.height);
          logEvent('ad_banner_loaded', {adProvider: 'admob'});
        }}
        onAdFailedToLoad={(error) => {
          setHeight(0);
          if (error.message.includes('no-fill')) {
            logEvent('ad_banner_no_fill', {adProvider: 'admob'});
          } else {
            logError(error, 'admob_banner_load_failed');
          }
          if (retryRef.current) return;
          retryRef.current = setTimeout(
            () => {
              retryRef.current = null;
              setAttempt((count) => count + 1);
            },
            Math.min(3000 * 2 ** attempt, 30000),
          );
        }}
      />
    </Container>
  );
}

const Container = styled.View`
  width: 100%;
  background-color: ${({theme}) => theme.bg.basic};
  overflow: hidden;
  justify-content: center;
  align-items: center;
`;
