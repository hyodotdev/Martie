// bun run test:stores
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {carryTargeting, targetedDevices} from './amazon-targeting.mjs';

const device = (id, status) => ({id, name: `Device ${id}`, status});
const before = {
  amazonDevices: [
    device('tablet', 'TARGETING'),
    device('tablet-2', 'TARGETING'),
    device('tv', 'NOT_TARGETING'),
    device('old', 'DISABLED'),
  ],
};

test('keeps a replaced binary that kept its targeting unchanged', () => {
  const after = structuredClone(before);
  const result = carryTargeting(before, after);
  assert.deepEqual(result, {changed: 0, dropped: [], untargeted: []});
  assert.deepEqual(after, before);
});

test('untargets what a fresh upload targets by default', () => {
  const after = {
    amazonDevices: [
      device('tablet', 'TARGETING'),
      device('tablet-2', 'TARGETING'),
      device('tv', 'TARGETING'),
      device('old', 'DISABLED'),
    ],
  };
  assert.equal(carryTargeting(before, after).changed, 1);
  assert.deepEqual(targetedDevices(after), [
    'Device tablet',
    'Device tablet-2',
  ]);
});

test('never targets a device the new binary cannot run on', () => {
  const after = {
    amazonDevices: [
      device('tablet', 'DISABLED'),
      device('tablet-2', 'NOT_TARGETING'),
      device('tv', 'NOT_TARGETING'),
      device('old', 'DISABLED'),
    ],
  };
  const result = carryTargeting(before, after);
  assert.deepEqual(result.dropped, ['Device tablet']);
  assert.equal(after.amazonDevices[0].status, 'DISABLED');
  assert.deepEqual(targetedDevices(after), ['Device tablet-2']);
});

test('leaves new and newly compatible devices off, and reports them', () => {
  const after = {
    amazonDevices: [
      device('tablet', 'TARGETING'),
      device('tablet-2', 'TARGETING'),
      device('tv', 'NOT_TARGETING'),
      device('old', 'TARGETING'),
      device('new', 'TARGETING'),
    ],
  };
  const result = carryTargeting(before, after);
  assert.deepEqual(result.untargeted, ['Device old', 'Device new']);
  assert.deepEqual(targetedDevices(after), [
    'Device tablet',
    'Device tablet-2',
  ]);
});
