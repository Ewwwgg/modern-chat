// convex/messages.ts
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";

type LastMessageSource = {
  senderName: string;
  content?: string;
  imageUrl?: string;
  audioUrl?: string;
  videoUrl?: string;
};

/**
 * Формує прев'ю останнього повідомлення для списку кімнат
 */
const formatLastMessage = ({
  senderName,
  content,
  imageUrl,
  audioUrl,
  videoUrl,
}: LastMessageSource) => {
  if (videoUrl) {
    return `${senderName}: 🎬 Відеокружечок`;
  }
  if (audioUrl) {
    return `${senderName}: 🎤 Голосове повідомлення`;
  }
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
 * Отримання повідомлень кімнати порціями (курсорна пагінація від найновіших до найстаріших).
 * Дані про відправника вже денормалізовані у документі повідомлення (senderName, senderPhoto),
 * тому додаткових запитів до таблиці users на кожне повідомлення не потрібно (без N+1).
 */
export const getPaginatedMessages = query({
  args: {
    chatRoomId: v.id("chatRooms"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    return await ctx.db
      .query("messages")
      .withIndex("by_chat_room", (q) => q.eq("chatRoomId", args.chatRoomId))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/**
 * Відправка нового текстового повідомлення з можливістю відповіді (reply)
 */
export const sendMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    content: v.string(),
    replyToId: v.optional(v.id("messages")),
    replyToSender: v.optional(v.string()),
    replyToText: v.optional(v.string()),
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

    // 1. Зберігаємо повідомлення разом із даними цитування
    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      content: trimmedContent,
      replyToId: args.replyToId,
      replyToSender: args.replyToSender,
      replyToText: args.replyToText,
    });

    // 2. Оновлюємо останнє повідомлення в кімнаті для швидкого перегляду у списку
    await ctx.db.patch(args.chatRoomId, {
      lastMessage: formatLastMessage({ senderName, content: trimmedContent }),
      lastMessageAt: Date.now(),
    });

    // 3. Надсилаємо push-сповіщення іншим користувачам (окрім відправника)
    await ctx.scheduler.runAfter(0, internal.push.sendMessagePush, {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      preview: trimmedContent,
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

    // Видаляємо пов'язані файли із Convex Storage (зображення та аудіо)
    if (message.storageId) {
      try {
        await ctx.storage.delete(message.storageId);
      } catch (error) {
        console.error("Не вдалося видалити файл із сховища", error);
      }
    }
    if (message.audioStorageId) {
      try {
        await ctx.storage.delete(message.audioStorageId);
      } catch (error) {
        console.error("Не вдалося видалити аудіофайл із сховища", error);
      }
    }
    if (message.videoStorageId) {
      try {
        await ctx.storage.delete(message.videoStorageId);
      } catch (error) {
        console.error("Не вдалося видалити відеофайл із сховища", error);
      }
    }

    // Видаляємо реакції, пов'язані з повідомленням
    const reactions = await ctx.db
      .query("messageReactions")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .collect();

    for (const reaction of reactions) {
      await ctx.db.delete(reaction._id);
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
 * Відправка повідомлення з медіафайлом (зображенням) та можливістю цитування
 */
export const sendMediaMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    storageId: v.id("_storage"),
    caption: v.optional(v.string()),
    replyToId: v.optional(v.id("messages")),
    replyToSender: v.optional(v.string()),
    replyToText: v.optional(v.string()),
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

    // Створюємо повідомлення в базі разом із даними цитування
    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      imageUrl,
      storageId: args.storageId,
      content: trimmedCaption,
      replyToId: args.replyToId,
      replyToSender: args.replyToSender,
      replyToText: args.replyToText,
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

    // Надсилаємо push-сповіщення про нове фото іншим користувачам
    await ctx.scheduler.runAfter(0, internal.push.sendMessagePush, {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      preview: trimmedCaption ? `📷 Фото: ${trimmedCaption}` : "📷 Фото",
    });

    return messageId;
  },
});

/**
 * Відправка голосового повідомлення
 */
export const sendAudioMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    audioStorageId: v.id("_storage"),
    audioDuration: v.number(),
    replyToId: v.optional(v.id("messages")),
    replyToSender: v.optional(v.string()),
    replyToText: v.optional(v.string()),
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

    // Отримуємо публічне посилання на аудіофайл зі сховища
    const audioUrl = await ctx.storage.getUrl(args.audioStorageId);
    if (!audioUrl) {
      throw new Error("Не вдалося отримати URL аудіофайлу");
    }

    const senderName = user.name ?? user.email ?? "Користувач";

    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      audioUrl,
      audioStorageId: args.audioStorageId,
      audioDuration: args.audioDuration,
      replyToId: args.replyToId,
      replyToSender: args.replyToSender,
      replyToText: args.replyToText,
    });

    // Оновлюємо інформацію про останнє повідомлення в кімнаті
    await ctx.db.patch(args.chatRoomId, {
      lastMessage: formatLastMessage({ senderName, audioUrl }),
      lastMessageAt: Date.now(),
    });

    // Надсилаємо push-сповіщення про голосове повідомлення
    await ctx.scheduler.runAfter(0, internal.push.sendMessagePush, {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      preview: "🎤 Голосове повідомлення",
    });

    return messageId;
  },
});

/**
 * Надсилає відеоповідомлення у кружечку (Video Note) в чат-кімнату
 */
export const sendVideoNoteMessage = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
    videoStorageId: v.id("_storage"),
    videoDuration: v.number(),
    replyToId: v.optional(v.id("messages")),
    replyToSender: v.optional(v.string()),
    replyToText: v.optional(v.string()),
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

    // Отримуємо публічний URL відео з Convex Storage
    const videoUrl = await ctx.storage.getUrl(args.videoStorageId);
    if (!videoUrl) {
      throw new Error("Не вдалося отримати URL відеофайлу");
    }

    const senderName = user.name ?? user.email ?? "Користувач";

    const messageId = await ctx.db.insert("messages", {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      senderPhoto: user.image,
      videoUrl,
      videoStorageId: args.videoStorageId,
      videoDuration: args.videoDuration,
      isVideoNote: true,
      replyToId: args.replyToId,
      replyToSender: args.replyToSender,
      replyToText: args.replyToText,
    });

    // Оновлюємо інформацію про останнє повідомлення в кімнаті
    await ctx.db.patch(args.chatRoomId, {
      lastMessage: formatLastMessage({ senderName, videoUrl }),
      lastMessageAt: Date.now(),
    });

    // Надсилаємо push-сповіщення про відеокружечок
    await ctx.scheduler.runAfter(0, internal.push.sendMessagePush, {
      chatRoomId: args.chatRoomId,
      senderId: userId,
      senderName,
      preview: "🎬 Відеокружечок",
    });

    return messageId;
  },
});
