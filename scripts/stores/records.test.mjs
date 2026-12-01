// bun run test:stores
// The release records are public: they hold outcomes in our own words, never
// the identifiers and links that belong in the private maintenance kit.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';

const ROOT = join(import.meta.dirname, '../..');

const FORBIDDEN = [
  ['an email address', /[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b/i],
  ['an Amazon id', /amzn1\./],
  ['a 24-hex build id', /\b[0-9a-f]{24}\b/i],
  [
    'a UUID',
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  ],
  ['a long numeric id', /\b\d{12,}\b/],
  [
    'a console link',
    /appstoreconnect\.apple\.com|play\.google\.com\/console|developer\.amazon\.com\/apps-and-games\/console|developers\.meta\.com\/[a-z]+\/manage|developer\.oculus\.com\/manage|codemagic\.io\/app/i,
  ],
];

export function findLeaks(text) {
  return FORBIDDEN.filter(([, pattern]) => pattern.test(text)).map(
    ([label]) => label,
  );
}

function records() {
  const dir = join(ROOT, 'docs/releases');
  return [
    join(ROOT, 'docs/STORES.md'),
    ...readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => join(dir, name)),
  ];
}

test('flags identifiers that belong in the private kit', () => {
  assert.deepEqual(findLeaks('Submitted build 86 as 2.9.0 (120).'), []);
  assert.deepEqual(findLeaks('see https://developer.amazon.com/docs/x'), []);
  assert.deepEqual(findLeaks('edit amzn1.devportal.apprelease.abc'), [
    'an Amazon id',
  ]);
  assert.deepEqual(findLeaks('Codemagic build 6b0cf5eb9491bc10497367c5'), [
    'a 24-hex build id',
  ]);
  assert.deepEqual(findLeaks('app 31705015229097839'), ['a long numeric id']);
  assert.deepEqual(findLeaks('mail someone@example.com'), ['an email address']);
  assert.deepEqual(findLeaks('built with eas-cli@23.0.0'), []);
  assert.deepEqual(
    findLeaks('https://play.google.com/console/u/0/developers/1/app'),
    ['a console link'],
  );
});

test('release records and store rules carry no private identifiers', () => {
  for (const file of records()) {
    assert.deepEqual(findLeaks(readFileSync(file, 'utf8')), [], file);
  }
});
