import {setUserId, setUserProperties} from '@react-native-firebase/analytics';

jest.mock('../../../src/utils/productAnalytics', () => ({
  flushProductAnalytics: jest.fn(),
  trackProductAnalyticsEvent: jest.fn(),
}));

describe('setUser', () => {
  const wasDev = __DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(globalThis, {__DEV__: false});
  });

  afterEach(() => {
    Object.assign(globalThis, {__DEV__: wasDev});
  });

  it('identifies by id and clears the personal data older versions sent', () => {
    // Firebase is only connected when the module loads in production.
    const {setUser} = jest.requireActual<
      typeof import('../../../src/utils/analytics')
    >('../../../src/utils/analytics');

    setUser('user-id');

    expect(setUserId).toHaveBeenCalledWith(expect.anything(), 'user-id');
    expect(setUserProperties).toHaveBeenCalledTimes(1);
    expect(setUserProperties).toHaveBeenCalledWith(expect.anything(), {
      email: null,
      displayName: null,
    });
  });
});
