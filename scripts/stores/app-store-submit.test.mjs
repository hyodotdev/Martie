// bun run test:stores
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {Buffer} from 'node:buffer';
import {generateKeyPairSync, verify} from 'node:crypto';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {
  chooseSubmission,
  client,
  planSubmission,
  run,
} from './app-store-submit.mjs';

const notes = {
  en: 'Shared note naming Fire tablets',
  stores: {appStore: {en: 'Quiz fix', ko: '퀴즈 수정'}},
};
const version = (versionString, appStoreState, extra = {}) => ({
  id: `v-${versionString}`,
  attributes: {
    versionString,
    appStoreState,
    releaseType: 'AFTER_APPROVAL',
    ...extra,
  },
});
const build = (attributes = {}) => ({
  id: 'b-87',
  attributes: {
    processingState: 'VALID',
    expired: false,
    usesNonExemptEncryption: false,
    ...attributes,
  },
});
const loc = (locale, whatsNew = 'old') => ({
  id: `l-${locale}`,
  attributes: {locale, whatsNew},
});
const base = {
  version: '2.10.0',
  buildNumber: '87',
  releaseType: 'AFTER_APPROVAL',
  notes,
  versions: [version('2.9.0', 'READY_FOR_SALE')],
  builds: [build()],
  localizations: [],
};

test('plans a new version: create, attach, submit', () => {
  const {problems, actions} = planSubmission(base);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    actions.map((a) => a.type),
    ['createVersion', 'attachBuild', 'submit'],
  );
});

test('reuses an editable version and sets App Store-only notes', () => {
  const {actions} = planSubmission({
    ...base,
    versions: [...base.versions, version('2.10.0', 'PREPARE_FOR_SUBMISSION')],
    localizations: [loc('en-US'), loc('ko'), loc('ja', 'Quiz fix')],
  });
  assert.deepEqual(
    actions.map((a) => [a.type, a.locale, a.whatsNew]),
    [
      ['attachBuild', undefined, undefined],
      ['setWhatsNew', 'en-US', 'Quiz fix'],
      ['setWhatsNew', 'ko', '퀴즈 수정'],
      ['submit', undefined, undefined],
    ],
  );
});

test('refuses while anything is with Apple or the inputs are not ready', () => {
  const problems = (overrides) =>
    planSubmission({...base, ...overrides}).problems;
  assert.match(
    problems({versions: [version('2.9.1', 'WAITING_FOR_REVIEW')]})[0],
    /2\.9\.1 is WAITING_FOR_REVIEW/,
  );
  assert.match(
    problems({versions: [version('2.10.0', 'IN_REVIEW')]})[0],
    /already IN_REVIEW/,
  );
  assert.match(
    problems({versions: [version('2.10.0', 'READY_FOR_SALE')]})[0],
    /already READY_FOR_SALE/,
  );
  assert.match(
    problems({versions: [version('2.9.1', 'PENDING_DEVELOPER_RELEASE')]})[0],
    /2\.9\.1 is PENDING_DEVELOPER_RELEASE/,
  );
  assert.match(
    problems({versions: [version('2.9.5', 'PREPARE_FOR_SUBMISSION')]})[0],
    /2\.9\.5 is PREPARE_FOR_SUBMISSION/,
  );
  assert.match(problems({builds: [build({expired: true})]})[0], /expired/);
  assert.match(problems({builds: []})[0], /found 0/);
  assert.match(
    problems({builds: [build({processingState: 'PROCESSING'})]})[0],
    /PROCESSING, not VALID/,
  );
  assert.match(
    problems({builds: [build({usesNonExemptEncryption: null})]})[0],
    /export compliance/,
  );
  assert.match(problems({notes: null})[0], /release-notes\/2\.10\.0\.json/);
});

// A stand-in for App Store Connect that records every call.
function fakeApi({
  versions,
  builds,
  locs = [],
  submissions = [],
  items = {},
  phasedRelease = null,
}) {
  const calls = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path.split('?')[0]}`);
    if (method === 'GET' && path.includes('/appStoreVersions?'))
      return {data: versions};
    if (method === 'GET' && path.startsWith('/v1/builds'))
      return {data: builds};
    if (method === 'GET' && path.endsWith('/appStoreVersionLocalizations'))
      return {data: locs};
    if (method === 'GET' && path.endsWith('/appStoreVersionPhasedRelease'))
      return {data: phasedRelease};
    if (method === 'GET' && path.includes('/items')) {
      const id = path.split('/')[3];
      return {
        data: (items[id] ?? []).map((versionId) => ({
          relationships: {appStoreVersion: {data: {id: versionId}}},
        })),
      };
    }
    if (method === 'GET' && path.startsWith('/v1/reviewSubmissions'))
      return {data: submissions};
    if (method === 'POST' && path === '/v1/appStoreVersions')
      return {data: {id: 'v-new'}};
    if (method === 'POST' && path === '/v1/reviewSubmissions')
      return {data: {id: 'rs-new'}};
    if (method === 'PATCH' && path.startsWith('/v1/reviewSubmissions/')) {
      return {
        data: {attributes: {state: 'WAITING_FOR_REVIEW'}, id: body.data.id},
      };
    }
    return {data: {}};
  };
  return {api, calls};
}
const writes = (calls) => calls.filter((c) => !c.startsWith('GET'));
const submission = (id, state) => ({id, attributes: {state}});

const args = {
  version: '2.10.0',
  buildNumber: '87',
  releaseType: 'AFTER_APPROVAL',
  phased: false,
  notes,
};

test('plan only writes nothing', async () => {
  const {api, calls} = fakeApi({versions: base.versions, builds: [build()]});
  const lines = [];
  const result = await run({
    ...args,
    api,
    submit: false,
    log: (l) => lines.push(l),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(writes(calls), []);
  assert.match(lines.at(-1), /rerun with --submit/);
});

test('submit creates the version, sets notes, attaches and submits in order', async () => {
  const {api, calls} = fakeApi({
    versions: base.versions,
    builds: [build()],
    locs: [loc('en-US'), loc('ja')],
  });
  const result = await run({...args, api, submit: true, log: () => {}});
  assert.equal(result.ok, true);
  assert.deepEqual(writes(calls), [
    'POST /v1/appStoreVersions',
    'PATCH /v1/appStoreVersionLocalizations/l-en-US',
    'PATCH /v1/appStoreVersionLocalizations/l-ja',
    'PATCH /v1/appStoreVersions/v-new/relationships/build',
    'POST /v1/reviewSubmissions',
    'POST /v1/reviewSubmissionItems',
    'PATCH /v1/reviewSubmissions/rs-new',
  ]);
});

test('an existing version gets its release type, phased release and submission', async () => {
  const existing = version('2.10.0', 'PREPARE_FOR_SUBMISSION', {
    releaseType: 'MANUAL',
  });
  const fresh = fakeApi({versions: [existing], builds: [build()]});
  await run({
    ...args,
    api: fresh.api,
    phased: true,
    submit: true,
    log: () => {},
  });
  assert.deepEqual(writes(fresh.calls), [
    'PATCH /v1/appStoreVersions/v-2.10.0',
    'PATCH /v1/appStoreVersions/v-2.10.0/relationships/build',
    'POST /v1/appStoreVersionPhasedReleases',
    'POST /v1/reviewSubmissions',
    'POST /v1/reviewSubmissionItems',
    'PATCH /v1/reviewSubmissions/rs-new',
  ]);

  const phasedAlready = fakeApi({
    versions: [existing],
    builds: [build()],
    phasedRelease: {id: 'p'},
  });
  await run({
    ...args,
    api: phasedAlready.api,
    phased: true,
    submit: true,
    log: () => {},
  });
  assert.ok(
    !phasedAlready.calls.includes('POST /v1/appStoreVersionPhasedReleases'),
  );
});

test('reuses a draft or rejected submission that holds only this version', async () => {
  const rejected = version('2.10.0', 'REJECTED');
  const reused = fakeApi({
    versions: [rejected],
    builds: [build()],
    submissions: [submission('rs-old', 'UNRESOLVED_ISSUES')],
    items: {'rs-old': ['v-2.10.0']},
  });
  const result = await run({
    ...args,
    api: reused.api,
    submit: true,
    log: () => {},
  });
  assert.equal(result.ok, true);
  assert.deepEqual(writes(reused.calls), [
    'PATCH /v1/appStoreVersions/v-2.10.0/relationships/build',
    'PATCH /v1/reviewSubmissions/rs-old',
  ]);

  const draft = fakeApi({
    versions: base.versions,
    builds: [build()],
    submissions: [submission('rs-draft', 'READY_FOR_REVIEW')],
  });
  await run({...args, api: draft.api, submit: true, log: () => {}});
  assert.ok(!draft.calls.includes('POST /v1/reviewSubmissions'));
  assert.ok(draft.calls.includes('POST /v1/reviewSubmissionItems'));
});

test('a rerun finishes a draft that already holds this version', async () => {
  const added = version('2.10.0', 'READY_FOR_REVIEW');
  const rerun = fakeApi({
    versions: [version('2.9.0', 'READY_FOR_SALE'), added],
    builds: [build()],
    submissions: [submission('rs-draft', 'READY_FOR_REVIEW')],
    items: {'rs-draft': ['v-2.10.0']},
  });
  const result = await run({
    ...args,
    api: rerun.api,
    submit: true,
    log: () => {},
  });
  assert.equal(result.ok, true);
  assert.deepEqual(writes(rerun.calls), [
    'PATCH /v1/appStoreVersions/v-2.10.0/relationships/build',
    'PATCH /v1/reviewSubmissions/rs-draft',
  ]);

  // Without a draft holding it, READY_FOR_REVIEW is still refused.
  const lines = [];
  const alone = fakeApi({versions: [added], builds: [build()]});
  const refused = await run({
    ...args,
    api: alone.api,
    submit: true,
    log: (l) => lines.push(l),
  });
  assert.equal(refused.ok, false);
  assert.match(lines.join('\n'), /READY_FOR_REVIEW, which this script/);
});

test('refuses busy submissions and drafts holding other items', async () => {
  for (const [submissions, items, pattern] of [
    [
      [submission('rs', 'WAITING_FOR_REVIEW')],
      {},
      /already WAITING_FOR_REVIEW/,
    ],
    [[submission('rs', 'CANCELING')], {}, /already CANCELING/],
    [
      [submission('rs', 'READY_FOR_REVIEW')],
      {rs: ['iap-1']},
      /holds other items/,
    ],
  ]) {
    const fake = fakeApi({
      versions: base.versions,
      builds: [build()],
      submissions,
      items,
    });
    const lines = [];
    const result = await run({
      ...args,
      api: fake.api,
      submit: true,
      log: (l) => lines.push(l),
    });
    assert.equal(result.ok, false);
    assert.deepEqual(writes(fake.calls), []);
    assert.match(lines.join('\n'), pattern);
  }
  assert.match(
    chooseSubmission(
      [{id: 'rs', state: 'UNRESOLVED_ISSUES', versionIds: []}],
      'v',
    ).problems[0],
    /resolve it first/,
  );
});

test('signs an ES256 token Apple accepts and never needs the key in argv', async () => {
  assert.throws(
    () => client({}),
    /missing ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH/,
  );
  const {privateKey, publicKey} = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const dir = mkdtempSync(join(tmpdir(), 'asc-'));
  const keyPath = join(dir, 'AuthKey.p8');
  writeFileSync(keyPath, privateKey.export({type: 'pkcs8', format: 'pem'}));
  let auth;
  const api = client(
    {ASC_KEY_ID: 'ABCDEFGHIJ', ASC_ISSUER_ID: 'issuer', ASC_KEY_PATH: keyPath},
    async (url, init) => {
      auth = init.headers.Authorization;
      return new Response('{"data":[]}', {status: 200});
    },
  );
  await api('GET', '/v1/apps');
  const [header, claims, signature] = auth.replace('Bearer ', '').split('.');
  const decode = (part) =>
    JSON.parse(Buffer.from(part, 'base64url').toString());
  assert.deepEqual(decode(header), {
    alg: 'ES256',
    kid: 'ABCDEFGHIJ',
    typ: 'JWT',
  });
  const payload = decode(claims);
  assert.equal(payload.aud, 'appstoreconnect-v1');
  assert.ok(payload.exp - payload.iat <= 1200);
  assert.ok(
    verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      {key: publicKey, dsaEncoding: 'ieee-p1363'},
      Buffer.from(signature, 'base64url'),
    ),
  );
});

test('reports the status when Apple answers with an HTML error page', async () => {
  const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const dir = mkdtempSync(join(tmpdir(), 'asc-'));
  const keyPath = join(dir, 'AuthKey.p8');
  writeFileSync(keyPath, privateKey.export({type: 'pkcs8', format: 'pem'}));
  const api = client(
    {ASC_KEY_ID: 'ABCDEFGHIJ', ASC_ISSUER_ID: 'issuer', ASC_KEY_PATH: keyPath},
    async () => new Response('<html>Bad Gateway</html>', {status: 502}),
  );
  await assert.rejects(api('GET', '/v1/apps'), /GET \/v1\/apps -> 502/);
});
