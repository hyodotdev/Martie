import {useState, useCallback, useEffect} from 'react';
import {
  getDeviceLocale,
  isSupportedLocale,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from '../utils/locales';
import {storage, Storage} from '../utils/storage';
import {i18n} from '../STRINGS';

// Global state for locale changes
let localeListeners: ((locale: SupportedLocale) => void)[] = [];

const getCurrentLocale = (): SupportedLocale => {
  const storedLocale = storage.getString(Storage.Locale);
  return isSupportedLocale(storedLocale) ? storedLocale : getDeviceLocale();
};

export const useLocale = () => {
  const [locale, setLocaleState] = useState<SupportedLocale>(getCurrentLocale);

  const setLocale = useCallback((newLocale: SupportedLocale) => {
    storage.set(Storage.Locale, newLocale);
    setLocaleState(newLocale);

    // Update i18n locale immediately
    i18n.locale = newLocale;

    // Notify all listeners about the locale change
    localeListeners.forEach((listener) => listener(newLocale));
  }, []);

  const resetToDeviceLocale = useCallback(() => {
    storage.delete(Storage.Locale);
    const deviceLocale = getDeviceLocale();
    setLocaleState(deviceLocale);

    // Update i18n locale
    i18n.locale = deviceLocale;

    // Notify all listeners
    localeListeners.forEach((listener) => listener(deviceLocale));
  }, []);

  // Subscribe to locale changes
  useEffect(() => {
    const listener = (newLocale: SupportedLocale) => {
      setLocaleState(newLocale);
    };

    localeListeners.push(listener);

    return () => {
      localeListeners = localeListeners.filter((l) => l !== listener);
    };
  }, []);

  useEffect(() => {
    // Initialize locale on app start
    const currentLocale = getCurrentLocale();
    if (currentLocale !== locale) {
      setLocaleState(currentLocale);
      i18n.locale = currentLocale;
    }
  }, [locale]);

  return {
    locale,
    setLocale,
    resetToDeviceLocale,
    supportedLocales: SUPPORTED_LOCALES,
    getCurrentLocale,
  };
};
