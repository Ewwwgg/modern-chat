// convex/push.ts
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
} from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

const EXPO_PUSH_API_URL = "https://exp.host/--/api/v2/push/send";
// Expo Push API приймає до 100 повідомлень в одному запиті
const PUSH_BATCH_SIZE = 100;

// Формат токенів, які видає Expo Push Service
const EXPO_PUSH_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

type ExpoPushTicket = {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: {
    error?: string;
    expoPushToken?: string;
  };
};

/**
 * Реєстрація Expo Push Token поточного користувача.
 * Токен унікальний для пристрою: якщо пристрій уже зареєстровано (навіть під
 * іншим акаунтом), запис оновлюється та прив'язується до поточного користувача.
 */
export const registerPushToken = mutation({
  args: {
    token: v.string(),
    platform: v.string(),
    deviceName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const token = args.token.trim();
    if (!EXPO_PUSH_TOKEN_REGEX.test(token)) {
      throw new Error("Invalid push token: некоректний Expo Push Token");
    }

    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", token))
      .first();

    const now = Date.now();
    const deviceName = args.deviceName?.trim() || undefined;

    if (existing) {
      await ctx.db.patch(existing._id, {
        userId,
        platform: args.platform,
        deviceName,
        updatedAt: now,
      });
      return existing._id;
    }

    return await ctx.db.insert("pushTokens", {
      userId,
      token,
      platform: args.platform,
      deviceName,
      updatedAt: now,
    });
  },
});

/**
 * Видалення токена поточного пристрою (наприклад, під час виходу з акаунта)
 */
export const unregisterPushToken = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const token = args.token.trim();
    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", token))
      .first();

    if (!existing) {
      return { removed: false };
    }

    // Видаляти можна лише власний токен
    if (existing.userId !== userId) {
      throw new Error("Forbidden: Токен належить іншому користувачу");
    }

    await ctx.db.delete(existing._id);
    return { removed: true };
  },
});

/**
 * Увімкнення / вимкнення push-сповіщень у профілі користувача.
 * Під час вимкнення всі токени користувача видаляються, щоб не надсилати
 * сповіщення на застарілі пристрої.
 */
export const setNotificationsEnabled = mutation({
  args: {
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    await ctx.db.patch(userId, {
      pushNotificationsEnabled: args.enabled,
    });

    if (!args.enabled) {
      const tokens = await ctx.db
        .query("pushTokens")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();

      for (const entry of tokens) {
        await ctx.db.delete(entry._id);
      }
    }

    return { enabled: args.enabled };
  },
});

/**
 * Отримання списку токенів отримувачів (усі користувачі, крім відправника,
 * у яких увімкнені push-сповіщення)
 */
export const getRecipients = internalQuery({
  args: {
    senderId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const tokens = await ctx.db.query("pushTokens").collect();
    const enabledCache = new Map<string, boolean>();
    const recipients: { token: string }[] = [];

    for (const entry of tokens) {
      if (entry.userId === args.senderId) continue;

      let enabled = enabledCache.get(entry.userId);
      if (enabled === undefined) {
        const user = await ctx.db.get(entry.userId);
        enabled = !!user && user.pushNotificationsEnabled !== false;
        enabledCache.set(entry.userId, enabled);
      }

      if (enabled) {
        recipients.push({ token: entry.token });
      }
    }

    return recipients;
  },
});

/**
 * Видалення недійсного токена (наприклад, після помилки DeviceNotRegistered)
 */
export const deletePushToken = internalMutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const entries = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .collect();

    for (const entry of entries) {
      await ctx.db.delete(entry._id);
    }
  },
});

/**
 * Надсилання push-сповіщень отримувачам через Expo Push API.
 * Виконується як action (через планувальник із мутацій повідомлень),
 * щоб не блокувати відправку повідомлення та мати доступ до fetch.
 */
export const sendMessagePush = internalAction({
  args: {
    chatRoomId: v.id("chatRooms"),
    senderId: v.id("users"),
    senderName: v.string(),
    preview: v.string(),
  },
  handler: async (ctx, args) => {
    try {
      const room = await ctx.runQuery(api.rooms.getRoom, {
        roomId: args.chatRoomId,
      });
      if (!room) return;

      const recipients = await ctx.runQuery(internal.push.getRecipients, {
        senderId: args.senderId,
      });
      if (recipients.length === 0) return;

      // У заголовку — назва кімнати, у тексті — ім'я відправника та повідомлення
      const title = room.title;
      const body = `${args.senderName}: ${args.preview}`;
      const accessToken = process.env.EXPO_ACCESS_TOKEN;

      for (let i = 0; i < recipients.length; i += PUSH_BATCH_SIZE) {
        const chunk = recipients.slice(i, i + PUSH_BATCH_SIZE);
        const messages = chunk.map((recipient) => ({
          to: recipient.token,
          title,
          body,
          data: {
            chatRoomId: args.chatRoomId,
            roomTitle: room.title,
            senderName: args.senderName,
          },
          sound: "default",
          channelId: "default",
          priority: "high",
        }));

        try {
          const response = await fetch(EXPO_PUSH_API_URL, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Accept-Encoding": "gzip, deflate",
              "Content-Type": "application/json",
              ...(accessToken
                ? { Authorization: `Bearer ${accessToken}` }
                : {}),
            },
            body: JSON.stringify(messages),
          });

          if (!response.ok) {
            const errorText = await response.text().catch(() => "");
            console.error(
              `Expo Push API error ${response.status}: ${errorText}`
            );
            continue;
          }

          const json = (await response.json()) as {
            data?: ExpoPushTicket[];
          };
          const tickets = json.data ?? [];

          for (let j = 0; j < tickets.length; j++) {
            const ticket = tickets[j];
            if (ticket.status !== "error") continue;

            const errorCode = ticket.details?.error;
            console.error(
              "Expo push ticket error:",
              errorCode,
              ticket.message ?? ""
            );

            // Недійсний токен (додаток видалено / токен відкликано) — прибираємо з бази
            if (errorCode === "DeviceNotRegistered") {
              const invalidToken = chunk[j]?.token;
              if (invalidToken) {
                try {
                  await ctx.runMutation(internal.push.deletePushToken, {
                    token: invalidToken,
                  });
                } catch (deleteError) {
                  console.error(
                    "Не вдалося видалити недійсний push-токен",
                    deleteError
                  );
                }
              }
            }
          }
        } catch (sendError) {
          // Мережеві помилки не повинні ламати відправку повідомлень
          console.error("Не вдалося надіслати push-сповіщення", sendError);
        }
      }
    } catch (error) {
      console.error("Помилка обробки push-сповіщення", error);
    }
  },
});
