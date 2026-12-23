import {useEffect, useEffectEvent} from 'react';
import {useAudioPlayer} from 'expo-audio';
import {useRouter} from 'expo-router';
import {useMMKVBoolean} from 'react-native-mmkv';
import {useQuery} from 'convex/react';
import {toast} from '@backpackapp-io/react-native-toast';
import {api} from '../../../convex/_generated/api';

import {AUDIO_RECHARGE_BULB} from '../../sounds';
import {logEvent} from '../../utils/analytics';
import {Storage} from '../../utils/storage';
import {t} from '../../STRINGS';
import {logError} from '../../utils/error';
import CustomLoadingIndicator from '../../uis/CustomLoadingIndicator';
import {useBulbManager, type RechargeReason} from '../../hooks/useBulbManager';
import {initializeMobileAds} from '../../utils/mobileAdsConfig';
import {MAX_BULB_COUNT} from '../../utils/constants';
import {adProvider} from '../../utils/ads/adProvider';
import {getAdSdk} from '../../utils/ads/adSdk';
import type {RewardedAd} from '../../utils/ads/types';
import {useAdConsentStore} from '../../stores/adConsentStore';
import {
  safePlayAudioPlayer,
  safeSeekAudioPlayerToStart,
} from '../../utils/audioPlayer';

export default function AdReward(): JSX.Element {
  const router = useRouter();
  const [, setIsRewarded] = useMMKVBoolean(Storage.IsRewarded);
  const player = useAudioPlayer(AUDIO_RECHARGE_BULB);
  const {bulbCount, claimRecharge} = useBulbManager();
  const currentUser = useQuery(api.user.queries.currentUser);
  const canRequestAds = useAdConsentStore((state) => state.canRequestAds);

  const leave = useEffectEvent(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  });
  const recharge = useEffectEvent(async (reason: RechargeReason) => {
    // The server decides the grant. With ad callbacks in grant mode, a
    // completed ad is credited by the callback and arrives as `pending`.
    const {granted: amount, pending} = await claimRecharge(reason);
    if (amount <= 0 && !pending) {
      toast(
        bulbCount >= MAX_BULB_COUNT
          ? t('common.maxBulbReached')
          : t('common.rechargeLimit'),
      );
      return;
    }
    setIsRewarded(true);
    safeSeekAudioPlayerToStart(player);
    safePlayAudioPlayer(player);
    logEvent('handleBulbRecharge', {
      reward: 'bulb',
      count: amount,
      adProvider,
      reason,
    });
  });
  const rewardUserId = useEffectEvent(() => currentUser?._id);

  useEffect(() => {
    if (canRequestAds === null) return;
    let cancelled = false;
    let finished = false;
    let closed = false;
    let showRequested = false;
    let rewardPromise: Promise<void> | null = null;
    let ad: RewardedAd | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      if (cancelled || finished) return;
      finished = true;
      clearTimeout(loadTimer);
      clearTimeout(closeTimer);
      leave();
    };
    const grant = (reason: RechargeReason) => {
      if (cancelled || finished) return Promise.resolve();
      rewardPromise ??= recharge(reason).catch((error: unknown) => {
        logError(error, 'ad_reward_error');
      });
      return rewardPromise;
    };
    const fallback = (error: unknown) => {
      if (cancelled || finished) return;
      clearTimeout(loadTimer);
      logError(error, 'ad_reward_unavailable');
      logEvent('ad_load_failed', {adProvider, error: String(error)});
      // Preserve free recharges when an ad cannot be served.
      void grant('unavailable').then(finish);
    };
    const sdk = getAdSdk();

    if (!canRequestAds) {
      void grant('consent_unavailable').then(finish);
    } else if (!sdk) {
      void grant('unavailable').then(finish);
    } else {
      loadTimer = setTimeout(
        () => fallback(new Error('Ad load timed out')),
        20000,
      );
      void initializeMobileAds()
        .then(async () => {
          if (cancelled || finished || rewardPromise) return;
          const created = await sdk.createRewardedAd(
            {userId: rewardUserId()},
            {
              onLoaded: (network) => {
                if (cancelled || finished || rewardPromise || showRequested)
                  return;
                showRequested = true;
                logEvent('ad_loaded', {adProvider, network});
                void created.show().catch(fallback);
              },
              onLoadFailed: fallback,
              onDisplayed: (network) => {
                clearTimeout(loadTimer);
                logEvent('ad_displayed', {adProvider, network});
              },
              onDisplayFailed: fallback,
              onRewarded: (network) => {
                if (cancelled || finished) return;
                logEvent('ad_rewarded', {adProvider, network});
                // Without the account on the ad, the server callback cannot
                // credit it, so claim it like an ad that could not be shown.
                void grant(
                  created.creditsUser ? 'completed' : 'unavailable',
                ).then(() => {
                  if (closed) finish();
                });
              },
              onClosed: () => {
                if (cancelled || finished) return;
                closed = true;
                clearTimeout(loadTimer);
                if (rewardPromise) void rewardPromise.then(finish);
                else closeTimer = setTimeout(finish, 1000);
              },
            },
          );
          if (cancelled) {
            void created
              .remove()
              .catch((error: unknown) => logError(error, 'ad_reward_cleanup'));
            return;
          }
          ad = created;
          if (finished || rewardPromise) return;
          return created.load();
        })
        .catch(fallback);
    }

    return () => {
      cancelled = true;
      clearTimeout(loadTimer);
      clearTimeout(closeTimer);
      void ad
        ?.remove()
        .catch((error: unknown) => logError(error, 'ad_reward_cleanup'));
    };
  }, [canRequestAds]);

  return <CustomLoadingIndicator text={t('common.adInstruction')} />;
}
