// convex/messages.ts
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

type LastMessageSource = {
  senderName: string;
  content?: string;
  imageUrl?: string;
};

/**
 * Формує прев'ю останнього повідомлення для списку кімнат
 */
const formatLastMessage = ({ senderName, content, imageUrl }: LastMessageSource) => {
  if (imageUrl) {
    return content
      ? `${senderName}: 📷 Фото (${content})`
      : `${senderName}: 📷 Фото`;
  }
  return content ? `${senderName}: ${content}` : `${senderName}: повідомлення`;
};

/**
 * Отримання списку повідомлень у вказаній кімнаті в хронологічному порядку
 */
export const listMessages = query({
  args: { chatRoomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("messages")
      .withIndex("by_chat_room", (q) => q.eq("chatRoomId", args.chatRoomId))
      .order("asc")
      .collect();
  },
});

/**
 * Відправка нового повідомлення
 */
export const sendMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      throw new Error("User not found: Користувача не знайдено");
    }

    const trimmedContent = args.content.trim();
    if (!trimmedContent) {
      throw new Error("Message content cannot be empty");
    }

    const senderName = user.name ?? user.email ?? "Гравець";

    // 1. Зберігаємо повідомлення
    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      content: trimmedContent,
    });

    // 2. Оновлюємо останнє повідомлення в кімнаті для швидкого перегляду у списку
    await ctx.db.patch(args.chatRoomId, {
      lastMessage: formatLastMessage({ senderName, content: trimmedContent }),
      lastMessageAt: Date.now(),
    });

    return messageId;
  },
});

/**
 * Редагування тексту власного повідомлення
 */
export const editMessage = mutation({
  args: {
    messageId: v.id("messages"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const message = await ctx.db.get(args.messageId);
    if (!message) {
      throw new Error("Message not found: Повідомлення не знайдено");
    }

    // Редагувати дозволено лише власні повідомлення
    if (message.senderId !== userId) {
      throw new Error("Forbidden: Ви можете редагувати лише власні повідомлення");
    }

    const trimmedContent = args.content.trim();
    if (!trimmedContent) {
      throw new Error("Повідомлення не може бути порожнім");
    }

    await ctx.db.patch(args.messageId, {
      content: trimmedContent,
      isEdited: true,
    });

    // Якщо відредаговано останнє повідомлення кімнати — оновлюємо прев'ю кімнати
    const lastMessage = await ctx.db
      .query("messages")
      .withIndex("by_chat_room", (q) => q.eq("chatRoomId", message.chatRoomId))
      .order("desc")
      .first();

    if (lastMessage && lastMessage._id === args.messageId) {
      await ctx.db.patch(message.chatRoomId, {
        lastMessage: formatLastMessage({
          senderName: message.senderName,
          content: trimmedContent,
          imageUrl: message.imageUrl,
        }),
      });
    }
  },
});

/**
 * Видалення власного повідомлення
 */
export const deleteMessage = mutation({
  args: {
    messageId: v.id("messages"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const message = await ctx.db.get(args.messageId);
    if (!message) {
      throw new Error("Message not found: Повідомлення не знайдено");
    }

    // Видаляти дозволено лише власні повідомлення
    if (message.senderId !== userId) {
      throw new Error("Forbidden: Ви можете видаляти лише власні повідомлення");
    }

    const room = await ctx.db.get(message.chatRoomId);
    if (!room) {
      throw new Error("Room not found: Кімнату не знайдено");
    }

    // Видаляємо пов'язаний файл із Convex Storage (якщо повідомлення містило зображення)
    if (message.storageId) {
      try {
        await ctx.storage.delete(message.storageId);
      } catch (error) {
        console.error("Не вдалося видалити файл із сховища", error);
      }
    }

    await ctx.db.delete(args.messageId);

    // Оновлюємо останнє повідомлення кімнати на попереднє (якщо видалено останнє)
    const lastRemainingMessage = await ctx.db
      .query("messages")
      .withIndex("by_chat_room", (q) => q.eq("chatRoomId", message.chatRoomId))
      .order("desc")
      .first();

    await ctx.db.patch(message.chatRoomId, {
      lastMessage: lastRemainingMessage
        ? formatLastMessage(lastRemainingMessage)
        : undefined,
      lastMessageAt: lastRemainingMessage?._creationTime ?? room._creationTime,
    });
  },
});

/**
 * Генерація тимчасового посилання для завантаження файлу в сховище
 */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Відправка повідомлення з медіафайлом (зображенням)
 */
export const sendMediaMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    storageId: v.id("_storage"),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      throw new Error("User not found: Користувача не знайдено");
    }

    const room = await ctx.db.get(args.chatRoomId);
    if (!room) {
      throw new Error("Room not found: Кімнату не знайдено");
    }

    // Отримуємо публічне посилання на збережений файл
    const imageUrl = await ctx.storage.getUrl(args.storageId);
    if (!imageUrl) {
      throw new Error("Не вдалося отримати URL завантаженого зображення");
    }

    const senderName = user.name ?? user.email ?? "Користувач";
    const trimmedCaption = args.caption?.trim() || undefined;

    // Створюємо повідомлення в базі
    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      imageUrl,
      storageId: args.storageId,
      content: trimmedCaption,
    });

    // Оновлюємо інформацію про останнє повідомлення в кімнаті
    await ctx.db.patch(args.chatRoomId, {
      lastMessage: formatLastMessage({
        senderName,
        content: trimmedCaption,
        imageUrl,
      }),
      lastMessageAt: Date.now(),
    });

    return messageId;
  },
});
