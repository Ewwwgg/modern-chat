// app/chat/[id].tsx
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
  Alert,
  type AlertButton,
} from "react-native";
import { useState, useRef, useEffect } from "react";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const flatListRef = useRef<FlatList>(null);

  const roomId = id as Id<"chatRooms">;
  const room = useQuery(api.rooms.getRoom, { roomId });
  const messages = useQuery(api.messages.listMessages, { chatRoomId: roomId });
  const currentUser = useQuery(api.users.currentUser);
  const sendMessage = useMutation(api.messages.sendMessage);
  const editMessage = useMutation(api.messages.editMessage);
  const deleteMessage = useMutation(api.messages.deleteMessage);

  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<Id<"messages"> | null>(null);

  // Автоматичне прокручування вниз при нових повідомленнях
  useEffect(() => {
    if (messages && messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages?.length]);

  // Скасування режиму редагування
  const cancelEditing = () => {
    setEditingMessageId(null);
    setInputText("");
  };

  // Відправка нового повідомлення або збереження відредагованого
  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || isSending) return;

    setIsSending(true);
    try {
      if (editingMessageId) {
        await editMessage({
          messageId: editingMessageId,
          content: text,
        });
        setEditingMessageId(null);
      } else {
        await sendMessage({
          chatRoomId: roomId,
          content: text,
        });
      }
      setInputText("");
    } catch (error) {
      console.error("Error sending message", error);
      Alert.alert(
        "Помилка",
        editingMessageId
          ? "Не вдалося зберегти зміни"
          : "Не вдалося надіслати повідомлення"
      );
    } finally {
      setIsSending(false);
    }
  };

  // Підтвердження видалення повідомлення
  const confirmDelete = (messageId: Id<"messages">) => {
    Alert.alert(
      "Видалити повідомлення",
      "Ви впевнені, що хочете видалити це повідомлення?",
      [
        { text: "Скасувати", style: "cancel" },
        {
          text: "Видалити",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteMessage({ messageId });
              if (editingMessageId === messageId) {
                cancelEditing();
              }
            } catch (error) {
              console.error("Error deleting message", error);
              Alert.alert("Помилка", "Не вдалося видалити повідомлення");
            }
          },
        },
      ]
    );
  };

  // Меню дій над власним повідомленням (довге натискання)
  const handleMessageLongPress = (message: Doc<"messages">) => {
    const isMe = currentUser && message.senderId === currentUser._id;
    if (!isMe) return;

    const actions: AlertButton[] = [];

    if (message.content) {
      actions.push({
        text: "Редагувати",
        onPress: () => {
          setEditingMessageId(message._id);
          setInputText(message.content ?? "");
        },
      });
    }

    actions.push({
      text: "Видалити",
      style: "destructive",
      onPress: () => confirmDelete(message._id),
    });

    actions.push({ text: "Скасувати", style: "cancel" });

    Alert.alert("Дії з повідомленням", "Оберіть дію:", actions);
  };

  const formatTime = (timestamp?: number) => {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  if (!room) {
    return (
      <View className="flex-1 bg-surface justify-center items-center">
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
      className="flex-1 bg-surface"
    >
      <Stack.Screen
        options={{
          title: room.title,
          headerRight: () => (
            <TouchableOpacity
              onPress={() => router.push(`/settings/${roomId}`)}
              className="p-1"
            >
              <Ionicons
                name="information-circle-outline"
                size={24}
                color={COLORS.white}
              />
            </TouchableOpacity>
          ),
        }}
      />

      {/* Список повідомлень */}
      {messages === undefined ? (
        <View className="flex-1 justify-center items-center">
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item._id}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingVertical: 16,
            gap: 12,
          }}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center py-20">
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={40}
                color={COLORS.textMuted}
              />
              <Text className="text-textMuted text-sm mt-2 text-center">
                Повідомлень ще немає. Напишіть першим!
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isMe = currentUser && item.senderId === currentUser._id;

            return (
              <View
                className={`flex-row items-end gap-2 ${
                  isMe ? "justify-end" : "justify-start"
                }`}
              >
                {!isMe && (
                  <View className="w-7 h-7 rounded-full bg-secondary border border-surfaceLight items-center justify-center mb-1">
                    {item.senderPhoto ? (
                      <Image
                        source={{ uri: item.senderPhoto }}
                        className="w-full h-full rounded-full"
                      />
                    ) : (
                      <Text className="text-textMuted text-xs font-bold">
                        {item.senderName[0]?.toUpperCase() ?? "U"}
                      </Text>
                    )}
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.85}
                  onLongPress={
                    isMe ? () => handleMessageLongPress(item) : undefined
                  }
                  delayLongPress={300}
                  className={`max-w-[78%] px-4 py-2.5 rounded-2xl ${
                    isMe
                      ? "bg-primary rounded-br-none"
                      : "bg-secondary border border-surfaceLight rounded-bl-none"
                  }`}
                >
                  {!isMe && (
                    <Text className="text-primary text-xs font-bold mb-1">
                      {item.senderName}
                    </Text>
                  )}
                  <Text className="text-white text-base leading-5">
                    {item.content}
                  </Text>
                  <View className="flex-row items-center justify-end gap-1 mt-1">
                    {item.isEdited && (
                      <Text
                        className={`text-[10px] italic ${
                          isMe ? "text-white/70" : "text-textMuted"
                        }`}
                      >
                        (ред.)
                      </Text>
                    )}
                    <Text
                      className={`text-[10px] ${
                        isMe ? "text-white/70" : "text-textMuted"
                      }`}
                    >
                      {formatTime(item._creationTime)}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}

      {/* Панель активного редагування повідомлення */}
      {editingMessageId && (
        <View className="flex-row items-center justify-between px-4 py-2 bg-secondary border-t border-surfaceLight">
          <View className="flex-row items-center flex-1 mr-2">
            <Ionicons
              name="pencil"
              size={14}
              color={COLORS.primary}
              style={{ marginRight: 6 }}
            />
            <Text className="text-white text-xs font-semibold">
              Редагування повідомлення
            </Text>
          </View>
          <TouchableOpacity onPress={cancelEditing} hitSlop={8} className="p-1">
            <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {/* Панель введення повідомлення */}
      <View
        style={{ paddingBottom: Math.max(insets.bottom, 10) }}
        className="px-4 py-2 bg-surface border-t border-surfaceLight flex-row items-end gap-2"
      >
        <TextInput
          className="flex-1 bg-secondary border border-surfaceLight rounded-2xl px-4 py-2.5 text-white text-base max-h-28 min-h-[42px]"
          placeholder={
            editingMessageId ? "Змініть текст..." : "Повідомлення..."
          }
          placeholderTextColor={COLORS.textMuted}
          value={inputText}
          onChangeText={setInputText}
          multiline
        />

        <TouchableOpacity
          onPress={handleSend}
          disabled={!inputText.trim() || isSending}
          className={`w-11 h-11 rounded-2xl items-center justify-center ${
            inputText.trim() && !isSending ? "bg-primary" : "bg-secondary"
          }`}
          activeOpacity={0.8}
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name={editingMessageId ? "checkmark" : "send"}
              size={18}
              color={inputText.trim() ? "#FFFFFF" : COLORS.textMuted}
            />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
