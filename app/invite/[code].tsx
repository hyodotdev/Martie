import {useEffect, useRef} from 'react';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useConvexAuth, useMutation} from 'convex/react';
import {api} from '../../convex/_generated/api';
import {storage, Storage} from '../../src/utils/storage';
import {toast} from '@backpackapp-io/react-native-toast';
import {t} from '../../src/STRINGS';
import CustomLoadingIndicator from '../../src/uis/CustomLoadingIndicator';
import {logEvent} from '../../src/utils/analytics';
import {logError} from '../../src/utils/error';
import {setAcquisitionSourceOnce} from '../../src/utils/acquisition';

const HOME_ROUTE = '/(tabs)' as const;

export default function InviteCode(): JSX.Element {
  const {code} = useLocalSearchParams<{code: string}>();
  const {isAuthenticated, isLoading: isAuthLoading} = useConvexAuth();
  const {dismissTo, replace} = useRouter();
  const applyReferral = useMutation(api.referral.mutations.applyReferral);
  const handledInviteKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!code) {
      dismissTo(HOME_ROUTE);
      return;
    }

    const normalizedCode = code.trim().toLowerCase();
    if (!normalizedCode) {
      dismissTo(HOME_ROUTE);
      return;
    }

    // Treat any invite-link install as the "referral" channel for the
    // signup_completed cohort split. First-touch wins so this no-ops on
    // returning users.
    setAcquisitionSourceOnce('referral');

    if (isAuthLoading) return;

    const inviteKey = `${
      isAuthenticated ? 'authenticated' : 'guest'
    }:${normalizedCode}`;
    if (handledInviteKeyRef.current === inviteKey) return;
    handledInviteKeyRef.current = inviteKey;

    if (isAuthenticated) {
      // Already logged in — apply referral immediately
      applyReferral({referralCode: normalizedCode})
        .then((result) => {
          if (result.success) {
            toast.success(t('referral.reward', {count: 5}));
            logEvent('referral_applied');
          } else if (result.error === 'already_referred') {
            toast(t('referral.alreadyReferred'));
          } else if (result.error === 'self_referral') {
            toast(t('referral.selfReferral'));
          } else {
            toast.error(t('referral.invalidCode'));
          }
        })
        .catch((error) => {
          // A bad code comes back as a result; a throw says nothing about it.
          logError(error, 'invite-apply-referral');
          toast.error(t('error.message'));
        })
        .finally(() => {
          dismissTo(HOME_ROUTE);
        });
    } else {
      // Not logged in — store code and redirect to sign-in
      storage.set(Storage.PendingReferralCode, normalizedCode);
      replace('/sign-in');
    }
  }, [code, isAuthenticated, isAuthLoading, applyReferral, dismissTo, replace]);

  return <CustomLoadingIndicator />;
}
