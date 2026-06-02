/**
 * Gestione promemoria di studio (notifiche locali con expo-notifications).
 * Su web le notifiche locali non sono pienamente supportate da expo-notifications:
 * fallback a Notification API del browser quando possibile.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Lazy require per evitare crash su web se il modulo non è disponibile
let Notifications: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Notifications = require('expo-notifications');
} catch {
  Notifications = null;
}

const SETTINGS_KEY = 'notif_reminders_settings';

export interface ReminderSettings {
  enabled: boolean;
  hour: number;   // 0-23
  minute: number; // 0-59
  days: number[]; // 0 (dom) - 6 (sab)
  message: string;
}

export const DEFAULT_REMINDER: ReminderSettings = {
  enabled: false,
  hour: 16,
  minute: 0,
  days: [1, 2, 3, 4, 5], // lun-ven
  message: 'È ora di studiare! 📚',
};

export const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];

if (Notifications && Notifications.setNotificationHandler) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_REMINDER, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_REMINDER;
}

export async function saveReminderSettings(settings: ReminderSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function requestNotificationPermission(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const perm = (window as any).Notification.permission;
      if (perm === 'granted') return { granted: true, canAskAgain: false };
      if (perm === 'denied') return { granted: false, canAskAgain: false };
      try {
        const res = await (window as any).Notification.requestPermission();
        return { granted: res === 'granted', canAskAgain: res === 'default' };
      } catch {
        return { granted: false, canAskAgain: false };
      }
    }
    return { granted: false, canAskAgain: false };
  }
  if (!Notifications) return { granted: false, canAskAgain: false };
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) return { granted: true, canAskAgain: existing.canAskAgain ?? true };
    const req = await Notifications.requestPermissionsAsync();
    return { granted: !!req.granted, canAskAgain: req.canAskAgain ?? true };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function cancelAllReminders(): Promise<void> {
  if (!Notifications) return;
  try { await Notifications.cancelAllScheduledNotificationsAsync(); } catch {}
}

/**
 * Programma una notifica ricorrente per ogni giorno selezionato.
 * Su web non è possibile schedulare in background, ritorniamo subito.
 */
export async function scheduleReminders(settings: ReminderSettings): Promise<{ scheduled: number }> {
  await cancelAllReminders();
  if (!settings.enabled) return { scheduled: 0 };
  if (Platform.OS === 'web' || !Notifications) {
    // web: le notifiche ricorrenti in background non sono supportate dal browser senza service worker dedicato
    return { scheduled: 0 };
  }
  let scheduled = 0;
  for (const day of settings.days) {
    try {
      // weekday 1=domenica..7=sabato per expo-notifications
      const weekday = day === 0 ? 1 : day + 1;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'StudyFocus',
          body: settings.message || DEFAULT_REMINDER.message,
          sound: 'default',
        },
        trigger: {
          weekday,
          hour: settings.hour,
          minute: settings.minute,
          repeats: true,
        } as any,
      });
      scheduled += 1;
    } catch (e) {
      console.log('Schedule failed for day', day, e);
    }
  }
  return { scheduled };
}

/**
 * Mostra notifica subito (es. fine sessione di studio).
 * Su web tenta Notification API. Su mobile usa expo-notifications.
 */
export async function showInstantNotification(title: string, body: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window && (window as any).Notification.permission === 'granted') {
      try { new (window as any).Notification(title, { body }); } catch {}
    }
    return;
  }
  if (!Notifications) return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default' },
      trigger: null, // immediato
    });
  } catch {}
}
