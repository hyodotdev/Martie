#!/usr/bin/env node
// Moves a Martie build from a Google Play test track (the internal draft that
// android-production uploads) to production with the localized release notes
// from release-notes/<version>.json (`stores.googlePlay` when it has one).
//
//   node scripts/stores/google-play-release.mjs --version 2.10.0 \
//     --version-code 122 --rollout 1 [--from internal] [--allow-active] [--promote]
//
// Without --promote it reads Play, prints the plan and deletes its edit.
// --rollout has no default: 1 releases to everyone, a fraction below 1 starts
// a staged rollout. It refuses when production already has a staged rollout
// in progress or halted (unless --allow-active, which replaces it), when
// production already holds the code or a higher one, when production holds a
// draft the promotion would drop, or when the source track lacks the code.
// Committing the edit sends the release to Google's review. The publishing
// API cannot tell that a previous release is still in review: check the
// public listing first (see docs/STORES.md).
//
// Reads the service account key file from GOOGLE_PLAY_SERVICE_ACCOUNT_FILE and
// never prints it.
import {Buffer} from 'node:buffer';
import {createSign} from 'node:crypto';
import {readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {loadNotes, notesFor} from './release-notes.mjs';

const PACKAGE = 'dev.hyo.martie';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;

// Decides the production release from what Play reports. Returns
// {problems, release}; with problems the run must stop.
export function planRelease({
  version,
  versionCode,
  rollout,
  source,
  production,
  languages,
  notes,
  allowActive,
}) {
  const problems = [];
  if (!(rollout > 0 && rollout <= 1)) {
    problems.push('--rollout must be above 0 and at most 1');
  }
  if (!notes) {
    problems.push(`release-notes/${version}.json is missing`);
  }
  const warnings = [];
  const from = source.releases?.find((r) =>
    r.versionCodes?.includes(versionCode),
  );
  if (!from) {
    problems.push(
      `the ${source.track} track holds no release with ${versionCode}`,
    );
  } else if (!String(from.name ?? '').includes(version)) {
    // eas submit names internal releases unreliably (2.9.0's draft was
    // called "2.5.0"), so a mismatch is reported, not refused.
    warnings.push(
      `the ${source.track} release holding ${versionCode} is named "${from.name}", not ${version}; check the build before promoting`,
    );
  }
  const productionCodes = (production.releases ?? []).flatMap(
    (r) => r.versionCodes ?? [],
  );
  if (productionCodes.includes(versionCode)) {
    problems.push(`production already holds ${versionCode}`);
  } else if (
    productionCodes.some((code) => Number(code) >= Number(versionCode))
  ) {
    problems.push(
      `production already has a code at or above ${versionCode} (${productionCodes.join(', ')})`,
    );
  }
  const drafts = (production.releases ?? []).filter(
    (r) => r.status === 'draft',
  );
  if (drafts.length > 0) {
    problems.push(
      `production holds a draft (${drafts[0].name}) that promoting would drop; remove or ship it first`,
    );
  }
  if (languages.length === 0) {
    problems.push('Play returned no store listings to write release notes for');
  }
  const active = production.releases?.filter((r) =>
    ['inProgress', 'halted'].includes(r.status),
  );
  if (active?.length > 0 && !allowActive) {
    problems.push(
      `production has a ${active[0].status} staged rollout (${active[0].name}); finish or halt it, or pass --allow-active`,
    );
  }
  if (problems.length > 0) {
    return {problems, warnings};
  }
  const release = {
    name: version,
    versionCodes: [versionCode],
    status: rollout === 1 ? 'completed' : 'inProgress',
    ...(rollout === 1 ? {} : {userFraction: rollout}),
    releaseNotes: languages.map((language) => ({
      language,
      text: notesFor(language, notes, '', 'googlePlay'),
    })),
  };
  return {problems, warnings, release};
}

async function token(file, fetcher) {
  let key;
  try {
    key = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // The parse error can quote the file, so its message is never shown.
    throw new Error('the service account file is not readable JSON');
  }
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({alg: 'RS256', typ: 'JWT'})}.${encode({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign('RSA-SHA256')
    .update(unsigned)
    .sign(key.private_key, 'base64url');
  const response = await fetcher('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google token request failed: ${response.status}`);
  }
  return (await response.json()).access_token;
}

export async function client(env = process.env, fetcher = fetch) {
  const file = env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  if (!file) {
    throw new Error('GOOGLE_PLAY_SERVICE_ACCOUNT_FILE is required');
  }
  const accessToken = await token(file, fetcher);
  return async (method, path, body) => {
    const response = await fetcher(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(
        `${method} ${path} -> ${response.status} ${text.slice(0, 300)}`,
      );
    }
    return text ? JSON.parse(text) : null;
  };
}

// Runs the plan in one Play edit. `log` receives every line; without
// `promote` the edit is deleted and nothing changes.
export async function run({
  api,
  version,
  versionCode,
  rollout,
  from,
  allowActive,
  promote,
  notes,
  log,
}) {
  const edit = await api('POST', '/edits');
  let committed = false;
  try {
    const source = await api('GET', `/edits/${edit.id}/tracks/${from}`);
    const production = await api('GET', `/edits/${edit.id}/tracks/production`);
    const {listings = []} = await api('GET', `/edits/${edit.id}/listings`);
    const {problems, warnings, release} = planRelease({
      version,
      versionCode,
      rollout,
      source,
      production,
      languages: listings.map((l) => l.language),
      notes,
      allowActive,
    });
    for (const warning of warnings) log(`warning: ${warning}`);
    if (problems.length > 0) {
      for (const problem of problems) log(`refused: ${problem}`);
      return {ok: false, problems};
    }
    log(
      `plan: production ${release.name} [${versionCode}] ${release.status}` +
        (release.userFraction
          ? ` ${Math.round(release.userFraction * 1000) / 10}%`
          : ' 100%'),
    );
    for (const note of release.releaseNotes) {
      log(`  ${note.language}: ${note.text}`);
    }
    if (!promote) {
      log('plan only: rerun with --promote to send it to review');
      return {ok: true, release};
    }
    await api('PUT', `/edits/${edit.id}/tracks/production`, {
      track: 'production',
      // The new release replaces whatever production lists, including a
      // staged rollout that --allow-active let through.
      releases: [release],
    });
    await api('POST', `/edits/${edit.id}:commit`);
    committed = true;
    log(`committed: production ${version} [${versionCode}] sent to review`);
    return {ok: true, release};
  } finally {
    if (!committed) {
      // A failed cleanup must not hide the error that stopped the run; an
      // abandoned edit expires on its own.
      await api('DELETE', `/edits/${edit.id}`).catch((error) =>
        log(`edit cleanup failed: ${error.message}`),
      );
    }
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  const {values} = parseArgs({
    options: {
      version: {type: 'string'},
      'version-code': {type: 'string'},
      rollout: {type: 'string'},
      from: {type: 'string', default: 'internal'},
      'allow-active': {type: 'boolean', default: false},
      promote: {type: 'boolean', default: false},
    },
  });
  try {
    if (
      !/^\d+\.\d+\.\d+$/.test(values.version ?? '') ||
      !/^\d+$/.test(values['version-code'] ?? '') ||
      values.rollout === undefined
    ) {
      throw new Error(
        'Usage: google-play-release.mjs --version X.Y.Z --version-code N --rollout <0-1> [--from internal] [--allow-active] [--promote]',
      );
    }
    const result = await run({
      api: await client(),
      version: values.version,
      versionCode: values['version-code'],
      rollout: Number(values.rollout),
      from: values.from,
      allowActive: values['allow-active'],
      promote: values.promote,
      notes: loadNotes(values.version),
      log: (line) => console.log(line),
    });
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
