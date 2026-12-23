import {useEffect, useEffectEvent, useRef} from 'react';
import {toast} from '@backpackapp-io/react-native-toast';
import {useRouter} from 'expo-router';
import {useMMKVBoolean} from 'react-native-mmkv';
import {useAudioPlayer} from 'expo-audio';

import CustomLoadingIndicator from '../../uis/CustomLoadingIndicator';
import {t} from '../../STRINGS';
import {AUDIO_RECHARGE_BULB} from '../../sounds';
import {Storage} from '../../utils/storage';
import {logEvent} from '../../utils/analytics';
import {MAX_BULB_COUNT} from '../../utils/constants';
import {logError} from '../../utils/error';
import {
  safePlayAudioPlayer,
  safeSeekAudioPlayerToStart,
} from '../../utils/audioPlayer';
import {useBulbManager} from '../../hooks/useBulbManager';

export default function AdReward(): JSX.Element {
  const router = useRouter();
  const [, setIsRewarded] = useMMKVBoolean(Storage.IsRewarded);
  const audioRechargeBulbPlayer = useAudioPlayer(AUDIO_RECHARGE_BULB);
  const {bulbCount, claimRecharge} = useBulbManager();
  const rewardedRef = useRef(false);

  const reward = useEffectEvent(() => {
    const handleWebFallbackReward = async () => {
      try {
        // The server limits free web recharges per day.
        const {granted} = await claimRecharge('web');

        logEvent('handleBulbRecharge', {
          reward: 'bulb',
          count: granted,
          adProvider: 'web_fallback',
        });

        if (granted > 0) {
          setIsRewarded(true);
          safeSeekAudioPlayerToStart(audioRechargeBulbPlayer);
          safePlayAudioPlayer(audioRechargeBulbPlayer);
        } else {
          toast(
            bulbCount >= MAX_BULB_COUNT
              ? t('common.maxBulbReached')
              : t('common.rechargeLimit'),
          );
        }
      } catch (error) {
        logError(error, 'AdRewardWeb');
        toast.error(t('error.tryAgain'));
      }
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    };

    void handleWebFallbackReward();
  });

  useEffect(() => {
    if (rewardedRef.current) return;
    rewardedRef.current = true;
    reward();
  }, []);

  return <CustomLoadingIndicator text={t('common.loading')} />;
}
