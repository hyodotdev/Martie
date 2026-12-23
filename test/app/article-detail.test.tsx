import {render} from '@testing-library/react-native';
import type {ReactNode} from 'react';
import React from 'react';

import ArticleDetail from '../../app/article-detail';

const mockUseQuery = jest.fn();
let mockKey: string | undefined;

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
  const {Text} = jest.requireActual('react-native');

  return {
    Typography: {
      Body2: ({children}: {children?: ReactNode}) =>
        React.createElement(Text, null, children),
    },
    useCPK: () => ({theme: {bg: {}, role: {}, text: {}}}),
  };
});

jest.mock('expo-image', () => ({Image: () => null}));

jest.mock('expo-router', () => ({
  Stack: {Screen: () => null},
  useLocalSearchParams: () => ({key: mockKey}),
}));

jest.mock('convex/react', () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
}));

jest.mock('../../convex/_generated/api', () => ({
  api: {
    article: {queries: {getByKey: 'getByKey'}},
    articleLanguage: {
      queries: {getByKeysAndLanguage: 'getByKeysAndLanguage'},
    },
  },
}));

jest.mock('../../src/STRINGS', () => ({t: (key: string) => key}));
jest.mock('../../src/hooks/useLocale', () => ({
  useLocale: () => ({locale: 'en'}),
}));
jest.mock('../../src/utils/categoriesMap', () => ({categoriesMap: []}));
jest.mock('../../src/utils/analytics', () => ({
  LOG_EVENTS: {},
  logEvent: jest.fn(),
}));

jest.mock('../../src/uis/CustomLoadingIndicator', () => {
  const React = jest.requireActual('react');
  const {View} = jest.requireActual('react-native');

  return function CustomLoadingIndicator() {
    return React.createElement(View, {testID: 'loading-indicator'});
  };
});

describe('ArticleDetail without an article', () => {
  it('stops loading once the server says there is none', async () => {
    mockKey = 'removed-article';
    mockUseQuery.mockReturnValue(undefined);
    const view = await render(<ArticleDetail />);
    expect(view.getByTestId('loading-indicator')).toBeTruthy();

    mockUseQuery.mockImplementation((query: string) =>
      query === 'getByKey' ? null : [],
    );
    await view.rerender(<ArticleDetail />);
    expect(view.queryByTestId('loading-indicator')).toBeNull();
    expect(view.getByText('error.title')).toBeTruthy();
  });

  it('does not wait for an article when the link names none', async () => {
    mockKey = undefined;
    mockUseQuery.mockReturnValue(undefined);
    const {getByText} = await render(<ArticleDetail />);

    expect(getByText('error.title')).toBeTruthy();
  });
});
