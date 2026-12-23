import notifee, {
  AndroidImportance,
  AuthorizationStatus,
  Notification,
  type TimestampTrigger,
  TriggerType,
} from '@notifee/react-native';
import {t} from '../STRINGS';
import {toast, ToastOptions} from '@backpackapp-io/react-native-toast';
import {logError} from './error';
import {logEvent, LOG_EVENTS} from './analytics';

const NEXT_DAILY_READY_HOUR = 9;
const EARLIEST_DAY_END_HOUR = 12;
const ANDROID_CHANNEL_ID = 'daily-saju';
const NEXT_DAILY_READY_ID = 'next-daily-ready';

export type NotiPermissionSource =
  'onboarding' | 'settings' | 'd2_retry' | 'd3_retry' | 'other';

export async function requestNotificationPermission(
  toastOptions?: ToastOptions,
  source: NotiPermissionSource = 'other',
): Promise<boolean> {
  logEvent(LOG_EVENTS.NOTI_PERMISSION_REQUESTED, {source});
  const settings = await notifee.requestPermission();
  const granted =
    settings.authorizationStatus === AuthorizationStatus.AUTHORIZED ||
    settings.authorizationStatus === AuthorizationStatus.PROVISIONAL;

  logEvent(LOG_EVENTS.NOTI_PERMISSION_RESULT, {
    source,
    granted,
    authorizationStatus: settings.authorizationStatus,
  });

  if (!granted) {
    // Suppress toast during onboarding/retry — showing negative friction on
    // first-time/silent re-ask hurts retention. We still track the result
    // via the analytics event above, so the funnel remains visible.
    const isPassive =
      source === 'onboarding' || source === 'd2_retry' || source === 'd3_retry';
    if (!isPassive) {
      toast(t('common.notificationPermissionNotGranted'), toastOptions);
    }
    return false;
  }

  // The home screen asked for reminders before they were allowed, and it does
  // not ask again until the next launch.
  await queueStreakReminderChange(async () => {
    if (isStreakReminderPending) await scheduleStreakReminders();
  });

  return true;
}

/**
 * 스트릭 리마인더 알림 (다단계: 마감 3시간 → 1시간 30분 → 30분 전)
 *
 * 단일 알림은 놓치기 쉽다 — 짧은 간격으로 점점 톤을 올려
 * 복구 기회를 늘린다 (PMF sprint #70).
 */
type StreakReminderStage = {
  id: string;
  minutesBefore: number;
  titleKey:
    | 'daily.streakReminderTitle'
    | 'daily.streakReminderNudgeTitle'
    | 'daily.streakReminderUrgentTitle';
  bodyKey:
    | 'daily.streakReminderBody'
    | 'daily.streakReminderNudgeBody'
    | 'daily.streakReminderUrgentBody';
};

const STREAK_REMINDER_STAGES: StreakReminderStage[] = [
  {
    id: 'streak-reminder',
    minutesBefore: 180,
    titleKey: 'daily.streakReminderTitle',
    bodyKey: 'daily.streakReminderBody',
  },
  {
    id: 'streak-reminder-nudge',
    minutesBefore: 90,
    titleKey: 'daily.streakReminderNudgeTitle',
    bodyKey: 'daily.streakReminderNudgeBody',
  },
  {
    id: 'streak-reminder-urgent',
    minutesBefore: 30,
    titleKey: 'daily.streakReminderUrgentTitle',
    bodyKey: 'daily.streakReminderUrgentBody',
  },
];

const STREAK_REMINDER_IDS = STREAK_REMINDER_STAGES.map((s) => s.id);

const MINUTE_MS = 60 * 1000;

/** The daily quiz and the streak day change at 00:00 UTC. */
function getNextUtcMidnight(now: Date): number {
  return Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
}

/**
 * What the reminders count down to: the end of the streak day, or the local
 * midnight before it where the day ends in the early morning.
 */
function getStreakReminderBase(now: Date): number {
  const dayEnd = new Date(getNextUtcMidnight(now));
  if (dayEnd.getHours() < EARLIEST_DAY_END_HOUR) dayEnd.setHours(0, 0, 0, 0);
  return dayEnd.getTime();
}

/**
 * iOS refuses to schedule anything until the user allows notifications, and
 * Android drops a notification whose channel does not exist.
 */
async function prepareNotifications(): Promise<boolean> {
  const {authorizationStatus} = await notifee.getNotificationSettings();
  if (
    authorizationStatus !== AuthorizationStatus.AUTHORIZED &&
    authorizationStatus !== AuthorizationStatus.PROVISIONAL
  ) {
    return false;
  }
  await notifee.createChannel({
    id: ANDROID_CHANNEL_ID,
    name: t('daily.title'),
    importance: AndroidImportance.DEFAULT,
  });
  return true;
}

// Scheduling and canceling take several steps, so they run one after another:
// a cancel must not be overtaken by a schedule that started before it.
let streakReminderQueue: Promise<void> = Promise.resolve();

// Reminders were wanted while notifications were not allowed yet.
let isStreakReminderPending = false;

function queueStreakReminderChange(change: () => Promise<void>): Promise<void> {
  streakReminderQueue = streakReminderQueue.then(change, change);
  return streakReminderQueue;
}

export function createStreakReminderNotification(): Promise<void> {
  return queueStreakReminderChange(scheduleStreakReminders);
}

async function scheduleStreakReminders(): Promise<void> {
  try {
    isStreakReminderPending = !(await prepareNotifications());
    if (isStreakReminderPending) return;
    const now = new Date();

    // 매번 다시 등록 — 단계별 시각이 바뀌었거나 어제분이 남아있을 수 있음.
    // Trigger notifications must be canceled with the trigger-specific API;
    // `cancelNotification` only targets *displayed* notifications and would
    // leave the schedules in place, causing duplicates the next day.
    for (const id of STREAK_REMINDER_IDS) {
      try {
        await notifee.cancelTriggerNotification(id);
      } catch {
        // ignore
      }
    }

    for (const stage of STREAK_REMINDER_STAGES) {
      const minutes = stage.minutesBefore;
      let reminderTime = getStreakReminderBase(now) - minutes * MINUTE_MS;

      // 해당 시각이 이미 지났으면 내일로
      if (reminderTime <= now.getTime()) {
        const nextDay = new Date(now.getTime() + 24 * 60 * MINUTE_MS);
        reminderTime = getStreakReminderBase(nextDay) - minutes * MINUTE_MS;
      }

      const details: Notification = {
        id: stage.id,
        title: t(stage.titleKey),
        body: t(stage.bodyKey),
        android: {channelId: ANDROID_CHANNEL_ID},
      };

      const trigger: TimestampTrigger = {
        type: TriggerType.TIMESTAMP,
        timestamp: reminderTime,
      };

      await notifee.createTriggerNotification(details, trigger);
    }
  } catch (error) {
    logError(error, 'createStreakReminderNotification');
  }
}

/**
 * The first 09:00 local time at which the next daily quiz exists. Daily
 * quizzes change at 00:00 UTC, which can be hours before or after local
 * midnight.
 */
function getNextDailyReadyTime(now: Date): Date {
  const nextDailyAt = getNextUtcMidnight(now);
  const readyTime = new Date(nextDailyAt);
  readyTime.setHours(NEXT_DAILY_READY_HOUR, 0, 0, 0);
  if (readyTime.getTime() < nextDailyAt) {
    readyTime.setDate(readyTime.getDate() + 1);
  }
  return readyTime;
}

export async function createNextDailyReadyNotification({
  wrongCount = 0,
}: {
  wrongCount?: number;
} = {}): Promise<void> {
  try {
    if (!(await prepareNotifications())) return;
    const notificationTime = getNextDailyReadyTime(new Date());

    try {
      await notifee.cancelTriggerNotification(NEXT_DAILY_READY_ID);
    } catch {
      // ignore
    }

    const details: Notification = {
      id: NEXT_DAILY_READY_ID,
      title: t('daily.nextDailyReadyTitle'),
      body:
        wrongCount > 0
          ? t('daily.nextDailyReadyBodyWithReview', {count: wrongCount})
          : t('daily.nextDailyReadyBody'),
      android: {channelId: ANDROID_CHANNEL_ID},
    };

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: notificationTime.getTime(),
    };

    await notifee.createTriggerNotification(details, trigger);
    logEvent(LOG_EVENTS.NEXT_DAILY_NOTIFICATION_SCHEDULED, {
      wrongCount,
      scheduledFor: notificationTime.toISOString(),
    });
  } catch (error) {
    logError(error, 'createNextDailyReadyNotification');
  }
}

/**
 * 스트릭 리마인더 알림 취소 (데일리 퀴즈 완료 시 호출) — 다단계 모두 제거.
 * Use `cancelTriggerNotification` since these were created via
 * `createTriggerNotification`; `cancelNotification` only clears displayed
 * notifications and leaves the future-scheduled triggers behind.
 */
export function cancelStreakReminderNotification(): Promise<void> {
  return queueStreakReminderChange(removeStreakReminders);
}

async function removeStreakReminders(): Promise<void> {
  isStreakReminderPending = false;
  for (const id of STREAK_REMINDER_IDS) {
    try {
      await notifee.cancelTriggerNotification(id);
    } catch {
      // ignore
    }
  }
}
