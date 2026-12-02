import {useEffect, useEffectEvent} from 'react';

import {logEvent} from '../../utils/analytics';
import {t} from '../../STRINGS';
import {logError} from '../../utils/error';
import CustomLoadingIndicator from '../../uis/CustomLoadingIndicator';
import {initializeMobileAds} from '../../utils/mobileAdsConfig';
import {adProvider} from '../../utils/ads/adProvider';
import {getAdSdk} from '../../utils/ads/adSdk';
import type {RewardedAd} from '../../utils/ads/types';
import {useAdConsentStore} from '../../stores/adConsentStore';

const LOAD_TIMEOUT_MS = 20000;

type Props = {
  /** Called once the ad closed, or right away when no ad can be shown. */
  onDone: () => void;
};

/**
 * The ad a free member watches before opening a battle invite. It grants
 * no bulbs: the server ignores callbacks tagged with the battle purpose.
 */
export default function BattleInviteAd({onDone}: Props): JSX.Element {
  const canRequestAds = useAdConsentStore((state) => state.canRequestAds);
  const done = useEffectEvent(onDone);

  useEffect(() => {
    if (canRequestAds === null) return;
    let finished = false;
    let ad: RewardedAd | null = null;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(loadTimer);
      done();
    };
    // An ad that cannot be served never blocks the invite. No fill is
    // routine, so it is counted as an event rather than reported as a bug.
    const fallback = (error: unknown) => {
      if (finished) return;
      logEvent('ad_load_failed', {
        adProvider,
        surface: 'battle_invite',
        error: String(error),
      });
      finish();
    };
    const sdk = getAdSdk();
    if (!canRequestAds || !sdk) {
      finish();
      return;
    }
    loadTimer = setTimeout(
      () => fallback(new Error('Ad load timed out')),
      LOAD_TIMEOUT_MS,
    );

    void initializeMobileAds()
      .then(async () => {
        if (finished) return;
        const created = await sdk.createRewardedAd(
          {purpose: 'battle'},
          {
            onLoaded: () => {
              if (finished) return;
              void created.show().catch(fallback);
            },
            onLoadFailed: fallback,
            onDisplayed: (network) => {
              clearTimeout(loadTimer);
              logEvent('ad_displayed', {
                adProvider,
                network,
                surface: 'battle_invite',
              });
            },
            onDisplayFailed: fallback,
            onRewarded: () => {},
            onClosed: finish,
          },
        );
        if (finished) {
          void created
            .remove()
            .catch((error: unknown) =>
              logError(error, 'battle_invite_ad_cleanup'),
            );
          return;
        }
        ad = created;
        return created.load();
      })
      .catch(fallback);

    return () => {
      finished = true;
      clearTimeout(loadTimer);
      void ad
        ?.remove()
        .catch((error: unknown) => logError(error, 'battle_invite_ad_cleanup'));
    };
  }, [canRequestAds]);

  return <CustomLoadingIndicator text={t('battle.adLoading')} />;
}
