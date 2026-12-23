import {getLocales, type Locale} from 'expo-localization';
import {getDeviceLocale} from '../../../src/utils/locales';

jest.mock('expo-localization', () => ({getLocales: jest.fn()}));

const device = (locale: Partial<Locale>) =>
  jest.mocked(getLocales).mockReturnValue([locale as Locale]);

it.each([
  [{languageCode: 'ko'}, 'ko'],
  [{languageCode: 'zh', languageScriptCode: 'Hant', regionCode: 'TW'}, 'tw'],
  [{languageCode: 'zh', languageScriptCode: null, regionCode: 'HK'}, 'tw'],
  [{languageCode: 'zh', languageScriptCode: 'Hans', regionCode: 'CN'}, 'en'],
  [{languageCode: 'pt'}, 'en'],
  [{languageCode: null}, 'en'],
])('maps %j to %s', (locale, expected) => {
  device(locale);
  expect(getDeviceLocale()).toBe(expected);
});
