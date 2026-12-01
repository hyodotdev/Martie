// AdMob rewarded-ad server-side verification (SSV).
// https://developers.google.com/admob/android/ssv
import {admob} from '../../ads.config';

const VERIFIER_KEYS_URL =
  'https://www.gstatic.com/admob/reward/verifier-keys.json';

type VerifierKey = {keyId: number; base64: string};
type KeyFetcher = () => Promise<VerifierKey[]>;

let cachedKeys: VerifierKey[] | null = null;
let keysFetchedAt = 0;
// Unknown key ids refetch at most this often, so forged requests cannot
// make every callback call Google.
const KEY_REFRESH_MS = 10 * 60 * 1000;

const fetchVerifierKeys: KeyFetcher = async () => {
  const response = await fetch(VERIFIER_KEYS_URL);
  if (!response.ok) {
    throw new Error(`AdMob verifier keys -> ${response.status}`);
  }
  const {keys} = (await response.json()) as {keys: VerifierKey[]};
  return keys;
};

// Google signs every publisher's callbacks with the same keys, so only
// Martie's own reward units (ads.config.js) may credit bulbs.
const REWARD_AD_UNITS = new Set(
  Object.values(admob)
    .map((ids) => ids.rewardedAdUnitId.split('/')[1])
    .filter(Boolean),
);

export const isMartieRewardUnit = (adUnit: string | null): boolean =>
  adUnit != null && REWARD_AD_UNITS.has(adUnit);

/**
 * Callbacks credit bulbs only when `ADMOB_SSV_MODE=grant`. Otherwise they are
 * verified, logged and acknowledged without a grant, and the app keeps
 * crediting completed ads itself.
 */
export const isAdMobGrantMode = (): boolean =>
  process.env.ADMOB_SSV_MODE === 'grant';

const fromBase64Url = (value: string): Uint8Array<ArrayBuffer> => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

// WebCrypto takes ECDSA signatures as r || s; AdMob sends DER.
export const derToP1363 = (der: Uint8Array): Uint8Array<ArrayBuffer> => {
  if (der[0] !== 0x30) throw new Error('Not a DER signature');
  let offset = der[1] & 0x80 ? 2 + (der[1] & 0x7f) : 2;
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    if (der[offset] !== 0x02) throw new Error('Not a DER integer');
    const length = der[offset + 1];
    let value = der.subarray(offset + 2, offset + 2 + length);
    while (value.length > 32 && value[0] === 0) value = value.subarray(1);
    if (value.length > 32) throw new Error('DER integer too long');
    out.set(value, part * 32 + 32 - value.length);
    offset += 2 + length;
  }
  return out;
};

/**
 * Checks the callback's signature. The signed content is the query string
 * up to `&signature=`, exactly as sent.
 */
export async function verifyAdMobCallback(
  url: string,
  fetchKeys: KeyFetcher = fetchVerifierKeys,
): Promise<boolean> {
  const query = url.slice(url.indexOf('?') + 1);
  const signatureAt = query.indexOf('&signature=');
  if (signatureAt < 0) return false;
  const params = new URLSearchParams(query);
  const signature = params.get('signature');
  const keyId = Number(params.get('key_id'));
  if (!signature || !Number.isFinite(keyId)) return false;

  let key = cachedKeys?.find((k) => k.keyId === keyId);
  // Google rotates its keys; an unknown id refreshes them, rate limited.
  if (!key && (!cachedKeys || Date.now() - keysFetchedAt > KEY_REFRESH_MS)) {
    try {
      cachedKeys = await fetchKeys();
      keysFetchedAt = Date.now();
    } catch (error) {
      if (!cachedKeys) throw error;
    }
    key = cachedKeys.find((k) => k.keyId === keyId);
  }
  if (!key) return false;

  try {
    const publicKey = await crypto.subtle.importKey(
      'spki',
      fromBase64Url(key.base64),
      {name: 'ECDSA', namedCurve: 'P-256'},
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      {name: 'ECDSA', hash: 'SHA-256'},
      publicKey,
      derToP1363(fromBase64Url(signature)),
      new TextEncoder().encode(query.slice(0, signatureAt)),
    );
  } catch {
    return false;
  }
}

/** Forgets cached keys; tests only. */
export const resetAdMobKeyCache = (): void => {
  cachedKeys = null;
  keysFetchedAt = 0;
};
