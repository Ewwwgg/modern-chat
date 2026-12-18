// components/PushNotificationsProvider.tsx
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { useConvexAuth } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import * as Notifications from "expo-notifications";
import { api } from "@/convex/_generated/api";
import {
  getDeviceLabel,
  getEasProjectId,
  registerForPushNotificationsAsync,
  type PushRegistrationResult,
} from "@/lib/notifications";

export type PushStatus =
  | "idle"
  | "loading"
  | "granted"
  | "denied"
  | "unsupported"
  | "error";

type PushNotificationsContextValue = {
  status: PushStatus;
  token: string | null;
  errorMessage: string | null;
  /** Вподобання користувача з профілю (за замовчуванням увімкнено) */
  enabled: boolean;
  isBusy: boolean;
  enableNotifications: () => Promise<PushRegistrationResult | null>;
  disableNotifications: () => Promise<void>;
  /** Видалення токена поточного пристрою (використовується під час виходу) */
  unregisterDevice: () => Promise<void>;
};

const PushNotificationsContext =
  createContext<PushNotificationsContextValue | null>(null);

export function usePushNotifications(): PushNotificationsContextValue {
  const context = useContext(PushNotificationsContext);
  if (!context) {
    throw new Error(
      "usePushNotifications має використовуватись всередині PushNotificationsProvider"
    );
  }
  return context;
}

/**
 * Провайдер push-сповіщень:
 * — запитує дозвіл і реєструє Expo Push Token у Convex після входу;
 * — стежить за tap-подіями по сповіщеннях і відкриває потрібну чат-кімнату;
 * — надає методи для перемикача в профілі та виходу з акаунта.
 */
export function PushNotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { isAuthenticated } = useConvexAuth();
  const currentUser = useQuery(api.users.currentUser);
  const registerPushToken = useMutation(api.push.registerPushToken);
  const unregisterPushToken = useMutation(api.push.unregisterPushToken);
  const setNotificationsEnabled = useMutation(
    api.push.setNotificationsEnabled
  );

  const [status, setStatus] = useState<PushStatus>("idle");
  const [token, setToken] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [pendingRoomId, setPendingRoomId] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(null);
  const registrationAttemptedRef = useRef<string | null>(null);
  const authenticatedRef = useRef(isAuthenticated);
  const enabledRef = useRef(true);
  const lastHandledResponseRef = useRef<string | null>(null);

  const enabled = currentUser?.pushNotificationsEnabled !== false;

  useEffect(() => {
    authenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // Запит дозволу, отримання Expo Push Token і збереження його в Convex
  const syncRegistration = useCallback(
    async (
      requestPermission: boolean
    ): Promise<PushRegistrationResult> => {
      setStatus("loading");
      const result = await registerForPushNotificationsAsync({
        requestPermission,
      });

      if (result.status === "granted") {
        try {
          await registerPushToken({
            token: result.token,
            platform: Platform.OS,
            deviceName: getDeviceLabel(),
          });
          tokenRef.current = result.token;
          setToken(result.token);
          setErrorMessage(null);
          setStatus("granted");
        } catch (error) {
          console.error("Не вдалося зберегти push-токен", error);
          tokenRef.current = null;
          setToken(null);
          setStatus("error");
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Не вдалося зберегти push-токен"
          );
          return { status: "error", message: "Не вдалося зберегти push-токен" };
        }
      } else if (result.status === "denied") {
        tokenRef.current = null;
        setToken(null);
        setStatus("denied");
        setErrorMessage(
          "Доступ до сповіщень заборонено в налаштуваннях пристрою."
        );
      } else if (result.status === "unsupported") {
        tokenRef.current = null;
        setToken(null);
        setStatus("unsupported");
        setErrorMessage(result.reason);
      } else {
        tokenRef.current = null;
        setToken(null);
        setStatus("error");
        setErrorMessage(result.message);
      }

      return result;
    },
    [registerPushToken]
  );

  // Увімкнення сповіщень з профілю: реєструємо пристрій, потім зберігаємо вподобання
  const enableNotifications = useCallback(async () => {
    if (!isAuthenticated) return null;

    setIsBusy(true);
    try {
      if (currentUser?._id) {
        registrationAttemptedRef.current = currentUser._id;
      }
      const result = await syncRegistration(true);
      if (result.status === "granted") {
        await setNotificationsEnabled({ enabled: true });
      }
      return result;
    } catch (error) {
      console.error("Не вдалося увімкнути push-сповіщення", error);
      setStatus("error");
      const message =
        error instanceof Error
          ? error.message
          : "Не вдалося увімкнути push-сповіщення";
      setErrorMessage(message);
      return { status: "error", message } as PushRegistrationResult;
    } finally {
      setIsBusy(false);
    }
  }, [isAuthenticated, currentUser?._id, setNotificationsEnabled, syncRegistration]);

  // Вимкнення сповіщень у профілі (сервер також видаляє токени користувача)
  const disableNotifications = useCallback(async () => {
    setIsBusy(true);
    try {
      await setNotificationsEnabled({ enabled: false });
      tokenRef.current = null;
      setToken(null);
      setStatus("idle");
      setErrorMessage(null);
    } catch (error) {
      console.error("Не вдалося вимкнути push-сповіщення", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Не вдалося вимкнути push-сповіщення"
      );
    } finally {
      setIsBusy(false);
    }
  }, [setNotificationsEnabled]);

  // Видалення токена поточного пристрою перед виходом з акаунта
  const unregisterDevice = useCallback(async () => {
    if (Platform.OS === "web") return;

    try {
      let currentToken = tokenRef.current;

      if (!currentToken) {
        const projectId = getEasProjectId();
        if (projectId) {
          const permission = await Notifications.getPermissionsAsync();
          if (permission.status === "granted") {
            const response = await Notifications.getExpoPushTokenAsync({
              projectId,
            });
            currentToken = response.data;
          }
        }
      }

      if (currentToken) {
        await unregisterPushToken({ token: currentToken });
      }
    } catch (error) {
      // Вихід з акаунта не повинен блокуватися помилкою push-токена
      console.warn("Не вдалося видалити push-токен при виході", error);
    } finally {
      tokenRef.current = null;
      setToken(null);
      setStatus("idle");
      setErrorMessage(null);
    }
  }, [unregisterPushToken]);

  // Автоматична реєстрація пристрою після входу (якщо сповіщення не вимкнені)
  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;
    if (currentUser.pushNotificationsEnabled === false) return;
    if (Platform.OS === "web") return;
    if (registrationAttemptedRef.current === currentUser._id) return;

    registrationAttemptedRef.current = currentUser._id;
    void syncRegistration(true);
  }, [isAuthenticated, currentUser, syncRegistration]);

  // Скидання стану після виходу з акаунта
  useEffect(() => {
    if (isAuthenticated) return;
    registrationAttemptedRef.current = null;
    tokenRef.current = null;
    setToken(null);
    setStatus("idle");
    setErrorMessage(null);
    setPendingRoomId(null);
  }, [isAuthenticated]);

  // Оновлення токена, якщо Expo Push Token змінився на пристрої
  useEffect(() => {
    if (Platform.OS === "web") return;

    const subscription = Notifications.addPushTokenListener(() => {
      if (!authenticatedRef.current || !enabledRef.current) return;
      void syncRegistration(false);
    });

    return () => subscription.remove();
  }, [syncRegistration]);

  // Обробка натискання на push-сповіщення
  const handleNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse) => {
      const identifier = response.notification.request.identifier;
      if (lastHandledResponseRef.current === identifier) return;
      lastHandledResponseRef.current = identifier;

      const data = response.notification.request.content.data as {
        chatRoomId?: unknown;
      } | null;
      const roomId =
        typeof data?.chatRoomId === "string" ? data.chatRoomId : null;

      if (roomId) {
        setPendingRoomId(roomId);
      }
    },
    []
  );

  useEffect(() => {
    if (Platform.OS === "web") return;

    const subscription =
      Notifications.addNotificationResponseReceivedListener(
        handleNotificationResponse
      );

    return () => subscription.remove();
  }, [handleNotificationResponse]);

  // Холодний старт: сповіщення, з якого відкрили додаток
  useEffect(() => {
    if (Platform.OS === "web") return;

    let cancelled = false;

    (async () => {
      try {
        const response = await Notifications.getLastNotificationResponseAsync();
        if (cancelled || !response) return;
        handleNotificationResponse(response);
        await Notifications.clearLastNotificationResponseAsync();
      } catch (error) {
        console.warn(
          "Не вдалося обробити останню відповідь на сповіщення",
          error
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [handleNotificationResponse]);

  // Перехід у чат-кімнату після авторизації
  useEffect(() => {
    if (!isAuthenticated || !pendingRoomId) return;
    const roomId = pendingRoomId;
    setPendingRoomId(null);
    router.push(`/chat/${roomId}`);
  }, [isAuthenticated, pendingRoomId, router]);

  const value = useMemo<PushNotificationsContextValue>(
    () => ({
      status,
      token,
      errorMessage,
      enabled,
      isBusy,
      enableNotifications,
      disableNotifications,
      unregisterDevice,
    }),
    [
      status,
      token,
      errorMessage,
      enabled,
      isBusy,
      enableNotifications,
      disableNotifications,
      unregisterDevice,
    ]
  );

  return (
    <PushNotificationsContext.Provider value={value}>
      {children}
    </PushNotificationsContext.Provider>
  );
}
