import {storage, Storage} from './storage';

/**
 * Amazon receipts do not say which Martie account paid, unlike Apple and
 * Google ones. Remember who started each purchase on this device, so another
 * account signing in later is never given it.
 */
const UNCLEAR = '';

function readBuyers(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      storage.getString(Storage.AmazonBuyers) ?? '{}',
    );
    return typeof parsed === 'object' && parsed !== null ? {...parsed} : {};
  } catch {
    return {};
  }
}

export function rememberAmazonBuyer(productId: string, userId: string): void {
  const buyers = readBuyers();
  const previous = buyers[productId];
  // Two accounts with an open purchase of one product cannot be told apart.
  buyers[productId] =
    previous === undefined || previous === userId ? userId : UNCLEAR;
  storage.set(Storage.AmazonBuyers, JSON.stringify(buyers));
}

export function forgetAmazonBuyer(productId: string, userId: string): void {
  const buyers = readBuyers();
  if (buyers[productId] !== userId) return;
  delete buyers[productId];
  storage.set(Storage.AmazonBuyers, JSON.stringify(buyers));
}

/** The account that started the purchase; undefined when never recorded. */
export function getAmazonBuyer(productId: string): string | undefined {
  const buyer = readBuyers()[productId];
  return typeof buyer === 'string' ? buyer : undefined;
}
