import {getLocales} from 'expo-localization';

export const SUPPORTED_LOCALES = [
  'ko',
  'en',
  'ja',
  'de',
  'es',
  'fr',
  'th',
  'tw',
  'vi',
] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const isSupportedLocale = (
  value: string | null | undefined,
): value is SupportedLocale =>
  SUPPORTED_LOCALES.some((locale) => locale === value);

const TRADITIONAL_CHINESE_REGIONS = ['TW', 'HK', 'MO'];

/** The app language for this device; English when it has no translation. */
export const getDeviceLocale = (): SupportedLocale => {
  const device = getLocales()[0];
  const language = device?.languageCode;

  // Devices report Traditional Chinese as `zh`, the app calls it `tw`.
  if (language === 'zh') {
    const isTraditional = device.languageScriptCode
      ? device.languageScriptCode === 'Hant'
      : TRADITIONAL_CHINESE_REGIONS.includes(device.regionCode ?? '');
    return isTraditional ? 'tw' : 'en';
  }

  return isSupportedLocale(language) ? language : 'en';
};
