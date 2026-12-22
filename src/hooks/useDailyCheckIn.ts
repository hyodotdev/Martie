import {useEffect, useRef} from 'react';
import {useMMKVString} from 'react-native-mmkv';
import {toast} from '@backpackapp-io/react-native-toast';
import {t} from '../STRINGS';
import {logError} from '../utils/error';
import {Storage} from '../utils/storage';
import {streakToday} from '../utils/streakDate';

type Props = {
  claimDailyCheckIn: () => Promise<{granted: number}>;
  isBulbLoading: boolean;
  isPremium: boolean;
  userId?: string;
};

/**
 * Claims the daily check-in bulbs once a day. The server counts UTC days per
 * account, so a signed-in claim is remembered the same way; guests use the
 * phone's own day.
 */
export function useDailyCheckIn({
  claimDailyCheckIn,
  isBulbLoading,
  isPremium,
  userId,
}: Props): void {
  const [lastGuestDay, setLastGuestDay] = useMMKVString(
    Storage.LastCheckInDate,
  );
  const [lastAccountDay, setLastAccountDay] = useMMKVString(
    Storage.LastAccountCheckIn,
  );
  const attemptedRef = useRef<string | null>(null);

  useEffect(() => {
    if (isBulbLoading || isPremium) return;
    const day = userId
      ? `${streakToday()}:${userId}`
      : new Date().toDateString();
    if (day === (userId ? lastAccountDay : lastGuestDay)) return;
    // A failed claim is tried again on the next visit, not in a loop.
    if (attemptedRef.current === day) return;
    attemptedRef.current = day;

    claimDailyCheckIn()
      .then(({granted}) => {
        if (userId) setLastAccountDay(day);
        else setLastGuestDay(day);
        if (granted > 0) {
          toast.success(t('common.dailyCheckInReward', {count: granted}));
        }
      })
      .catch((error: unknown) => logError(error, 'daily_check_in'));
  }, [
    claimDailyCheckIn,
    isBulbLoading,
    isPremium,
    lastAccountDay,
    lastGuestDay,
    setLastAccountDay,
    setLastGuestDay,
    userId,
  ]);
}
