export type AdStore = 'appStore' | 'googlePlay' | 'amazon' | 'horizon';
export type AdSdk = 'admob' | 'levelplay';
type NativePlatform = 'android' | 'ios';

export const providers: Record<AdStore, AdSdk>;
export const admob: Record<
  NativePlatform,
  {appId: string; bannerAdUnitId: string; rewardedAdUnitId: string}
>;
export const levelPlay: Record<
  NativePlatform,
  {appKey: string; bannerAdUnitId: string; rewardedAdUnitId: string}
>;
export function storeFor(
  platform: NativePlatform,
  env?: Record<string, string | undefined>,
): AdStore;
export function providerFor(
  platform: NativePlatform,
  env?: Record<string, string | undefined>,
): AdSdk;
