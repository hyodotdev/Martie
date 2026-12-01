#!/usr/bin/env node
// Submits a Martie App Store version for App Review: creates the version (or
// reuses an editable one), attaches the processed build, sets What's New for
// every locale from release-notes/<version>.json (`stores.appStore` when it
// has one) and submits it.
//
//   node scripts/stores/app-store-submit.mjs --version 2.10.0 --build 87 \
//     [--release-type AFTER_APPROVAL|MANUAL] [--phased] [--submit]
//
// Without --submit it reads App Store Connect, prints the plan and writes
// nothing. It refuses while another version is waiting for or in review,
// when this version is already submitted or live, when the build is not
// processed, and when the build's export compliance is unanswered.
//
// Reads ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH (path to the team's .p8
// key, kept in the private maintenance kit). It never prints them.
import {Buffer} from 'node:buffer';
import {createPrivateKey, sign} from 'node:crypto';
import {readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {loadNotes, notesFor} from './release-notes.mjs';

export const APP_ID = '6740057833';
const ORIGIN = 'https://api.appstoreconnect.apple.com';

// A version in one of these states is with Apple or already out; nothing may
// be submitted next to it.
const IN_REVIEW = [
  'WAITING_FOR_REVIEW',
  'IN_REVIEW',
  'PENDING_APPLE_RELEASE',
  'PROCESSING_FOR_APP_STORE',
];
const SHIPPED = ['READY_FOR_SALE', 'PENDING_DEVELOPER_RELEASE'];
const EDITABLE = [
  'PREPARE_FOR_SUBMISSION',
  'DEVELOPER_REJECTED',
  'REJECTED',
  'METADATA_REJECTED',
  'INVALID_BINARY',
];
// Another version in any of these states blocks a submission: only one
// version can be in flight, and an approved one waiting for its manual
// release counts.
const OTHER_BLOCKING = [
  ...IN_REVIEW,
  ...EDITABLE,
  'PENDING_DEVELOPER_RELEASE',
  'READY_FOR_REVIEW',
  'ACCEPTED',
  'WAITING_FOR_EXPORT_COMPLIANCE',
  'PENDING_CONTRACT',
];

// Decides what a submission needs from what App Store Connect reports.
// `inDraft` says a reusable draft submission already holds this version (a
// run that stopped before its final submit), which App Store Connect reports
// as READY_FOR_REVIEW. Returns {problems, actions}; with problems the run
// must stop.
export function planSubmission({
  version,
  buildNumber,
  versions,
  builds,
  localizations,
  notes,
  releaseType,
  inDraft = false,
}) {
  const problems = [];
  const actions = [];
  const target = versions.find((v) => v.attributes.versionString === version);
  const state = target?.attributes.appStoreState;

  for (const other of versions) {
    const otherState = other.attributes.appStoreState;
    if (other !== target && OTHER_BLOCKING.includes(otherState)) {
      problems.push(
        `version ${other.attributes.versionString} is ${otherState}; finish, release or remove it first`,
      );
    }
  }
  if (target && IN_REVIEW.includes(state)) {
    problems.push(`version ${version} is already ${state}`);
  } else if (target && SHIPPED.includes(state)) {
    problems.push(`version ${version} is already ${state}`);
  } else if (
    target &&
    !EDITABLE.includes(state) &&
    !(inDraft && state === 'READY_FOR_REVIEW')
  ) {
    problems.push(
      `version ${version} is ${state}, which this script does not handle`,
    );
  }

  if (!notes) {
    problems.push(`release-notes/${version}.json is missing`);
  }

  if (builds.length !== 1) {
    problems.push(
      `expected one build ${buildNumber} for ${version}, found ${builds.length}`,
    );
  } else {
    const build = builds[0].attributes;
    if (build.processingState !== 'VALID') {
      problems.push(
        `build ${buildNumber} is ${build.processingState}, not VALID`,
      );
    }
    if (build.expired) {
      problems.push(`build ${buildNumber} has expired`);
    }
    if (build.usesNonExemptEncryption == null) {
      problems.push(
        `build ${buildNumber} has no export compliance answer; answer it in App Store Connect`,
      );
    }
  }

  if (problems.length > 0) {
    return {problems, actions};
  }

  if (!target) {
    actions.push({type: 'createVersion', releaseType});
  } else if (target.attributes.releaseType !== releaseType) {
    actions.push({type: 'setReleaseType', releaseType});
  }
  actions.push({type: 'attachBuild', buildId: builds[0].id});
  // A new version copies the previous version's locales; set each of them.
  for (const loc of localizations) {
    const whatsNew = notesFor(loc.attributes.locale, notes, '', 'appStore');
    if (loc.attributes.whatsNew !== whatsNew) {
      actions.push({
        type: 'setWhatsNew',
        locale: loc.attributes.locale,
        whatsNew,
      });
    }
  }
  actions.push({type: 'submit'});
  return {problems, actions};
}

function key(env) {
  const missing = ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_PATH'].filter(
    (name) => !env[name],
  );
  if (missing.length > 0) {
    throw new Error(`missing ${missing.join(', ')}`);
  }
  return createPrivateKey(readFileSync(env.ASC_KEY_PATH));
}

function token(env, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({alg: 'ES256', kid: env.ASC_KEY_ID, typ: 'JWT'})}.${encode({iss: env.ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1'})}`;
  const signature = sign('sha256', Buffer.from(input), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${input}.${signature}`;
}

export function client(env = process.env, fetcher = fetch) {
  const privateKey = key(env);
  return async (method, path, body) => {
    const response = await fetcher(`${ORIGIN}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token(env, privateKey)}`,
        Accept: 'application/json',
        ...(body ? {'Content-Type': 'application/json'} : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      // An HTML error page; the status below says what went wrong.
    }
    if (!response.ok) {
      const errors = (json.errors ?? [])
        .map((e) => `${e.code}: ${e.detail ?? e.title}`)
        .join(' | ');
      throw new Error(
        `${method} ${path.split('?')[0]} -> ${response.status} ${errors}`,
      );
    }
    return json;
  };
}

async function read(api, version, buildNumber) {
  const {data: versions} = await api(
    'GET',
    `/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20`,
  );
  const {data: builds} = await api(
    'GET',
    `/v1/builds?filter[app]=${APP_ID}&filter[preReleaseVersion.version]=${version}&filter[version]=${buildNumber}`,
  );
  const target = versions.find((v) => v.attributes.versionString === version);
  const localizations = target
    ? (
        await api(
          'GET',
          `/v1/appStoreVersions/${target.id}/appStoreVersionLocalizations`,
        )
      ).data
    : [];
  return {versions, builds, target, localizations};
}

async function hasPhasedRelease(api, versionId) {
  const {data} = await api(
    'GET',
    `/v1/appStoreVersions/${versionId}/appStoreVersionPhasedRelease`,
  );
  return Boolean(data);
}

// Open review submissions with the version ids their items hold.
async function openSubmissions(api) {
  const {data} = await api(
    'GET',
    `/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING,COMPLETING`,
  );
  const submissions = [];
  for (const submission of data) {
    const {data: items} = await api(
      'GET',
      `/v1/reviewSubmissions/${submission.id}/items?include=appStoreVersion`,
    );
    submissions.push({
      id: submission.id,
      state: submission.attributes.state,
      versionIds: items.map(
        (item) => item.relationships?.appStoreVersion?.data?.id ?? 'other',
      ),
    });
  }
  return submissions;
}

// Picks the submission to send. A draft (READY_FOR_REVIEW) or a rejected one
// (UNRESOLVED_ISSUES) is reused when it holds nothing but this version; any
// other open submission blocks the run.
export function chooseSubmission(submissions, versionId) {
  const problems = [];
  let reuse;
  for (const s of submissions) {
    const others = s.versionIds.filter((id) => id !== versionId);
    const reusable = ['READY_FOR_REVIEW', 'UNRESOLVED_ISSUES'].includes(
      s.state,
    );
    if (!reusable) {
      problems.push(`a review submission is already ${s.state}`);
    } else if (others.length > 0) {
      problems.push(
        `a ${s.state} review submission holds other items; finish or remove them in App Store Connect`,
      );
    } else if (s.state === 'UNRESOLVED_ISSUES' && s.versionIds.length === 0) {
      problems.push(
        'an UNRESOLVED_ISSUES review submission is open; resolve it first',
      );
    } else {
      reuse = {...s, hasVersion: s.versionIds.includes(versionId)};
    }
  }
  return {problems, reuse};
}

// Runs the plan. `log` receives every line; with `submit` false nothing is
// written.
export async function run({
  api,
  version,
  buildNumber,
  releaseType,
  phased,
  submit,
  notes,
  log,
}) {
  const state = await read(api, version, buildNumber);
  const chosen = chooseSubmission(await openSubmissions(api), state.target?.id);
  const {problems, actions} = planSubmission({
    version,
    buildNumber,
    releaseType,
    notes,
    versions: state.versions,
    builds: state.builds,
    localizations: state.localizations,
    inDraft: Boolean(chosen.reuse?.hasVersion),
  });
  problems.push(...chosen.problems);
  if (problems.length > 0) {
    for (const problem of problems) log(`refused: ${problem}`);
    return {ok: false, problems};
  }

  log(`plan for App Store ${version} (build ${buildNumber}):`);
  for (const action of actions) {
    log(
      `  ${action.type}${action.locale ? ` ${action.locale}: ${action.whatsNew}` : ''}${action.releaseType ? ` ${action.releaseType}` : ''}`,
    );
    if (action.type === 'createVersion') {
      log(
        `    then What's New on each locale it copies, in English: ${notesFor('en', notes, '', 'appStore')}`,
      );
    }
  }
  if (phased) log('  phased release over 7 days');
  if (!submit) {
    log('plan only: rerun with --submit to apply it and submit for review');
    return {ok: true, actions};
  }

  let versionId = state.target?.id;
  for (const action of actions) {
    if (action.type === 'createVersion') {
      const {data} = await api('POST', '/v1/appStoreVersions', {
        data: {
          type: 'appStoreVersions',
          attributes: {platform: 'IOS', versionString: version, releaseType},
          relationships: {app: {data: {type: 'apps', id: APP_ID}}},
        },
      });
      versionId = data.id;
      log(`created version ${version}`);
      // The new version copied the previous locales; set What's New on them.
      const {data: locs} = await api(
        'GET',
        `/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations`,
      );
      for (const loc of locs) {
        const whatsNew = notesFor(loc.attributes.locale, notes, '', 'appStore');
        await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, {
          data: {
            type: 'appStoreVersionLocalizations',
            id: loc.id,
            attributes: {whatsNew},
          },
        });
        log(`What's New set for ${loc.attributes.locale}`);
      }
    } else if (action.type === 'setReleaseType') {
      await api('PATCH', `/v1/appStoreVersions/${versionId}`, {
        data: {
          type: 'appStoreVersions',
          id: versionId,
          attributes: {releaseType},
        },
      });
      log(`release type set to ${releaseType}`);
    } else if (action.type === 'attachBuild') {
      await api(
        'PATCH',
        `/v1/appStoreVersions/${versionId}/relationships/build`,
        {
          data: {type: 'builds', id: action.buildId},
        },
      );
      log(`attached build ${buildNumber}`);
    } else if (action.type === 'setWhatsNew') {
      const loc = state.localizations.find(
        (l) => l.attributes.locale === action.locale,
      );
      await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, {
        data: {
          type: 'appStoreVersionLocalizations',
          id: loc.id,
          attributes: {whatsNew: action.whatsNew},
        },
      });
      log(`What's New set for ${action.locale}`);
    }
  }

  if (phased && !(await hasPhasedRelease(api, versionId))) {
    await api('POST', '/v1/appStoreVersionPhasedReleases', {
      data: {
        type: 'appStoreVersionPhasedReleases',
        attributes: {phasedReleaseState: 'INACTIVE'},
        relationships: {
          appStoreVersion: {data: {type: 'appStoreVersions', id: versionId}},
        },
      },
    });
    log('phased release set (starts when the version is released)');
  }

  let submission = chosen.reuse;
  if (!submission) {
    ({data: submission} = await api('POST', '/v1/reviewSubmissions', {
      data: {
        type: 'reviewSubmissions',
        attributes: {platform: 'IOS'},
        relationships: {app: {data: {type: 'apps', id: APP_ID}}},
      },
    }));
  }
  // A rerun after a failed submit finds this version already in the item list.
  if (!submission.hasVersion) {
    await api('POST', '/v1/reviewSubmissionItems', {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: {
            data: {type: 'reviewSubmissions', id: submission.id},
          },
          appStoreVersion: {data: {type: 'appStoreVersions', id: versionId}},
        },
      },
    });
  }
  const {data: sent} = await api(
    'PATCH',
    `/v1/reviewSubmissions/${submission.id}`,
    {
      data: {
        type: 'reviewSubmissions',
        id: submission.id,
        attributes: {submitted: true},
      },
    },
  );
  log(`submitted ${version} for review: ${sent.attributes.state}`);
  return {ok: true, actions};
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  const {values} = parseArgs({
    options: {
      version: {type: 'string'},
      build: {type: 'string'},
      'release-type': {type: 'string', default: 'AFTER_APPROVAL'},
      phased: {type: 'boolean', default: false},
      submit: {type: 'boolean', default: false},
    },
  });
  try {
    if (
      !/^\d+\.\d+\.\d+$/.test(values.version ?? '') ||
      !/^\d+$/.test(values.build ?? '')
    ) {
      throw new Error(
        'Usage: app-store-submit.mjs --version X.Y.Z --build N [--release-type AFTER_APPROVAL|MANUAL] [--phased] [--submit]',
      );
    }
    if (!['AFTER_APPROVAL', 'MANUAL'].includes(values['release-type'])) {
      throw new Error('--release-type must be AFTER_APPROVAL or MANUAL');
    }
    const result = await run({
      api: client(),
      version: values.version,
      buildNumber: values.build,
      releaseType: values['release-type'],
      phased: values.phased,
      submit: values.submit,
      notes: loadNotes(values.version),
      log: (line) => console.log(line),
    });
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
