import {fireEvent, render, waitFor} from '@testing-library/react-native';
import type {ReactNode} from 'react';
import React from 'react';

import SubmitQuiz from '../../app/submit-quiz';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockSubmitQuiz = jest.fn();
const mockToastError = jest.fn();
const mockCategories = [{_id: 'category-1', name: 'BASIC_SCIENCE'}];

jest.mock('kstyled', () => {
  const React = jest.requireActual('react');
  const ReactNative = jest.requireActual('react-native');

  const createStyled = (Component: any) => {
    const createComponent = () => {
      function StyledComponent({children, ...props}: {children?: ReactNode}) {
        return React.createElement(Component, props, children);
      }

      return StyledComponent;
    };
    const template = () => createComponent();
    template.__withStyles = () => createComponent();
    return template;
  };

  const styled = new Proxy(createStyled, {
    get: (_target, componentName: string) =>
      createStyled(ReactNative[componentName]),
  });

  return {
    css: jest.requireActual('kstyled').css,
    styled,
  };
});

jest.mock('cpk-ui', () => {
  const React = jest.requireActual('react');
  const {Pressable, Text} = jest.requireActual('react-native');

  const TextComponent = ({children}: {children?: ReactNode}) =>
    React.createElement(Text, null, children);

  return {
    Button: ({
      disabled,
      onPress,
      text,
    }: {
      disabled?: boolean;
      onPress: () => void;
      text: string;
    }) =>
      React.createElement(Pressable, {
        accessibilityLabel: text,
        accessibilityState: {disabled},
        disabled,
        onPress,
      }),
    Typography: {
      Body2: TextComponent,
      Body3: TextComponent,
      Body4: TextComponent,
    },
    useCPK: () => ({theme: {text: {placeholder: '#999999'}}}),
  };
});

jest.mock('expo-router', () => ({
  Stack: {Screen: () => null},
  useRouter: () => ({
    back: mockBack,
    canGoBack: () => mockCanGoBack,
    replace: mockReplace,
  }),
}));

jest.mock('expo-haptics', () => ({ImpactFeedbackStyle: {Soft: 'Soft'}}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({bottom: 0}),
}));

jest.mock('convex/react', () => ({
  useMutation: () => mockSubmitQuiz,
  useQuery: () => mockCategories,
}));

jest.mock('../../convex/_generated/api', () => ({
  api: {
    category: {queries: {list: 'list'}},
    quizSubmission: {mutations: {submitQuiz: 'submitQuiz'}},
  },
}));

jest.mock('@backpackapp-io/react-native-toast', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: jest.fn(),
  },
}));

jest.mock('../../src/STRINGS', () => ({
  getLocale: () => 'en',
  t: (key: string) => key,
}));

jest.mock('../../src/hoc/withErrorBoundary', () => ({
  withErrorBoundary: (Component: React.ComponentType) => Component,
}));

jest.mock('../../src/utils/analytics', () => ({logScreenView: jest.fn()}));
jest.mock('../../src/utils/error', () => ({logError: jest.fn()}));
jest.mock('../../src/utils/categoriesMap', () => ({
  categoriesMap: [{localizedString: 'Science', name: 'BASIC_SCIENCE'}],
}));

async function renderFilledForm(question: string) {
  const view = await render(<SubmitQuiz />);
  await fireEvent.press(view.getByRole('button', {name: 'Science'}));
  await fireEvent.press(
    view.getByLabelText('submitQuiz.selectCorrectAnswer, B'),
  );
  for (const number of [1, 2, 3, 4]) {
    await fireEvent.changeText(
      view.getByPlaceholderText(`submitQuiz.option ${number}`),
      `Option ${number}`,
    );
  }
  await fireEvent.changeText(
    view.getByPlaceholderText('submitQuiz.questionPlaceholder'),
    question,
  );
  return view;
}

describe('SubmitQuiz', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('holds back a question the server would refuse as too short', async () => {
    const view = await renderFilledForm(' abcd ');

    expect(view.getByText('submitQuiz.questionTooShort')).toBeTruthy();
    expect(
      view.getByLabelText('submitQuiz.submit').props.accessibilityState,
    ).toMatchObject({disabled: true});

    await fireEvent.changeText(
      view.getByPlaceholderText('submitQuiz.questionPlaceholder'),
      'abcde',
    );
    expect(view.queryByText('submitQuiz.questionTooShort')).toBeNull();
    await fireEvent.press(view.getByLabelText('submitQuiz.submit'));

    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockSubmitQuiz).toHaveBeenCalledWith(
      expect.objectContaining({categoryId: 'category-1', question: 'abcde'}),
    );
  });

  it('goes home after sending when nothing is behind the form', async () => {
    mockCanGoBack = false;
    const view = await renderFilledForm('abcde');
    await fireEvent.press(view.getByLabelText('submitQuiz.submit'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'));
    expect(mockBack).not.toHaveBeenCalled();
    mockCanGoBack = true;
  });

  it('shows a localized message instead of the raw server error', async () => {
    mockSubmitQuiz.mockRejectedValueOnce(
      new Error('[CONVEX M(quizSubmission)] Server Error'),
    );
    const view = await renderFilledForm('Is this fine?');

    await fireEvent.press(view.getByLabelText('submitQuiz.submit'));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith('error.message'),
    );
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('tells assistive tech which category and answer are chosen', async () => {
    const view = await renderFilledForm('Is this fine?');

    expect(
      view.getByRole('button', {name: 'Science'}).props.accessibilityState,
    ).toMatchObject({selected: true});
    expect(
      view.getByLabelText('submitQuiz.selectCorrectAnswer, B').props,
    ).toMatchObject({
      accessibilityRole: 'radio',
      accessibilityState: {checked: true},
    });
    expect(
      view.getByLabelText('submitQuiz.selectCorrectAnswer, A').props
        .accessibilityState,
    ).toMatchObject({checked: false});
  });
});
