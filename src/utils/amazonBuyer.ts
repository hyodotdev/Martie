import {storage, Storage} from './storage';

/**
 * Amazon receipts do not say which Martie account paid, unlike Apple and
 * Google ones. Remember who started each purchase on this device, so another
 * account signing in later is never given it.
 */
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

function writeBuyers(productId: string, userIds: string[]): void {
  const buyers = readBuyers();
  if (userIds.length > 0) buyers[productId] = userIds;
  else delete buyers[productId];
  storage.set(Storage.AmazonBuyers, JSON.stringify(buyers));
}

/** The accounts with an open purchase of the product; empty when unknown. */
export function getAmazonBuyers(productId: string): string[] {
  const userIds = readBuyers()[productId];
  return Array.isArray(userIds)
    ? userIds.filter((id): id is string => typeof id === 'string')
    : [];
}

/** Returns whether this attempt added the account, so it can be undone. */
export function addAmazonBuyer(productId: string, userId: string): boolean {
  const userIds = getAmazonBuyers(productId);
  if (userIds.includes(userId)) return false;
  writeBuyers(productId, [...userIds, userId]);
  return true;
}

/** Undoes `addAmazonBuyer` for an attempt that bought nothing. */
export function removeAmazonBuyer(productId: string, userId: string): void {
  writeBuyers(
    productId,
    getAmazonBuyers(productId).filter((id) => id !== userId),
  );
}

/**
 * Amazon sold the product to this account just now. It refuses to sell one
 * whose earlier receipt is still open, so older records are out of date.
 */
export function confirmAmazonBuyer(productId: string, userId: string): void {
  writeBuyers(productId, [userId]);
}

/** The purchase is finished: nobody has an open one any more. */
export function clearAmazonBuyers(productId: string): void {
  writeBuyers(productId, []);
}
