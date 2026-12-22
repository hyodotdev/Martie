import notifee from '@notifee/react-native';
import {logError} from '../../../src/utils/error';
import {
  cancelStreakReminderNotification,
  createNextDailyReadyNotification,
  createStreakReminderNotification,
} from '../../../src/utils/notifee';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    getNotificationSettings: jest.fn(),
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
  LOG_EVENTS: {NEXT_DAILY_NOTIFICATION_SCHEDULED: 'scheduled'},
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
});
