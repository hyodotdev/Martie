import {LevelPlay} from 'unity-levelplay-mediation';
import levelPlayAds from '../../../../src/utils/ads/levelPlayAds';
import type {RewardedAdListener} from '../../../../src/utils/ads/types';

jest.mock('../../../../src/utils/error', () => ({logError: jest.fn()}));

const listener = {} as RewardedAdListener;

it('names the player on the ad, and a guest as nobody', async () => {
  const player = await levelPlayAds.createRewardedAd({userId: 'u1'}, listener);
  expect(player.creditsUser).toBe(true);
  const guest = await levelPlayAds.createRewardedAd({}, listener);
  expect(guest.creditsUser).toBe(false);
  // The SDK still holds u1 as its dynamic user id, so the guest must send a
  // name of its own for the server to look at first.
  const sent = jest.mocked(LevelPlay.setMetaData).mock.calls;
  expect(sent.map(([, value]) => value)).toEqual([
    ['userId=u1'],
    ['userId=guest'],
  ]);
});
