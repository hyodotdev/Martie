import notifee from '@notifee/react-native';
import {logError} from '../../../src/utils/error';
import {
  cancelStreakReminderNotification,
  createNextDailyReadyNotification,
  createStreakReminderNotification,
  requestNotificationPermission,
} from '../../../src/utils/notifee';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    getNotificationSettings: jest.fn(),
    requestPermission: jest.fn(),
    cancelTriggerNotification: jest.fn(),
    createTriggerNotification: jest.fn(),
    createChannel: jest.fn(),
  },
  AndroidImportance: {DEFAULT: 3},
  AuthorizationStatus: {
    NOT_DETERMINED: -1,
    DENIED: 0,
    AUTHORIZED: 1,
    PROVISIONAL: 2,
  },
  TriggerType: {TIMESTAMP: 0},
}));

jest.mock('../../../src/utils/error', () => ({logError: jest.fn()}));
jest.mock('../../../src/utils/analytics', () => ({
  logEvent: jest.fn(),
  LOG_EVENTS: {
    NEXT_DAILY_NOTIFICATION_SCHEDULED: 'scheduled',
    NOTI_PERMISSION_REQUESTED: 'requested',
    NOTI_PERMISSION_RESULT: 'result',
  },
}));

const settings = notifee.getNotificationSettings as jest.Mock;
const schedule = notifee.createTriggerNotification as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('reminder notifications', () => {
  it('schedules nothing, and logs no error, before notifications are allowed', async () => {
    for (const authorizationStatus of [-1, 0]) {
      settings.mockResolvedValue({authorizationStatus});
      await createStreakReminderNotification();
      await createNextDailyReadyNotification();
    }
    expect(schedule).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('schedules every reminder once notifications are allowed', async () => {
    settings.mockResolvedValue({authorizationStatus: 1});
    await createStreakReminderNotification();
    expect(schedule).toHaveBeenCalledTimes(3);
    // Android shows nothing on a channel that was never created.
    const createChannel = notifee.createChannel as jest.Mock;
    const {android} = schedule.mock.calls[0][0];
    expect(createChannel).toHaveBeenCalledWith(
      expect.objectContaining({id: android.channelId}),
    );
    expect(createChannel.mock.invocationCallOrder[0]).toBeLessThan(
      schedule.mock.invocationCallOrder[0],
    );

    settings.mockResolvedValue({authorizationStatus: 2});
    await createNextDailyReadyNotification();
    expect(schedule).toHaveBeenCalledTimes(4);
  });

  it('leaves nothing scheduled when a cancel follows a schedule at once', async () => {
    const scheduled = new Set<string>();
    schedule.mockImplementation(async ({id}: {id: string}) => {
      scheduled.add(id);
    });
    (notifee.cancelTriggerNotification as jest.Mock).mockImplementation(
      async (id: string) => {
        scheduled.delete(id);
      },
    );
    settings.mockResolvedValue({authorizationStatus: 1});
    void createStreakReminderNotification();
    await cancelStreakReminderNotification();
    expect(schedule).toHaveBeenCalledTimes(3);
    expect(scheduled.size).toBe(0);
  });

  describe('when notifications get allowed later', () => {
    beforeEach(async () => {
      schedule.mockReset();
      settings.mockResolvedValue({authorizationStatus: 0});
      await cancelStreakReminderNotification();
    });

    const allow = async () => {
      settings.mockResolvedValue({authorizationStatus: 1});
      (notifee.requestPermission as jest.Mock).mockResolvedValue({
        authorizationStatus: 1,
      });
      await requestNotificationPermission(undefined, 'd2_retry');
    };

    it('schedules the streak reminders that were asked for before', async () => {
      await createStreakReminderNotification();
      expect(schedule).not.toHaveBeenCalled();

      await allow();
      expect(schedule).toHaveBeenCalledTimes(3);

      // Asking again must not schedule them twice.
      await allow();
      expect(schedule).toHaveBeenCalledTimes(3);
    });

    it('schedules nothing when the daily quiz was finished meanwhile', async () => {
      await createStreakReminderNotification();
      await cancelStreakReminderNotification();
      await allow();
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe('streak reminder times', () => {
    const HOUR_MS = 60 * 60 * 1000;
    // Jest cannot change the time zone of a running process.
    const setZone = (utcOffset: number) => {
      const local = (date: Date) =>
        new Date(date.getTime() + utcOffset * HOUR_MS);
      jest
        .spyOn(Date.prototype, 'getHours')
        .mockImplementation(function (this: Date) {
          return local(this).getUTCHours();
        });
      jest
        .spyOn(Date.prototype, 'setHours')
        .mockImplementation(function (this: Date, ...parts: number[]) {
          const [hours, minutes = 0, seconds = 0, ms = 0] = parts;
          const midnight = local(this).setUTCHours(hours, minutes, seconds, ms);
          return this.setTime(midnight - utcOffset * HOUR_MS);
        });
    };
    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    // The streak day ends at 00:00 UTC.
    it.each([
      ['Seoul', 9, ['21:00', '22:30', '23:30']],
      ['New York', -5, ['16:00', '17:30', '18:30']],
      ['Los Angeles', -8, ['13:00', '14:30', '15:30']],
      ['London', 0, ['21:00', '22:30', '23:30']],
      ['Auckland', 13, ['10:00', '11:30', '12:30']],
    ])('come before the streak ends in %s', async (_city, offset, expected) => {
      for (let hour = 0; hour < 24; hour += 1) {
        const now = Date.UTC(2026, 11, 23, hour, 45);
        jest.useFakeTimers({now});
        setZone(offset);
        settings.mockResolvedValue({authorizationStatus: 1});
        schedule.mockReset();
        await createStreakReminderNotification();

        const times: number[] = schedule.mock.calls.map(
          ([, {timestamp}]) => timestamp,
        );
        expect(
          times.map((time) =>
            new Date(time + offset * HOUR_MS).toISOString().slice(11, 16),
          ),
        ).toEqual(expected);
        for (const time of times) {
          expect(time).toBeGreaterThan(now);
          expect(time).toBeLessThanOrEqual(now + 24 * HOUR_MS);
        }
      }
    });
  });

  describe('next daily quiz reminder', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    // Every hour of a day, so the case where UTC midnight falls after 09:00
    // local and the one where it falls before are both covered in any zone.
    it.each(Array.from({length: 24}, (_, hour) => hour))(
      'is the first 09:00 local after the next UTC midnight (%i:30 UTC)',
      async (hour) => {
        jest.useFakeTimers({now: Date.UTC(2026, 11, 23, hour, 30)});
        settings.mockResolvedValue({authorizationStatus: 1});
        schedule.mockReset();

        await createNextDailyReadyNotification();

        const nextDailyAt = Date.UTC(2026, 11, 24);
        const {timestamp} = schedule.mock.calls[0][1];
        expect(new Date(timestamp).getHours()).toBe(9);
        expect(new Date(timestamp).getMinutes()).toBe(0);
        expect(timestamp).toBeGreaterThanOrEqual(nextDailyAt);
        expect(timestamp).toBeLessThan(nextDailyAt + 24 * 60 * 60 * 1000);
      },
    );
  });
});
