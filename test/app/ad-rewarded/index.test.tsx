import {render} from '@testing-library/react-native';
import AdRewarded from '../../../app/ad-rewarded';

// Mock the dependencies
let mockUserEmail: string | null | undefined = 'test@example.com';

jest.mock('convex/react', () => ({
  useQuery: jest.fn(() => {
    if (mockUserEmail === undefined) return undefined;
    return mockUserEmail ? {email: mockUserEmail} : null;
  }),
}));

jest.mock('@react-native-firebase/analytics', () => ({
  getAnalytics: jest.fn(() => ({})),
  logEvent: jest.fn(() => Promise.resolve()),
  setUserId: jest.fn(),
  setUserProperties: jest.fn(() => Promise.resolve()),
  logScreenView: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../../src/STRINGS', () => ({
  t: jest.fn((key: string) => key),
}));

// Mock components to return actual React elements
jest.mock('../../../src/features/adReward/AdReward', () => {
  return {
    __esModule: true,
    default: function AdReward() {
      const React = jest.requireActual('react');
      return React.createElement(
        'View',
        {testID: 'ad-reward'},
        React.createElement('Text', null, 'Ad Reward'),
      );
    },
  };
});

jest.mock('../../../src/uis/CustomLoadingIndicator', () => {
  return {
    __esModule: true,
    default: function CustomLoadingIndicator() {
      const React = jest.requireActual('react');
      return React.createElement(
        'View',
        {testID: 'loading-indicator'},
        React.createElement('Text', null, 'Loading...'),
      );
    },
  };
});

jest.mock('expo-router', () => ({
  Stack: {
    Screen: () => null,
  },
}));

describe('AdRewarded', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders loading state when user data is undefined', async () => {
    mockUserEmail = undefined;
    const {getByTestId} = await render(<AdRewarded />);
    expect(getByTestId('loading-indicator')).toBeTruthy();
  });

  it('renders the rewarded ad for regular logged-in users', async () => {
    mockUserEmail = 'test@example.com';
    const {getByTestId} = await render(<AdRewarded />);
    expect(getByTestId('ad-reward')).toBeTruthy();
  });

  it('renders the rewarded ad for reviewer emails', async () => {
    mockUserEmail = 'reviewer@example.com';
    const {getByTestId} = await render(<AdRewarded />);
    expect(getByTestId('ad-reward')).toBeTruthy();
  });

  it('renders the rewarded ad for non-logged users', async () => {
    mockUserEmail = null;
    const {getByTestId} = await render(<AdRewarded />);
    expect(getByTestId('ad-reward')).toBeTruthy();
  });
});
