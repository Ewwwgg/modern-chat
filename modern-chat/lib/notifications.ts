// lib/notifications.ts
import * as Notifications from "expo-notifications";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

// Ідентифікатор каналу Android (має збігатися з channelId у push-повідомленнях)
export const ANDROID_NOTIFICATION_CHANNEL_ID = "default";

export type PushRegistrationResult =
  | { status: "granted"; token: string }
  | { status: "denied" }
  | { status: "unsupported"; reason: string }
  | { status: "error"; message: string };

/**
 * Показ push-сповіщень, коли додаток відкритий (foreground)
 */
export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Створення каналу Android для push-сповіщень.
 * На Android 13+ канал має існувати до запиту дозволу на сповіщення.
 */
export async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== "android") return;

  await Notifications.setNotificationChannelAsync(
    ANDROID_NOTIFICATION_CHANNEL_ID,
    {
      name: "Повідомлення чату",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#3B82F6",
      sound: "default",
    }
  );
}

/**
 * EAS projectId потрібен для отримання Expo Push Token.
 * Значення береться з app.json (extra.eas.projectId) або з EAS-конфігурації збірки.
 */
export function getEasProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId ??
    undefined
  );
}

/**
 * Назва пристрою для зберігання разом із токеном (лише для відладки)
 */
export function getDeviceLabel(): string | undefined {
  return Device.deviceName ?? Device.modelName ?? undefined;
}

/**
 * Отримання статусу дозволу на push-сповіщення
 */
export async function getNotificationPermissionStatus() {
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

/**
 * Запит дозволу та отримання Expo Push Token.
 * Не кидає винятків: повертає структурований результат для UI.
 */
export async function registerForPushNotificationsAsync(options?: {
  requestPermission?: boolean;
}): Promise<PushRegistrationResult> {
  if (Platform.OS === "web") {
    return {
      status: "unsupported",
      reason: "Push-сповіщення не підтримуються у веб-версії додатку.",
    };
  }

  // У Expo Go на Android push-сповіщення недоступні починаючи з SDK 53
  if (
    Platform.OS === "android" &&
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ) {
    return {
      status: "unsupported",
      reason:
        "Push-сповіщення на Android недоступні в Expo Go. Потрібен development build (npx expo run:android або eas build --profile development).",
    };
  }

  try {
    await ensureAndroidNotificationChannel();

    let permission = await Notifications.getPermissionsAsync();
    if (
      permission.status !== "granted" &&
      options?.requestPermission !== false
    ) {
      permission = await Notifications.requestPermissionsAsync();
    }

    if (permission.status !== "granted") {
      return { status: "denied" };
    }

    const projectId = getEasProjectId();
    if (!projectId) {
      return {
        status: "error",
        message:
          "Не знайдено EAS projectId. Виконайте npx eas init та додайте extra.eas.projectId у app.json, після чого перезберіть development build.",
      };
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    return { status: "granted", token: tokenResponse.data };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Не вдалося отримати Expo Push Token",
    };
  }
}
