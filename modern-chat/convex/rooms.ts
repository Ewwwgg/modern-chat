// convex/rooms.ts
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

/**
 * Отримання списку всіх кімнат
 */
export const listRooms = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("chatRooms").order("desc").collect();
  },
});

/**
 * Отримання інформації про конкретну кімнату
 */
export const getRoom = query({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.roomId);
  },
});

/**
 * Створення нової кімнати
 */
export const createRoom = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const roomId = await ctx.db.insert("chatRooms", {
      title: args.title.trim(),
      description: args.description?.trim(),
      creatorId: userId,
      lastMessageAt: Date.now(),
    });

    return roomId;
  },
});

/**
 * Видалення кімнати (тільки автором) разом із повідомленнями
 */
export const deleteRoom = mutation({
  args: { roomId: v.id("chatRooms") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Unauthorized: Потрібна авторизація");
    }

    const room = await ctx.db.get(args.roomId);
    if (!room) {
      throw new Error("Room not found: Кімнату не знайдено");
    }

    if (room.creatorId !== userId) {
      throw new Error("Forbidden: Тільки автор може видалити цю кімнату");
    }

    // Видаляємо всі повідомлення, що належали цій кімнаті
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_chat_room", (q) => q.eq("chatRoomId", args.roomId))
      .collect();

    for (const message of messages) {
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
        .withIndex("by_message", (q) => q.eq("messageId", message._id))
        .collect();

      for (const reaction of reactions) {
        await ctx.db.delete(reaction._id);
      }

      await ctx.db.delete(message._id);
    }

    // Видаляємо індикатори набору тексту цієї кімнати
    const typingIndicators = await ctx.db
      .query("typingIndicators")
      .withIndex("by_room", (q) => q.eq("chatRoomId", args.roomId))
      .collect();

    for (const indicator of typingIndicators) {
      await ctx.db.delete(indicator._id);
    }

    // Видаляємо саму кімнату
    await ctx.db.delete(args.roomId);
  },
});
