import React from 'react';
import {fireEvent, render, waitFor} from '@testing-library/react-native';
import {Linking, Platform} from 'react-native';
import {restartApp} from '@codemagic/react-native-patch';

import FallbackComponent from '../../../src/uis/FallbackComponent';

jest.mock('@codemagic/react-native-patch', () => ({
  restartApp: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {expoConfig: {extra: {iapStore: 'amazon'}}},
}));

jest.mock('../../../src/STRINGS', () => ({
  t: jest.fn((key: string) => key),
}));

describe('FallbackComponent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('announces the recovery title and actions', async () => {
    const {getByLabelText, getByText} = await render(<FallbackComponent />);

    expect(getByText('error.title').props.accessibilityRole).toBe('header');
    expect(getByLabelText('error.updateButton').props.accessibilityRole).toBe(
      'button',
    );
    expect(getByLabelText('error.tryAgain').props.accessibilityRole).toBe(
      'button',
    );
  });

  it('opens the store this build came from', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);

    const {getByLabelText} = await render(<FallbackComponent />);

    await fireEvent.press(getByLabelText('error.updateButton'));

    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledWith(
        'amzn://apps/android?p=dev.hyo.martie',
      );
    });
  });

  it('reloads the app when trying again', async () => {
    const {getByLabelText} = await render(<FallbackComponent />);

    await fireEvent.press(getByLabelText('error.tryAgain'));

    await waitFor(() => {
      expect(restartApp).toHaveBeenCalledTimes(1);
    });
  });
});
