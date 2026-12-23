import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AppState, Platform} from 'react-native';
import {toast} from '@backpackapp-io/react-native-toast';
import {useAction, useConvexAuth, useQuery} from 'convex/react';
import {api} from '../../convex/_generated/api';
import {t} from '../STRINGS';
import {useUserStore} from '../stores/userStore';
import {
  finishTransaction,
  getAvailablePurchases,
  getPendingTransactionsIOS,
} from '../utils/iap';
import type {Purchase} from '../utils/iap';
import {
  BULB_PACK_SKUS,
  CERTIFIED_BADGE_SKU,
  PREMIUM_SUBSCRIPTION_IDS,
  getAmazonReceipt,
  getPurchaseRecordTransactionId,
  getSubscriptionPlanProductId,
  isAmazonPurchase,
  isGooglePurchase,
  type PurchaseLike,
} from '../utils/iapEntitlements';
import {logEvent} from '../utils/analytics';
import {clearAmazonBuyers, getAmazonBuyers} from '../utils/amazonBuyer';

/**
 * Transactions being confirmed right now, shared by the launch recovery and
 * the purchase screen so both never finish the same one.
 */
export const processingPurchases = new Set<string>();

/** Paid purchases the store still holds because no grant was confirmed. */
export async function listUnfinishedPurchases(): Promise<Purchase[]> {
  if (Platform.OS === 'ios') {
    // `getAvailablePurchases` leaves consumables out on iOS.
    const pending = await getPendingTransactionsIOS();
    return pending.filter(
      (purchase) =>
        !('expirationDateIOS' in purchase) ||
        !purchase.expirationDateIOS ||
        purchase.expirationDateIOS > Date.now(),
    );
  }
  const purchases = await getAvailablePurchases();
  return purchases.filter((purchase) => {
    if (BULB_PACK_SKUS.includes(purchase.productId)) return true;
    if (isAmazonPurchase(purchase)) {
      // Amazon always lists what is owned; a recorded buyer means it is open.
      const productId =
        getSubscriptionPlanProductId(purchase) ?? purchase.productId;
      return getAmazonBuyers(productId).length > 0;
    }
    return !(
      'isAcknowledgedAndroid' in purchase &&
      purchase.isAcknowledgedAndroid === true
    );
  });
}

/** Has the server verify a store purchase and grant it to `userId`. */
export function useStorePurchaseCompletion(userId: string | undefined) {
  const verifyPurchase = useAction(api.iap.verifyPurchase);
  const verifyApplePurchase = useAction(api.apple.verifyApplePurchase);
  const verifyAmazonPurchase = useAction(api.amazon.verifyAmazonPurchase);
  const purchaseOwner = useRef(userId);
  useLayoutEffect(() => {
    purchaseOwner.current = userId;
  }, [userId]);

  const completeGooglePurchase = useCallback(
    async (
      purchase: PurchaseLike,
      productId: string,
      amount = 0,
      currency = 'USD',
    ) => {
      if (
        !userId ||
        typeof purchase.purchaseToken !== 'string' ||
        !purchase.purchaseToken
      ) {
        throw new Error('Google purchase requires an account and receipt');
      }
      const result = await verifyPurchase({
        packageName: 'dev.hyo.martie',
        productId,
        purchaseToken: purchase.purchaseToken,
        completePurchase: true,
        amount,
        currency,
      });
      if (!result.isValid || !result.entitlement)
        throw new Error('Google purchase is not valid');
      if (purchaseOwner.current !== userId)
        throw new Error('Purchase account changed');
      return result.entitlement;
    },
    [userId, verifyPurchase],
  );

  const completeApplePurchase = useCallback(
    async (purchase: PurchaseLike, productId: string) => {
      if (
        !userId ||
        typeof purchase.purchaseToken !== 'string' ||
        !purchase.purchaseToken
      ) {
        throw new Error(
          'Apple purchase requires an account and signed receipt',
        );
      }
      const result = await verifyApplePurchase({
        productId,
        signedTransaction: purchase.purchaseToken,
      });
      if (purchaseOwner.current !== userId)
        throw new Error('Purchase account changed');
      return result;
    },
    [userId, verifyApplePurchase],
  );

  const recoverStorePurchase = useCallback(
    async (
      purchase: Purchase,
      {isPlayerAsking = false, wasBuyerBefore = false} = {},
    ): Promise<void> => {
      // Unpaid: the store delivers it again once the payment clears.
      if (purchase.purchaseState === 'pending') return;
      const transactionId = getPurchaseRecordTransactionId(purchase);
      if (processingPurchases.has(transactionId)) return;
      processingPurchases.add(transactionId);
      try {
        const productId =
          getSubscriptionPlanProductId(purchase) ?? purchase.productId;
        let bulbsGranted = 0;
        if (Platform.OS === 'ios') {
          ({bulbsGranted} = await completeApplePurchase(purchase, productId));
        } else if (isGooglePurchase(purchase)) {
          ({bulbsGranted} = await completeGooglePurchase(purchase, productId));
        } else if (userId && isAmazonPurchase(purchase)) {
          const buyers = getAmazonBuyers(productId);
          const isMine =
            buyers.length === 0
              ? isPlayerAsking
              : buyers.every((buyer) => buyer === userId) ||
                // Records can outlive their attempt. Someone recorded before
                // this tap may claim it, or the payer could never recover it.
                (isPlayerAsking && wasBuyerBefore && buyers.includes(userId));
          if (!isMine) throw new Error('Purchase buyer is not this account');
          ({bulbsGranted} = await verifyAmazonPurchase({
            productId,
            ...getAmazonReceipt(purchase, transactionId),
            amount: 0,
            currency: 'USD',
          }));
          if (purchaseOwner.current !== userId)
            throw new Error('Purchase account changed');
        } else {
          throw new Error('Purchase cannot be verified');
        }
        await finishTransaction({
          purchase,
          isConsumable: BULB_PACK_SKUS.includes(productId),
        });
        clearAmazonBuyers(productId);
        if (bulbsGranted > 0) {
          toast.success(t('purchase.purchaseComplete', {count: bulbsGranted}));
        }
        if (productId === CERTIFIED_BADGE_SKU)
          useUserStore.getState().setCertifiedBadge(true);
        if (PREMIUM_SUBSCRIPTION_IDS.includes(productId))
          await useUserStore.getState().checkPremium();
      } finally {
        processingPurchases.delete(transactionId);
      }
    },
    [
      completeApplePurchase,
      completeGooglePurchase,
      userId,
      verifyAmazonPurchase,
    ],
  );

  return {
    completeApplePurchase,
    completeGooglePurchase,
    recoverStorePurchase,
    verifyAmazonPurchase,
  };
}

// The store renews a subscription without telling the server, so check again
// shortly before the date the server knows about.
const RENEWAL_CHECK_MS = 24 * 60 * 60 * 1000;
// Longer timers fire at once.
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Keeps premium in step with the account: applies what the server verified,
 * and has it look at the store's subscription again when its date runs out.
 */
export function useServerPremium(connected: boolean): void {
  const {isAuthenticated} = useConvexAuth();
  const user = useQuery(
    api.user.queries.currentUser,
    isAuthenticated ? {} : 'skip',
  );
  const verifyPurchase = useAction(api.iap.verifyPurchase);
  const verifyAmazonPurchase = useAction(api.amazon.verifyAmazonPurchase);
  const expiration = isAuthenticated ? user?.premiumExpiration : undefined;
  const userId = isAuthenticated ? user?._id : undefined;
  // The query does not run again just because the date passed.
  const [endedAt, setEndedAt] = useState<number>();
  const isPremium =
    isAuthenticated &&
    user?.isPremium === true &&
    (expiration === undefined || expiration !== endedAt);

  useEffect(() => {
    useUserStore.getState().setServerPremium(isPremium);
  }, [isPremium]);

  useEffect(() => {
    if (!expiration) return;
    const check = () => {
      if (expiration <= Date.now()) setEndedAt(expiration);
    };
    const timer = setTimeout(
      check,
      Math.min(Math.max(expiration - Date.now(), 0), MAX_TIMER_MS),
    );
    // Timers stop while the app is in the background.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [expiration]);

  useEffect(() => {
    // iOS hands every renewal over as an unfinished transaction instead.
    if (!connected || !userId || !expiration || Platform.OS !== 'android')
      return;
    const verify = async (purchase: Purchase): Promise<void> => {
      const productId = getSubscriptionPlanProductId(purchase);
      if (!productId || !purchase.purchaseToken) return;
      if (isAmazonPurchase(purchase)) {
        await verifyAmazonPurchase({
          productId,
          ...getAmazonReceipt(purchase, purchase.purchaseToken),
          renewalOnly: true,
        });
      } else if (isGooglePurchase(purchase)) {
        await verifyPurchase({
          packageName: 'dev.hyo.martie',
          productId,
          purchaseToken: purchase.purchaseToken,
          completePurchase: true,
        });
      }
    };
    const refresh = async (): Promise<void> => {
      if (expiration - Date.now() > RENEWAL_CHECK_MS) return;
      try {
        for (const purchase of await getAvailablePurchases()) {
          await verify(purchase).catch(() =>
            logEvent('premium_renewal_check_failed'),
          );
        }
      } catch {
        logEvent('premium_renewal_check_failed');
      }
    };
    void refresh();
    // The app can stay in memory past the renewal.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [connected, expiration, userId, verifyAmazonPurchase, verifyPurchase]);
}

/**
 * Grants purchases that were paid but never confirmed, for example when the
 * app closed or lost its connection right after the payment. Looks again when
 * the app returns to the foreground, since a slow payment can clear meanwhile.
 * Keep it disabled on the purchase screen, which confirms its own purchases:
 * closing the store sheet also counts as returning to the foreground.
 */
export function useStorePurchaseRecovery(enabled: boolean): void {
  const {isAuthenticated} = useConvexAuth();
  const user = useQuery(
    api.user.queries.currentUser,
    isAuthenticated ? {} : 'skip',
  );
  const userId = isAuthenticated ? user?._id : undefined;
  const {recoverStorePurchase} = useStorePurchaseCompletion(userId);

  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    const recover = async (): Promise<void> => {
      for (const purchase of await listUnfinishedPurchases()) {
        if (cancelled) return;
        try {
          await recoverStorePurchase(purchase);
        } catch {
          // The store keeps it for the next launch. Never log receipts.
          logEvent('store_purchase_recovery_pending');
        }
      }
    };
    const start = () => {
      void recover().catch(() => logEvent('store_purchase_recovery_pending'));
    };
    start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [enabled, recoverStorePurchase, userId]);
}
