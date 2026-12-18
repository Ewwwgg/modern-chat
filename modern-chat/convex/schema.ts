// convex/schema.ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export default defineSchema({
  // Системні таблиці авторизації Convex Auth
  ...authTables,

  // Користувачі
  // Розширюємо таблицю users з authTables: ті самі поля та індекси,
  // які очікує Convex Auth (email, phone).
  // (Індекс by_email не додаємо: Convex забороняє два індекси на ті самі поля.)
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),

    // Кастомізація профілю
    username: v.optional(v.string()), // Унікальний нікнейм користувача (@username)
    bio: v.optional(v.string()), // Статус або короткий опис профілю
    avatarStorageId: v.optional(v.id("_storage")), // ID файлу аватарки в Convex Storage

    // Push-сповіщення: чи дозволено надсилати їх користувачу (за замовчуванням — так)
    pushNotificationsEnabled: v.optional(v.boolean()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"]),

  // Чат-кімнати
  chatRooms: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    creatorId: v.id("users"),
    lastMessage: v.optional(v.string()),
    lastMessageAt: v.optional(v.number()),
  }).index("by_creator", ["creatorId"]),

  // Повідомлення в кімнатах
  messages: defineTable({
    chatRoomId: v.id("chatRooms"),
    senderId: v.id("users"),
    senderName: v.string(),
    senderPhoto: v.optional(v.string()),
    content: v.optional(v.string()), // Текст повідомлення (опціональний для медіа)
    imageUrl: v.optional(v.string()), // Публічне посилання на зображення
    storageId: v.optional(v.id("_storage")), // ID файлу в Convex Storage
    isEdited: v.optional(v.boolean()), // Прапорець редагування

    // Дані цитованого повідомлення (відповідь / reply)
    replyToId: v.optional(v.id("messages")), // ID повідомлення, на яке відповідають
    replyToSender: v.optional(v.string()), // Ім'я автора оригінального повідомлення
    replyToText: v.optional(v.string()), // Текст або позначка "[Фото]" оригіналу

    // Голосові повідомлення
    audioUrl: v.optional(v.string()), // Публічне посилання на аудіофайл
    audioStorageId: v.optional(v.id("_storage")), // ID аудіофайлу в Convex Storage
    audioDuration: v.optional(v.number()), // Тривалість запису в секундах

    // Відеокружечки (Video Notes)
    videoUrl: v.optional(v.string()), // Публічне посилання на відеофайл
    videoStorageId: v.optional(v.id("_storage")), // ID відеофайлу в Convex Storage
    videoDuration: v.optional(v.number()), // Тривалість відео в секундах
    isVideoNote: v.optional(v.boolean()), // Прапорець "кружечок"
  }).index("by_chat_room", ["chatRoomId"]),

  // Реакції емодзі на повідомлення
  messageReactions: defineTable({
    messageId: v.id("messages"),
    userId: v.id("users"),
    emoji: v.string(), // наприклад "👍", "❤️", "🔥"
    createdAt: v.number(),
  })
    .index("by_message", ["messageId"])
    .index("by_message_and_user", ["messageId", "userId"]),

  // Push-токени пристроїв (Expo Push Token).
  // Один користувач може мати кілька пристроїв — кожен зі своїм токеном.
  pushTokens: defineTable({
    userId: v.id("users"),
    token: v.string(), // Expo Push Token: ExponentPushToken[...] / ExpoPushToken[...]
    platform: v.string(), // "ios" | "android"
    deviceName: v.optional(v.string()), // Назва або модель пристрою для відладки
    updatedAt: v.number(), // Час останнього оновлення токена
  })
    .index("by_user", ["userId"])
    .index("by_token", ["token"]),

  // Індикатори набору тексту ("Користувач друкує...")
  typingIndicators: defineTable({
    chatRoomId: v.id("chatRooms"),
    userId: v.id("users"),
    userName: v.string(),
    lastTypedAt: v.number(),
  })
    .index("by_room", ["chatRoomId"])
    .index("by_user_and_room", ["userId", "chatRoomId"]),
});
