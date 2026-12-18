// convex/typing.ts
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

const TYPING_TIMEOUT_MS = 3000; // 3 секунди тайм-аут набору тексту

/**
 * Оновлює мітку часу набору тексту для поточного користувача
 */
export const setTyping = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;

    const user = await ctx.db.get(userId);
    if (!user) return;

    const room = await ctx.db.get(args.chatRoomId);
    if (!room) return;

    // Шукаємо існуючий запис користувача для цієї кімнати
    const existing = await ctx.db
      .query("typingIndicators")
      .withIndex("by_user_and_room", (q) =>
        q.eq("userId", userId).eq("chatRoomId", args.chatRoomId)
      )
      .first();

    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, { lastTypedAt: now });
    } else {
      await ctx.db.insert("typingIndicators", {
        chatRoomId: args.chatRoomId,
        userId,
        userName: user.name ?? user.email ?? "Співрозмовник",
        lastTypedAt: now,
      });
    }
  },
});

/**
 * Очищення індикатора набору тексту поточного користувача в кімнаті
 * (викликається після надсилання повідомлення та при виході з кімнати)
 */
export const clearTyping = mutation({
  args: {
    chatRoomId: v.id("chatRooms"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;

    const existing = await ctx.db
      .query("typingIndicators")
      .withIndex("by_user_and_room", (q) =>
        q.eq("userId", userId).eq("chatRoomId", args.chatRoomId)
      )
      .first();

    if (existing) {
      await ctx.db.delete(existing._id);
    }
  },
});

/**
 * Отримує користувачів, які зараз друкують у кімнаті (крім поточного).
 * Повертає також серверний час `now`, щоб клієнт міг коректно приховати
 * індикатор через 3 секунди навіть без нових запитів.
 */
export const getTypingUsers = query({
  args: {
    chatRoomId: v.id("chatRooms"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const now = Date.now();
    const threshold = now - TYPING_TIMEOUT_MS;

    const indicators = await ctx.db
      .query("typingIndicators")
      .withIndex("by_room", (q) => q.eq("chatRoomId", args.chatRoomId))
      .collect();

    const users = indicators
      .filter((ind) => ind.userId !== userId && ind.lastTypedAt > threshold)
      .map((ind) => ({
        userId: ind.userId,
        userName: ind.userName,
        lastTypedAt: ind.lastTypedAt,
      }));

    return { now, users };
  },
});
