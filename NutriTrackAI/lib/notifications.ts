// lib/notifications.ts
// Local daily reminder scheduling backed by expo-notifications (Expo SDK 55).

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export interface NotificationPrefs {
  dailyReminders: boolean;
  mealAlerts: boolean;
  goalUpdates: boolean;
}

const REMINDER_CHANNEL_ID = 'reminders';

let handlerConfigured = false;
export function ensureNotificationHandler(): void {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Meal & Goal Reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
  });
}

export async function requestReminderPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.status === 'granted';
}

export async function scheduleRemindersFromPrefs(
  prefs: NotificationPrefs,
  promptIfMissing = false,
): Promise<{ granted: boolean; scheduledCount: number }> {
  if (Platform.OS === 'web') {
    return { granted: false, scheduledCount: 0 };
  }

  ensureNotificationHandler();
  await Notifications.cancelAllScheduledNotificationsAsync();

  const wantsAny = prefs.dailyReminders || prefs.mealAlerts || prefs.goalUpdates;
  if (!wantsAny) {
    return { granted: true, scheduledCount: 0 };
  }

  const currentPerm = await Notifications.getPermissionsAsync();
  const granted =
    currentPerm.status === 'granted'
      ? true
      : promptIfMissing
      ? await requestReminderPermissions()
      : false;

  if (!granted) {
    return { granted: false, scheduledCount: 0 };
  }

  await ensureAndroidChannel();

  const slots: Array<{
    hour: number;
    minute: number;
    title: string;
    body: string;
    screen: 'camera' | 'search' | 'trends';
  }> = [];

  if (prefs.mealAlerts) {
    slots.push(
      {
        hour: 9,
        minute: 0,
        title: 'Breakfast check-in',
        body: 'Snap a photo or log breakfast to start your streak.',
        screen: 'camera',
      },
      {
        hour: 13,
        minute: 30,
        title: 'Lunchtime log',
        body: 'Track your afternoon meal in seconds.',
        screen: 'search',
      },
      {
        hour: 20,
        minute: 30,
        title: 'Dinner check-in',
        body: 'Log dinner to keep your daily macros accurate.',
        screen: 'search',
      },
    );
  }

  if (prefs.dailyReminders) {
    slots.push({
      hour: 21,
      minute: 15,
      title: 'Daily calorie streak',
      body: 'Make sure all today’s meals are logged before bed.',
      screen: 'search',
    });
  }

  if (prefs.goalUpdates) {
    slots.push({
      hour: 19,
      minute: 0,
      title: 'Daily macro check',
      body: 'Review your calories, protein, and fiber progress today.',
      screen: 'trends',
    });
  }

  for (const slot of slots) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: slot.title,
        body: slot.body,
        data: { screen: slot.screen },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: slot.hour,
        minute: slot.minute,
        ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
      },
    });
  }

  return { granted: true, scheduledCount: slots.length };
}

export function subscribeNotificationResponses(
  onNavigate: (screen: 'camera' | 'search' | 'trends') => void,
): () => void {
  if (Platform.OS === 'web') return () => {};
  ensureNotificationHandler();
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const target = response.notification.request.content.data?.screen;
    if (target === 'camera' || target === 'search' || target === 'trends') {
      onNavigate(target);
    }
  });
  return () => sub.remove();
}
