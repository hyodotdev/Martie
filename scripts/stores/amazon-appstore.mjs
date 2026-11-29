#!/usr/bin/env node
// Ships the Fire OS APK through the Amazon Appstore App Submission API.
// https://developer.amazon.com/docs/app-submission-api/overview.html
//
//   node scripts/stores/amazon-appstore.mjs check
//   node scripts/stores/amazon-appstore.mjs plan
//   node scripts/stores/amazon-appstore.mjs probe
//   node scripts/stores/amazon-appstore.mjs upload --file app.apk --notes-file notes.txt [--submit | --discard]
//
// `check` proves the credentials work. `plan` reads the open (or previous)
// edit and prints what `upload` would change, writing nothing. `probe` shows
// what a new edit would hold (binaries, every device's targeting, listings):
// it creates an edit when none is open and deletes the one it created.
//
// `upload` replaces the binary in the edit. If Amazon refuses the replace
// (the live binary may be an app bundle from the Developer Console), it
// deletes the old binary and uploads the new one. Either way it carries the
// previous binary's device targeting over (amazon-targeting.mjs), sets each
// listing's release notes in its language (release-notes/<version>.json,
// falling back to --notes-file) and validates the edit. `--submit` commits
// the edit, which sends it to Amazon review. `--discard` is a rehearsal: it
// reports the validation result and deletes the edit it created. A failed
// run also deletes the edit it created, so a rerun starts clean.
//
// Reads AMAZON_CLIENT_ID and AMAZON_CLIENT_SECRET (the App Submission API
// security profile) and AMAZON_APP_ID (defaults to the package name). The API
// takes APKs only, not app bundles.
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';
import {parseArgs} from 'node:util';

import {carryTargeting, targetedDevices} from './amazon-targeting.mjs';
import {loadNotes, notesFor} from './release-notes.mjs';

const API = 'https://developer.amazon.com/api/appstore/v1';
const APP_ID = process.env.AMAZON_APP_ID || 'dev.hyo.martie';

const {positionals, values} = parseArgs({
  allowPositionals: true,
  options: {
    file: {type: 'string'},
    'notes-file': {type: 'string'},
    submit: {type: 'boolean', default: false},
    discard: {type: 'boolean', default: false},
  },
});
const command = positionals[0];

// Throws so that `finally` blocks still delete an edit this run created.
function fail(message) {
  throw new Error(message);
}

async function token() {
  const id = process.env.AMAZON_CLIENT_ID;
  const secret = process.env.AMAZON_CLIENT_SECRET;
  if (!id || !secret) {
    fail('AMAZON_CLIENT_ID and AMAZON_CLIENT_SECRET are required');
  }
  const response = await fetch('https://api.amazon.com/auth/o2/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: id,
      client_secret: secret,
      scope: 'appstore::apps:readwrite',
    }),
  });
  if (!response.ok) {
    fail(`Amazon token request failed: ${response.status}`);
  }
  return (await response.json()).access_token;
}

let auth;

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Returns {status, body, etag}. An empty 200 (no open edit) gives a null
// body. `soft` returns a refused call instead of failing on it.
async function call(
  method,
  path,
  {body, headers = {}, ok = [200], soft = false} = {},
) {
  const response = await fetch(`${API}/applications/${APP_ID}${path}`, {
    method,
    headers: {...auth, ...headers},
    body,
  });
  const text = await response.text();
  if (!ok.includes(response.status) && !soft) {
    const hint =
      response.status === 412
        ? ' (the app is in review or the ETag is stale; wait until it is live)'
        : '';
    fail(`${method} ${path} -> ${response.status}${hint}\n${text}`);
  }
  return {
    status: response.status,
    body: text ? parse(text) : null,
    etag: response.headers.get('etag'),
  };
}

const json = (value) => ({
  body: JSON.stringify(value),
  headers: {'Content-Type': 'application/json'},
});

async function openEdit({create}) {
  const active = await call('GET', '/edits');
  if (active.body?.id) {
    return {edit: active.body, created: false};
  }
  if (!create) {
    return {edit: null, created: false};
  }
  return {edit: (await call('POST', '/edits')).body, created: true};
}

async function describe(editId, {everyDevice = false} = {}) {
  const apks = (await call('GET', `/edits/${editId}/apks`)).body ?? [];
  for (const apk of apks) {
    const {body: targeting} = await call(
      'GET',
      `/edits/${editId}/apks/${apk.id}/targeting`,
    );
    const devices = targetedDevices(targeting);
    const statuses = {};
    for (const device of [
      ...(targeting.amazonDevices ?? []),
      ...(targeting.nonAmazonDevices ?? []),
    ]) {
      statuses[device.status] = (statuses[device.status] ?? 0) + 1;
    }
    console.log(`Device statuses: ${JSON.stringify(statuses)}`);
    if (everyDevice) {
      for (const [group, devices] of Object.entries(targeting)) {
        for (const device of Array.isArray(devices) ? devices : []) {
          console.log(
            `  ${group} ${device.status} ${device.id} ${device.name ?? ''}`,
          );
        }
      }
    }
    console.log(
      `Binary ${apk.name ?? apk.id}: versionCode ${apk.versionCode}, ` +
        `${devices.length} targeted devices: ${devices.join(', ')}`,
    );
  }
  const {body: listings} = await call('GET', `/edits/${editId}/listings`);
  console.log(`Listings: ${Object.keys(listings?.listings ?? {}).join(', ')}`);
  return apks;
}

async function deleteEdit(editId) {
  const {etag} = await call('GET', `/edits/${editId}`);
  await call('DELETE', `/edits/${editId}`, {
    headers: {'If-Match': etag},
    ok: [200, 204],
  });
  console.log(`Deleted edit ${editId}`);
}

async function probe() {
  const {edit, created} = await openEdit({create: true});
  console.log(
    `${created ? 'Created' : 'Open'} edit ${edit.id} (${edit.status})`,
  );
  try {
    const apks = await describe(edit.id, {everyDevice: true});
    if (apks.length === 0) {
      console.log(
        'The edit lists no APK: the live binary may be an app bundle, ' +
          'which the API does not show',
      );
    }
    // TEMPORARY diagnostic (reverted before merge): which writes does the
    // API accept on an edit whose binary is an app bundle?
    if (
      process.env.AMAZON_PROBE_WRITES === '1' &&
      created &&
      apks.length === 1
    ) {
      const show = (label, r) =>
        console.log(
          `${label} -> ${r.status} ${JSON.stringify(r.body)?.slice(0, 600)}`,
        );
      const base = `/edits/${edit.id}`;
      const target = `${base}/apks/${apks[0].id}/targeting`;
      const t = await call('GET', target);
      show(
        'PUT targeting (unchanged)',
        await call('PUT', target, {
          ...json(t.body),
          headers: {'Content-Type': 'application/json', 'If-Match': t.etag},
          soft: true,
        }),
      );
      const l = await call('GET', `${base}/listings/en-US`);
      console.log(
        `Listing keys: ${Object.keys(l.body ?? {}).join(', ')}; recentChanges ${JSON.stringify(l.body?.recentChanges)}`,
      );
      show(
        'PUT listing (unchanged)',
        await call('PUT', `${base}/listings/en-US`, {
          ...json(l.body),
          headers: {'Content-Type': 'application/json', 'If-Match': l.etag},
          soft: true,
        }),
      );
      show(
        'Validate (binary untouched)',
        await call('POST', `${base}/validate`, {soft: true}),
      );
      const one = await call('GET', `${base}/apks/${apks[0].id}`, {soft: true});
      show('GET binary', one);
      show(
        'DELETE binary',
        await call('DELETE', `${base}/apks/${apks[0].id}`, {
          headers: {'If-Match': one.etag},
          soft: true,
        }),
      );
      show(
        'Binaries after delete',
        await call('GET', `${base}/apks`, {soft: true}),
      );
      show(
        'Validate (no binary)',
        await call('POST', `${base}/validate`, {soft: true}),
      );
    }
  } finally {
    if (created) {
      await deleteEdit(edit.id);
    }
  }
}

// Puts the APK in place of the edit's one binary and returns the new one.
async function replaceBinary(editId, old, file) {
  const path = `/edits/${editId}/apks`;
  const headers = {
    'Content-Type': 'application/vnd.android.package-archive',
    fileName: basename(file),
  };
  const apk = readFileSync(file);
  const {etag} = await call('GET', `${path}/${old.id}`);
  const replaced = await call('PUT', `${path}/${old.id}/replace`, {
    body: apk,
    headers: {...headers, 'If-Match': etag},
    soft: true,
  });
  if (replaced.status === 412) {
    fail(
      `PUT ${path}/${old.id}/replace -> 412 (the app is in review or the ` +
        `ETag is stale; wait until it is live)\n${JSON.stringify(replaced.body)}`,
    );
  }
  if (replaced.status === 200) {
    console.log(`Replaced ${old.name ?? old.id} with ${basename(file)}`);
  } else {
    console.log(
      `Amazon refused to replace ${old.name ?? old.id} (${replaced.status}: ` +
        `${JSON.stringify(replaced.body)}); deleting it and uploading instead`,
    );
    const current = await call('GET', `${path}/${old.id}`);
    await call('DELETE', `${path}/${old.id}`, {
      headers: {'If-Match': current.etag},
      ok: [200, 204],
    });
    await call('POST', `${path}/upload`, {body: apk, headers});
    console.log(`Uploaded ${basename(file)}`);
  }
  const binaries = (await call('GET', path)).body ?? [];
  if (binaries.length !== 1) {
    fail(`Expected one binary after the upload, found ${binaries.length}`);
  }
  console.log(
    `Binary ${binaries[0].name ?? binaries[0].id}: versionCode ${binaries[0].versionCode}`,
  );
  return binaries[0];
}

async function upload() {
  if (!values.file || !values['notes-file']) {
    fail('upload needs --file and --notes-file');
  }
  if (!values.file.endsWith('.apk')) {
    fail('The App Submission API accepts APKs only');
  }
  if (values.submit && values.discard) {
    fail('--submit and --discard exclude each other');
  }
  const fallback = readFileSync(values['notes-file'], 'utf8');
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const notes = loadNotes(version);

  const {edit, created} = await openEdit({create: true});
  console.log(`${created ? 'Created' : 'Using open'} edit ${edit.id}`);
  if (values.discard && !created) {
    fail(
      'An edit is already open and a rehearsal would delete it; submit or ' +
        'delete that edit first',
    );
  }
  // An edit this run created does not outlive a failure or a rehearsal, so
  // the next run starts from the live version again.
  let keep = false;
  try {
    await fillEdit(edit.id, {fallback, notes});
    keep = !values.discard;
  } finally {
    if (created && !keep) {
      await deleteEdit(edit.id).catch((error) => {
        console.error(`Could not delete edit ${edit.id}: ${error.message}`);
      });
    }
  }
}

async function fillEdit(editId, {fallback, notes}) {
  const apks = await describe(editId);
  if (apks.length !== 1) {
    fail(
      `Expected one binary in the edit, found ${apks.length}; ` +
        'fix the edit in the Developer Console first',
    );
  }
  const old = apks[0];
  const {body: before} = await call(
    'GET',
    `/edits/${editId}/apks/${old.id}/targeting`,
  );
  const binary = await replaceBinary(editId, old, values.file);

  const target = `/edits/${editId}/apks/${binary.id}/targeting`;
  const {body: after, etag: targetEtag} = await call('GET', target);
  const carried = carryTargeting(before, after);
  if (carried.changed > 0) {
    await call('PUT', target, {
      ...json(after),
      headers: {'Content-Type': 'application/json', 'If-Match': targetEtag},
    });
    console.log(`Reset the targeting of ${carried.changed} devices`);
  }
  if (carried.dropped.length > 0) {
    console.log(`No longer compatible, dropped: ${carried.dropped.join(', ')}`);
  }
  if (carried.untargeted.length > 0) {
    console.log(
      `Compatible but new to this binary, left untargeted: ${carried.untargeted.join(', ')}`,
    );
  }
  const devices = targetedDevices((await call('GET', target)).body);
  if (devices.length === 0) {
    fail('The new binary targets no devices');
  }
  console.log(`Targets ${devices.length} devices: ${devices.join(', ')}`);

  const {body: listings} = await call('GET', `/edits/${editId}/listings`);
  for (const language of Object.keys(listings?.listings ?? {})) {
    const path = `/edits/${editId}/listings/${language}`;
    const {body: listing, etag} = await call('GET', path);
    await call('PUT', path, {
      ...json({...listing, recentChanges: notesFor(language, notes, fallback)}),
      headers: {'Content-Type': 'application/json', 'If-Match': etag},
    });
    console.log(`Release notes set for ${language}`);
  }

  const validation = await call('POST', `/edits/${editId}/validate`, {
    ok: [200, 403],
  });
  if (validation.status === 403) {
    const problems = `The edit does not validate:\n${JSON.stringify(validation.body)}`;
    if (!values.discard) {
      fail(problems);
    }
    console.log(problems);
  } else {
    console.log('The edit validates');
  }

  if (values.discard) {
    console.log('Rehearsal: nothing is kept');
    return;
  }
  if (!values.submit) {
    console.log(
      'Left the edit open. Review it in the Developer Console, then submit ' +
        'there or rerun with submit on.',
    );
    return;
  }
  const {etag: editEtag} = await call('GET', `/edits/${editId}`);
  await call('POST', `/edits/${editId}/commit`, {
    headers: {'If-Match': editEtag},
  });
  console.log('Committed the edit: it is now in Amazon review');
}

async function main() {
  auth = {Authorization: `Bearer ${await token()}`};
  switch (command) {
    case 'check': {
      const {edit} = await openEdit({create: false});
      console.log(
        edit
          ? `Amazon API access works; open edit ${edit.id} (${edit.status})`
          : 'Amazon API access works; no open edit',
      );
      break;
    }
    case 'plan': {
      const {edit} = await openEdit({create: false});
      const source = edit ?? (await call('GET', '/edits/previous')).body;
      if (!source?.id) {
        // Edits made in the Developer Console may not show up here; `upload`
        // then creates a new edit from the live version.
        console.log(
          `No open edit and no previous API edit (${JSON.stringify(source)}); ` +
            'upload will create a new edit',
        );
        break;
      }
      console.log(`${edit ? 'Open' : 'Previous'} edit ${source.id}`);
      await describe(source.id);
      break;
    }
    case 'probe':
      await probe();
      break;
    case 'upload':
      await upload();
      break;
    default:
      fail(
        'Usage: amazon-appstore.mjs check | plan | probe | upload --file x.apk --notes-file f [--submit | --discard]',
      );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
