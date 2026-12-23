import {fireEvent, render} from '@testing-library/react-native';
import React from 'react';
import {ThemeProvider, type DefaultTheme} from 'kstyled';

import InputModal from '../../../src/modals/common/InputModal';
import {light} from '../../../src/theme';

jest.mock('cpk-ui', () => {
  const {Text, TextInput} = jest.requireActual('react-native');
  const {light: theme} = jest.requireActual('../../../src/theme');
  return {
    Button: ({onPress, text}: {onPress: () => void; text: string}) => (
      <Text onPress={onPress}>{text}</Text>
    ),
    EditText: ({
      onChangeText,
      onSubmitEditing,
      value,
    }: {
      onChangeText: (text: string) => void;
      onSubmitEditing: () => void;
      value: string;
    }) => (
      <TextInput
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        testID="input"
        value={value}
      />
    ),
    Icon: () => null,
    Typography: new Proxy({}, {get: () => Text}),
    useCPK: () => ({theme, themeType: 'light'}),
  };
});

jest.mock('expo-haptics', () => ({ImpactFeedbackStyle: {Soft: 'soft'}}));

jest.mock('react-native-keyboard-controller', () => ({
  KeyboardAwareScrollView: jest.requireActual('react-native').ScrollView,
}));

jest.mock('../../../src/STRINGS', () => ({t: (key: string) => key}));

const createTestElement = (
  props: Partial<React.ComponentProps<typeof InputModal>>,
): JSX.Element => (
  <ThemeProvider theme={{...light, colors: {}} as DefaultTheme}>
    <InputModal defaultMessage="Martie" visible {...props} />
  </ThemeProvider>
);

describe('InputModal', () => {
  it('drops a canceled draft when it opens again', async () => {
    const {getByTestId, rerender} = await render(createTestElement({}));
    await fireEvent.changeText(getByTestId('input'), 'Draft');
    expect(getByTestId('input').props.value).toBe('Draft');

    await rerender(createTestElement({visible: false}));
    await rerender(createTestElement({visible: true}));

    expect(getByTestId('input').props.value).toBe('Martie');
  });

  it('does not submit from the keyboard again while saving', async () => {
    const onConfirm = jest.fn();
    const {getByTestId, rerender} = await render(
      createTestElement({onConfirm}),
    );
    await fireEvent.changeText(getByTestId('input'), 'Draft');
    await fireEvent(getByTestId('input'), 'submitEditing');
    await rerender(createTestElement({loading: true, onConfirm}));
    await fireEvent(getByTestId('input'), 'submitEditing');

    expect(onConfirm.mock.calls).toEqual([['Draft']]);
  });

  it('names the close button', async () => {
    const onModalHide = jest.fn();
    const {getByRole} = await render(createTestElement({onModalHide}));

    await fireEvent.press(getByRole('button', {name: 'common.cancel'}));

    expect(onModalHide).toHaveBeenCalledTimes(1);
  });
});
