type AppLocale = 'en-US' | 'fr-FR' | 'fr-CA';

/** Pass the saved preference first, then the browser's languages, in order. */
export function resolveLocale(preferences: readonly unknown[]): AppLocale {
  const end = Math.min(preferences.length, 16);
  for (let index = 0; index < end; index++) {
    const tag = preferences[index];
    if (typeof tag !== 'string' || tag.length > 128) {
      continue;
    }
    let locale: Intl.Locale;
    try {
      locale = new Intl.Locale(tag);
    } catch (error) {
      if (error instanceof RangeError) {
        continue;
      }
      throw error;
    }
    if (locale.language === 'fr') {
      return locale.region === 'CA' ? 'fr-CA' : 'fr-FR';
    }
    if (locale.language === 'en') {
      return 'en-US';
    }
  }
  return 'en-US';
}
