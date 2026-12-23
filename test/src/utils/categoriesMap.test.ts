import {i18n} from '../../../src/STRINGS';
import {categoriesMap} from '../../../src/utils/categoriesMap';

describe('categoriesMap', () => {
  const locale = i18n.locale;

  afterEach(() => {
    i18n.locale = locale;
  });

  it('follows a language change', () => {
    const lifeHacks = categoriesMap.find(({name}) => name === 'LIFE_HACKS');

    i18n.locale = 'en';
    const english = lifeHacks?.localizedString;
    i18n.locale = 'ko';

    expect(english).toBeTruthy();
    expect(lifeHacks?.localizedString).not.toBe(english);
  });
});
