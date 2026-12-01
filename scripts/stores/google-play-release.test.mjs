// bun run test:stores
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

import {client, planRelease, run} from './google-play-release.mjs';

const notes = {
  en: 'Shared note naming Fire tablets',
  stores: {googlePlay: {en: 'Quiz fix', ko: '퀴즈 수정'}},
};
const internal = {
  track: 'internal',
  releases: [{name: '2.10.0', status: 'draft', versionCodes: ['122']}],
};
const live = {
  track: 'production',
  releases: [{name: '2.9.0', status: 'completed', versionCodes: ['120']}],
};
const base = {
  version: '2.10.0',
  versionCode: '122',
  rollout: 1,
  source: internal,
  production: live,
  languages: ['en-US', 'ko-KR', 'ja-JP'],
  notes,
  allowActive: false,
};

test('plans a full release with the Play-only notes', () => {
  const {problems, release} = planRelease(base);
  assert.deepEqual(problems, []);
  assert.deepEqual(release, {
    name: '2.10.0',
    versionCodes: ['122'],
    status: 'completed',
    releaseNotes: [
      {language: 'en-US', text: 'Quiz fix'},
      {language: 'ko-KR', text: '퀴즈 수정'},
      {language: 'ja-JP', text: 'Quiz fix'},
    ],
  });
});

test('plans a staged rollout for a fraction below 1', () => {
  const {release} = planRelease({...base, rollout: 0.2});
  assert.equal(release.status, 'inProgress');
  assert.equal(release.userFraction, 0.2);
});

test('refuses bad input and an active staged rollout', () => {
  const problems = (overrides) => planRelease({...base, ...overrides}).problems;
  assert.match(problems({rollout: 0})[0], /--rollout/);
  assert.match(problems({rollout: Number.NaN})[0], /--rollout/);
  assert.match(problems({rollout: 1.5})[0], /--rollout/);
  assert.match(problems({notes: null})[0], /release-notes\/2\.10\.0\.json/);
  assert.match(
    problems({versionCode: '999'})[0],
    /internal track holds no release with 999/,
  );
  assert.match(
    problems({
      production: {
        releases: [
          {name: '2.10.0', status: 'completed', versionCodes: ['122']},
        ],
      },
    })[0],
    /production already holds 122/,
  );
  const staged = {
    releases: [
      {
        name: '2.9.0',
        status: 'inProgress',
        userFraction: 0.1,
        versionCodes: ['120'],
      },
    ],
  };
  assert.match(problems({production: staged})[0], /inProgress staged rollout/);
  assert.deepEqual(problems({production: staged, allowActive: true}), []);
  assert.match(
    problems({
      production: {
        releases: [{name: '3.0.0', status: 'completed', versionCodes: ['130']}],
      },
    })[0],
    /code at or above 122 \(130\)/,
  );
  assert.match(
    problems({
      production: {
        releases: [
          ...live.releases,
          {name: '2.9.1', status: 'draft', versionCodes: ['121']},
        ],
      },
    })[0],
    /draft \(2\.9\.1\)/,
  );
  assert.match(problems({languages: []})[0], /no store listings/);
});

test('warns, without refusing, when the source release has another name', () => {
  const {problems, warnings} = planRelease({
    ...base,
    source: {
      track: 'internal',
      releases: [{name: '2.5.0', status: 'draft', versionCodes: ['122']}],
    },
  });
  assert.deepEqual(problems, []);
  assert.match(warnings[0], /named "2\.5\.0", not 2\.10\.0/);
});

// A stand-in for the Play publishing API that records every call.
function fakeApi({
  production = live,
  source = internal,
  failCommit = false,
  failDelete = false,
} = {}) {
  const calls = [];
  const bodies = {};
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (body) bodies[`${method} ${path}`] = body;
    if (method === 'POST' && path === '/edits') return {id: 'E'};
    if (failCommit && path === '/edits/E:commit') throw new Error('commit 500');
    if (failDelete && method === 'DELETE') throw new Error('delete 500');
    if (path === '/edits/E/tracks/internal') return source;
    if (path === '/edits/E/tracks/production' && method === 'GET')
      return production;
    if (path === '/edits/E/listings') {
      return {listings: [{language: 'en-US'}, {language: 'ko-KR'}]};
    }
    return null;
  };
  return {api, calls, bodies};
}

const args = {
  version: '2.10.0',
  versionCode: '122',
  rollout: 1,
  from: 'internal',
  allowActive: false,
  notes,
};

test('plan only deletes its edit and changes nothing', async () => {
  const {api, calls} = fakeApi();
  const lines = [];
  const result = await run({
    ...args,
    api,
    promote: false,
    log: (l) => lines.push(l),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(
    calls.filter((c) => !c.startsWith('GET')),
    ['POST /edits', 'DELETE /edits/E'],
  );
  assert.match(lines[0], /production 2\.10\.0 \[122\] completed 100%/);
});

test('promote replaces production with the release and commits', async () => {
  const {api, calls, bodies} = fakeApi();
  const result = await run({...args, api, promote: true, log: () => {}});
  assert.equal(result.ok, true);
  assert.deepEqual(
    calls.filter((c) => !c.startsWith('GET')),
    ['POST /edits', 'PUT /edits/E/tracks/production', 'POST /edits/E:commit'],
  );
  assert.deepEqual(
    bodies['PUT /edits/E/tracks/production'].releases.map(
      (r) => r.versionCodes,
    ),
    [['122']],
  );
});

test('a refused run deletes its edit and writes nothing', async () => {
  const {api, calls} = fakeApi({
    production: {
      releases: [{name: 'x', status: 'halted', versionCodes: ['121']}],
    },
  });
  const lines = [];
  const result = await run({
    ...args,
    api,
    promote: true,
    log: (l) => lines.push(l),
  });
  assert.equal(result.ok, false);
  assert.deepEqual(
    calls.filter((c) => !c.startsWith('GET')),
    ['POST /edits', 'DELETE /edits/E'],
  );
  assert.match(lines[0], /halted staged rollout/);
});

test('logs a staged rollout percentage without float noise', async () => {
  const {api} = fakeApi();
  const lines = [];
  await run({
    ...args,
    rollout: 0.07,
    api,
    promote: false,
    log: (l) => lines.push(l),
  });
  assert.match(lines[0], /inProgress 7%$/);
});

test('a failed commit keeps its error and still deletes the edit', async () => {
  const {api, calls} = fakeApi({failCommit: true});
  await assert.rejects(
    run({...args, api, promote: true, log: () => {}}),
    /commit 500/,
  );
  assert.equal(calls.at(-1), 'DELETE /edits/E');
});

test('a failed cleanup is logged and does not hide the first error', async () => {
  const {api} = fakeApi({failCommit: true, failDelete: true});
  const lines = [];
  await assert.rejects(
    run({...args, api, promote: true, log: (l) => lines.push(l)}),
    /commit 500/,
  );
  assert.match(lines.at(-1), /edit cleanup failed: delete 500/);
});

test('a malformed key file fails without echoing its contents', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'play-key-')), 'key.json');
  writeFileSync(file, '{"private_key": "SECRET-MATERIAL"');
  await assert.rejects(
    client({GOOGLE_PLAY_SERVICE_ACCOUNT_FILE: file}),
    (error) =>
      /not readable JSON/.test(error.message) &&
      !error.message.includes('SECRET'),
  );
});

test('needs the service account file', async () => {
  await assert.rejects(
    client({}),
    /GOOGLE_PLAY_SERVICE_ACCOUNT_FILE is required/,
  );
});
