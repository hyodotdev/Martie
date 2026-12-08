// Which ad SDK each store build ships, and the ids each SDK uses.
//
// To move a store to another SDK, change its line in `providers` and ship a
// new native build for that store: the build includes only the native SDKs
// its stores use (react-native.config.js, plugins/withLevelPlay.js), and the
// app reads the provider its binary was built with. The AdMob SDK is in every
// build because its consent form (UMP) serves both providers.
//
// Vega and the web build run Martie as a web app, where neither SDK exists;
// they show no ads and grant a limited free recharge instead.

/** @type {Record<'appStore' | 'googlePlay' | 'amazon' | 'horizon', 'admob' | 'levelplay'>} */
const providers = {
  appStore: 'levelplay',
  googlePlay: 'levelplay',
  // Amazon's children's-policy review rejects LevelPlay's mediation code.
  amazon: 'admob',
  // LevelPlay never filled a rewarded ad on a Quest 3.
  horizon: 'admob',
};

// AdMob's reward units ("전구획득") use the rewarded interstitial format. An
// empty unit id shows no ad there and falls back to a free recharge.
const admob = {
  android: {
    appId: 'ca-app-pub-8862850348605557~7400062619',
    bannerAdUnitId: 'ca-app-pub-8862850348605557/3771365257',
    rewardedAdUnitId: 'ca-app-pub-8862850348605557/9139457607',
  },
  ios: {
    appId: 'ca-app-pub-8862850348605557~2002032756',
    bannerAdUnitId: 'ca-app-pub-8862850348605557/5084446920',
    rewardedAdUnitId: 'ca-app-pub-8862850348605557/5709185344',
  },
};

const levelPlay = {
  android: {
    appKey: '215270c35',
    bannerAdUnitId: 'i1bwhnznhk0xzir0',
    rewardedAdUnitId: 's4jmeh9j0g2m5iuq',
  },
  ios: {
    appKey: '21526d2ad',
    bannerAdUnitId: '9fw35doeittqscwa',
    rewardedAdUnitId: 'jovd9glm2vged62e',
  },
};

/**
 * The store a native build is for, from the same environment variables
 * app.config.ts reads.
 * @param {'android' | 'ios'} platform
 */
function storeFor(platform, env = process.env) {
  if (platform === 'ios') return 'appStore';
  if (env.AMAZON_APPSTORE === '1') return 'amazon';
  if (env.HORIZON_OS === '1') return 'horizon';
  return 'googlePlay';
}

/**
 * @param {'android' | 'ios'} platform
 */
function providerFor(platform, env = process.env) {
  return providers[storeFor(platform, env)];
}

module.exports = {providers, admob, levelPlay, storeFor, providerFor};
