// What every ad SDK module (levelPlayAds.ts, admobAds.ts) provides, so the
// screens stay the same whichever SDK a store uses.

export type RewardedAdRequest = {
  /** The signed-in account the server callback credits. */
  userId?: string;
  /** Battle invite ads are the price of the invite and grant nothing. */
  purpose?: 'battle';
};

export type RewardedAdListener = {
  onLoaded: (network?: string) => void;
  onLoadFailed: (error: unknown) => void;
  onDisplayed: (network?: string) => void;
  onDisplayFailed: (error: unknown) => void;
  onRewarded: (network?: string) => void;
  onClosed: () => void;
};

export type RewardedAd = {
  /** The server callback knows which account to credit. */
  creditsUser: boolean;
  load: () => Promise<void>;
  show: () => Promise<void>;
  remove: () => Promise<void>;
};

export type AdSdkModule = {
  initialize: () => Promise<void>;
  /** The SDK's debug tool (LevelPlay test suite, AdMob ad inspector). */
  openTestTool: () => Promise<void>;
  /** Creates a rewarded ad; call `load` once it is stored. */
  createRewardedAd: (
    request: RewardedAdRequest,
    listener: RewardedAdListener,
  ) => Promise<RewardedAd>;
};
