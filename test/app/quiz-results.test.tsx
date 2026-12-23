import {render} from '@testing-library/react-native';
import type {ReactNode} from 'react';
import React from 'react';

import QuizResults from '../../app/quiz-results';

type MockListProps = {
  data: {_id: string}[];
  ListEmptyComponent: React.ReactNode;
  ListFooterComponent: React.ComponentType;
  ListHeaderComponent: React.ReactNode;
  renderItem: (info: {item: {_id: string}; index: number}) => React.ReactNode;
};

const mockUsePaginatedQuery = jest.fn();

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

jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual('react');
  const {View} = jest.requireActual('react-native');

  const renderComponent = (component: React.ReactNode | React.ComponentType) => {
    if (!component) return null;
    if (React.isValidElement(component)) return component;
    return React.createElement(component);
  };

  return {
    FlashList: ({
      data = [],
      ListEmptyComponent,
      ListFooterComponent,
      ListHeaderComponent,
      renderItem,
    }: MockListProps) =>
      React.createElement(
        View,
        null,
        renderComponent(ListHeaderComponent),
        data.length > 0
          ? data.map((item: {_id: string}, index: number) =>
              React.createElement(
                React.Fragment,
                {key: item._id},
                renderItem({item, index}),
              ),
            )
          : renderComponent(ListEmptyComponent),
        renderComponent(ListFooterComponent),
      ),
  };
});

jest.mock('cpk-ui', () => {
  const React = jest.requireActual('react');
  const {Text} = jest.requireActual('react-native');

  const TextComponent = ({children}: {children?: ReactNode}) =>
    React.createElement(Text, null, children);

  return {Typography: {Body2: TextComponent, Heading1: TextComponent}};
});

jest.mock('expo-router', () => ({Stack: {Screen: () => null}}));

jest.mock('convex/react', () => ({
  usePaginatedQuery: (...args: unknown[]) => mockUsePaginatedQuery(...args),
}));

jest.mock('@/convex/_generated/api', () => ({
  api: {quizResult: {query: {getPaginatedResults: 'getPaginatedResults'}}},
}));

jest.mock('@/src/STRINGS', () => ({
  getLocale: () => 'en',
  t: (key: string) => key,
}));

jest.mock('../../src/uis/CustomLoadingIndicator', () => {
  const React = jest.requireActual('react');
  const {View} = jest.requireActual('react-native');

  return function CustomLoadingIndicator() {
    return React.createElement(View, {testID: 'loading-indicator'});
  };
});

jest.mock('../../src/uis/QuizResultItem', () => {
  const React = jest.requireActual('react');
  const {View} = jest.requireActual('react-native');

  return function QuizResultItem() {
    return React.createElement(View, {testID: 'quiz-result'});
  };
});

const page = (status: string, results: {_id: string}[]) => ({
  isLoading: status === 'LoadingFirstPage',
  loadMore: jest.fn(),
  results,
  status,
});

describe('QuizResults', () => {
  it('shows progress, then the results', async () => {
    mockUsePaginatedQuery.mockReturnValue(page('LoadingFirstPage', []));
    const view = await render(<QuizResults />);
    expect(view.getByTestId('loading-indicator')).toBeTruthy();
    expect(view.queryByText('discover.noStats')).toBeNull();

    mockUsePaginatedQuery.mockReturnValue(page('Exhausted', [{_id: 'a'}]));
    await view.rerender(<QuizResults />);
    expect(view.getByTestId('quiz-result')).toBeTruthy();
    expect(view.queryByText('discover.noStats')).toBeNull();
  });

  it('explains an empty history', async () => {
    mockUsePaginatedQuery.mockReturnValue(page('Exhausted', []));
    const {getByText} = await render(<QuizResults />);

    expect(getByText('discover.noStats')).toBeTruthy();
  });
});
