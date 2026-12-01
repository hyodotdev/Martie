import {TurboModuleRegistry} from 'react-native';

/** Whether this binary links LevelPlay's native module. */
export const hasLevelPlayModule = (): boolean =>
  TurboModuleRegistry.get('LevelPlayMediation') != null;
