import {render} from '@testing-library/react-native';
import NotFound from '../../app/+not-found';

const mockRedirect = jest.fn();
jest.mock('expo-router', () => ({
  Redirect: (props: {href: string}) => {
    mockRedirect(props.href);
    return null;
  },
}));

describe('unknown routes', () => {
  it('opens the home screen instead of the router error page', async () => {
    await render(<NotFound />);

    expect(mockRedirect).toHaveBeenCalledWith('/(tabs)');
  });
});
