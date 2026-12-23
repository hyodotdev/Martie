import type {ExpoConfig} from '@expo/config';

// Meta rejects Horizon builds that request READ_PHONE_STATE. Horizon SDK
// manifests without a targetSdkVersion make the manifest merger imply it, so
// the Horizon config has to block it explicitly.
function loadConfig(env: Record<string, string>): ExpoConfig {
  const saved = {...process.env};
  Object.assign(process.env, env);
  try {
    let config: ExpoConfig | undefined;
    jest.isolateModules(() => {
      const {default: build} =
        jest.requireActual<typeof import('../app.config')>('../app.config');
      config = build({config: {}} as Parameters<typeof build>[0]);
    });
    if (!config) throw new Error('app.config did not load');
    return config;
  } finally {
    process.env = saved;
  }
}

describe('Android permissions', () => {
  it.each([
    ['Google Play', {HORIZON_OS: '', AMAZON_APPSTORE: ''}],
    ['Fire OS', {HORIZON_OS: '', AMAZON_APPSTORE: '1'}],
    [
      'Horizon',
      {HORIZON_OS: '1', AMAZON_APPSTORE: '', META_HORIZON_APP_ID: '1'},
    ],
  ])('asks for no unused access on %s', (_store, env) => {
    const {android} = loadConfig(env);

    expect(android?.permissions).toEqual([
      'RECEIVE_BOOT_COMPLETED',
      'MODIFY_AUDIO_SETTINGS',
      'com.google.android.gms.permission.AD_ID',
    ]);
    // Libraries declare these; the block removes them from the merged manifest.
    expect(android?.blockedPermissions).toEqual(
      expect.arrayContaining([
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ]),
    );
  });
});

describe('Horizon app config', () => {
  it('blocks READ_PHONE_STATE', () => {
    const config = loadConfig({HORIZON_OS: '1', META_HORIZON_APP_ID: '1'});

    expect(config.android?.blockedPermissions).toContain(
      'android.permission.READ_PHONE_STATE',
    );
  });

  it('exposes the app id for the store link only on Horizon builds', () => {
    expect(
      loadConfig({HORIZON_OS: '1', META_HORIZON_APP_ID: '1'}).extra,
    ).toMatchObject({iapStore: 'horizon', horizonAppId: '1'});
    expect(
      loadConfig({HORIZON_OS: '', META_HORIZON_APP_ID: '1'}).extra
        ?.horizonAppId,
    ).toBeUndefined();
  });
});
