import {Redirect} from 'expo-router';

/** An old or mistyped link opens the home screen. */
export default function NotFound(): JSX.Element {
  return <Redirect href="/(tabs)" />;
}
