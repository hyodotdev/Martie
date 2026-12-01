const {providerFor} = require('./ads.config');

// A build links LevelPlay only when its store uses it (ads.config.js).
module.exports = {
  dependencies: {
    'unity-levelplay-mediation': {
      platforms: {
        ...(providerFor('android') === 'levelplay' ? {} : {android: null}),
        ...(providerFor('ios') === 'levelplay' ? {} : {ios: null}),
      },
    },
  },
};
