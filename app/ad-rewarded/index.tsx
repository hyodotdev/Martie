/**
 * @name AdRewarded
 *
 * Rewarded ad entry point for every user.
 */
import {useEffect} from 'react';
import {Stack} from 'expo-router';
import {useQuery} from 'convex/react';
import {api} from '../../convex/_generated/api';
import CustomLoadingIndicator from '../../src/uis/CustomLoadingIndicator';
import {t} from '../../src/STRINGS';
import {logEvent} from '../../src/utils/analytics';
import AdReward from '../../src/features/adReward/AdReward';
import {adProvider} from '../../src/utils/ads/adProvider';

export default function AdRewarded(): JSX.Element {
  const currentUser = useQuery(api.user.queries.currentUser);

  useEffect(() => {
    if (currentUser !== undefined) {
      logEvent('ad_provider_selected', {adProvider});
    }
  }, [currentUser]);

  // Show loading while user data is being fetched
  if (currentUser === undefined) {
    return (
      <>
        <Stack.Screen options={{headerShown: false}} />
        <CustomLoadingIndicator text={t('common.loading')} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{headerShown: false}} />
      <AdReward />
    </>
  );
}
