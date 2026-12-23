import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';

import de from '../../../assets/langs/de.json';
import en from '../../../assets/langs/en.json';
import es from '../../../assets/langs/es.json';
import fr from '../../../assets/langs/fr.json';
import ja from '../../../assets/langs/ja.json';
import ko from '../../../assets/langs/ko.json';
import th from '../../../assets/langs/th.json';
import tw from '../../../assets/langs/tw.json';
import vi from '../../../assets/langs/vi.json';

type Tree = {[key: string]: string | Tree};

const flatten = (tree: Tree, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]): [string, string][] =>
    typeof value === 'string'
      ? [[prefix + key, value]]
      : flatten(value, `${prefix}${key}.`),
  );

const placeholders = (text: string) =>
  [...new Set(text.match(/{{?\s*\w+\s*}?}/g) ?? [])].sort();

const english = new Map(flatten(en));

// Names, and words that are spelled the same in that language.
const SAME_AS_ENGLISH = [
  'adminQuizSubmissions.performance',
  'adminQuizSubmissions.total',
  'battle.offline',
  'battle.questionOf',
  'categoriesMap.sports',
  'common.numPoints',
  'daily.questionsCount',
  'landing.androidButton',
  'landing.iosButton',
  'league.bronze',
  'league.gold',
  'my.hallOfFame',
  'purchase.altBilling.payWithGooglePlay',
  'purchase.toss.checkoutTitle',
  'referral.codeLabel',
  'submitQuiz.question',
];
const hasWords = (text: string) =>
  /[a-z]{4,}/i.test(text.replace(/{{?\s*\w+\s*}?}/g, ''));

describe.each(Object.entries({de, es, fr, ja, ko, th, tw, vi}))(
  '%s translation',
  (_locale, tree) => {
    const texts = new Map(flatten(tree));

    it('has exactly the English keys', () => {
      expect([...texts.keys()].sort()).toEqual([...english.keys()].sort());
    });

    it('keeps every placeholder', () => {
      for (const [key, text] of texts) {
        expect([key, placeholders(text)]).toEqual([
          key,
          placeholders(english.get(key) ?? ''),
        ]);
      }
    });

    it('leaves no text in English', () => {
      const untranslated = [...texts]
        .filter(
          ([key, text]) =>
            text === english.get(key) &&
            hasWords(text) &&
            !key.startsWith('settings.') &&
            !SAME_AS_ENGLISH.includes(key),
        )
        .map(([key]) => key);
      expect(untranslated).toEqual([]);
    });
  },
);

const readSources = (dir: string): string =>
  readdirSync(dir, {withFileTypes: true})
    .map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return readSources(path);
      return /\.tsx?$/.test(entry.name) ? readFileSync(path, 'utf8') : '';
    })
    .join('\n');

it('has no text that the app never shows', () => {
  const root = join(__dirname, '../../..');
  const sources = readSources(join(root, 'app')) + readSources(join(root, 'src'));
  const unused = [...english.keys()].filter(
    (key) =>
      // The greetings are picked by number.
      !/^home\.welcome\d+$/.test(key) &&
      !['"', "'", '`'].some((quote) => sources.includes(quote + key + quote)),
  );
  expect(unused).toEqual([]);
});
