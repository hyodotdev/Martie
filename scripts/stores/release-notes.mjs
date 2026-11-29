#!/usr/bin/env node
// Localized store release notes from release-notes/<version>.json, which maps
// the app's language codes (assets/langs: en, ko, ja, de, es, fr, th, tw, vi)
// to the text for that version. Store locales map onto them: `ko-KR` -> ko,
// `zh-TW` / `zh-Hant` -> tw. A locale with no text falls back to en, then to
// the fallback text (the tag message).
//
// An optional `stores` object holds store-specific notes, keyed by store
// (appStore, googlePlay, amazon, horizon), each a language map with en: for a
// fix that only some stores ship, or wording a store's metadata rules
// forbid elsewhere (App Store metadata may not name other platforms). A
// store with its own section takes only that section's languages, falling
// back to its en.
//
//   node scripts/stores/release-notes.mjs text <locale> [--store s] [--fallback-file f]
//   node scripts/stores/release-notes.mjs asc-changes
//
// `text` prints the notes for one store locale. `asc-changes` prints a change
// file for the maintenance kit's `asc prepare` that sets What's New on every
// App Store locale of this version.
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const APP_LANGUAGES = [
  'en',
  'ko',
  'ja',
  'de',
  'es',
  'fr',
  'th',
  'tw',
  'vi',
];
// App Store Connect caps What's New at 4000 characters, Google Play at 500.
export const MAX_LENGTH = 500;

export function appLanguage(locale) {
  const normalized = locale.replace('_', '-').toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(normalized)) {
    return 'tw';
  }
  return normalized.split('-')[0];
}

export const STORES = ['appStore', 'googlePlay', 'amazon', 'horizon'];

function validateLanguages(notes, prefix = '') {
  const problems = [];
  if (typeof notes?.en !== 'string' || !notes.en.trim()) {
    problems.push(`${prefix}en is required`);
  }
  for (const [language, text] of Object.entries(notes ?? {})) {
    if (!prefix && language === 'stores') {
      continue;
    }
    if (!APP_LANGUAGES.includes(language)) {
      problems.push(`unknown language ${prefix}${language}`);
    } else if (typeof text !== 'string' || !text.trim()) {
      problems.push(`${prefix}${language} is empty`);
    } else if (text.trim().length > MAX_LENGTH) {
      problems.push(`${prefix}${language} is over ${MAX_LENGTH} characters`);
    }
  }
  return problems;
}

export function validateNotes(notes) {
  const problems = validateLanguages(notes);
  for (const [store, section] of Object.entries(notes?.stores ?? {})) {
    if (!STORES.includes(store)) {
      problems.push(`unknown store ${store}`);
    } else {
      problems.push(...validateLanguages(section, `stores.${store}.`));
    }
  }
  return problems;
}

export function notesFor(locale, notes, fallback = '', store) {
  const source = notes?.stores?.[store] ?? notes;
  const text = source?.[appLanguage(locale)] ?? source?.en ?? fallback;
  return text.trim();
}

export function loadNotes(version, root = ROOT) {
  const file = join(root, 'release-notes', `${version}.json`);
  if (!existsSync(file)) {
    return null;
  }
  const notes = JSON.parse(readFileSync(file, 'utf8'));
  const problems = validateNotes(notes);
  if (problems.length > 0) {
    throw new Error(`${file}: ${problems.join('; ')}`);
  }
  return notes;
}

const APP_STORE_LOCALES = ['en-US', 'ko', 'ja'];

export function ascChanges(version, notes) {
  return {
    schema: 1,
    app: {id: '6740057833', bundleId: 'dev.hyo.martie'},
    operations: APP_STORE_LOCALES.map((locale) => ({
      key: `whats-new-${locale.toLowerCase()}`,
      kind: 'version-localization',
      version,
      platform: 'IOS',
      locale,
      attributes: {whatsNew: notesFor(locale, notes, '', 'appStore')},
    })),
  };
}

function appVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
}

// Run as a script (not imported): compare real paths, so a symlinked
// checkout cannot turn the command into a silent no-op.
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
      'fallback-file': {type: 'string'},
      store: {type: 'string'},
    },
  });
  const version = appVersion();
  const notes = loadNotes(version);
  const fallback = values['fallback-file']
    ? readFileSync(values['fallback-file'], 'utf8')
    : '';
  if (positionals[0] === 'text' && positionals[1]) {
    if (values.store && !STORES.includes(values.store)) {
      console.error(
        `Unknown store ${values.store}; one of ${STORES.join(', ')}`,
      );
      process.exit(1);
    }
    console.log(notesFor(positionals[1], notes, fallback, values.store));
  } else if (positionals[0] === 'asc-changes') {
    if (!notes) {
      console.error(`release-notes/${version}.json is missing`);
      process.exit(1);
    }
    console.log(JSON.stringify(ascChanges(version, notes), null, 2));
  } else {
    console.error(
      'Usage: release-notes.mjs text <locale> [--store s] [--fallback-file f] | asc-changes',
    );
    process.exit(1);
  }
}
