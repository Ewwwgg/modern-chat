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
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { fetch } from "expo/fetch";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { TypingDots } from "@/components/TypingDots";

const TYPING_TIMEOUT_MS = 3000;
const TYPING_THROTTLE_MS = 1500;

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
  const generateUploadUrl = useMutation(api.messages.generateUploadUrl);
  const sendMediaMessage = useMutation(api.messages.sendMediaMessage);
  const typingIndicators = useQuery(api.typing.getTypingUsers, {
    chatRoomId: roomId,
  });
  const setTyping = useMutation(api.typing.setTyping);
  const clearTyping = useMutation(api.typing.clearTyping);

  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<Id<"messages"> | null>(null);
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const lastTypingSentRef = useRef(0);

  // Автоматичне прокручування вниз при нових повідомленнях
  useEffect(() => {
    if (messages && messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages?.length]);

  // Показуємо індикатор набору та автоматично приховуємо його через 3 с,
  // навіть якщо інші користувачі більше не надсилають нових запитів
  useEffect(() => {
    if (!typingIndicators) return;

    // Компенсуємо можливу розбіжність між годинником пристрою та сервером
    const clockOffset = typingIndicators.now - Date.now();

    const getActiveNames = () => {
      const serverNow = Date.now() + clockOffset;
      return typingIndicators.users
        .filter((user) => serverNow - user.lastTypedAt < TYPING_TIMEOUT_MS)
        .map((user) => user.userName);
    };

    const initialNames = getActiveNames();
    setTypingUsers(initialNames);

    if (initialNames.length === 0) return;

    const interval = setInterval(() => {
      const activeNames = getActiveNames();
      setTypingUsers(activeNames);
      if (activeNames.length === 0) {
        clearInterval(interval);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [typingIndicators]);

  // Очищаємо індикатор набору при виході з кімнати
  useEffect(() => {
    return () => {
      clearTyping({ chatRoomId: roomId }).catch(() => {});
    };
  }, [clearTyping, roomId]);

  // Скасування режиму редагування
  const cancelEditing = () => {
    setEditingMessageId(null);
    setInputText("");
  };

  // Введення тексту з тротлінгом запитів (не частіше одного разу на 1.5 с)
  const handleTextChange = (text: string) => {
    setInputText(text);

    // Під час редагування повідомлення не сповіщаємо про набір нового тексту
    if (editingMessageId) return;
    if (!text.trim()) return;

    const now = Date.now();
    if (now - lastTypingSentRef.current > TYPING_THROTTLE_MS) {
      lastTypingSentRef.current = now;
      setTyping({ chatRoomId: roomId }).catch(() => {});
    }
  };

  // Вибір зображення з галереї телефону
  const pickImage = async () => {
    if (isSending) return;

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Немає доступу до галереї",
          "Дозвольте доступ до медіатеки, щоб надіслати зображення."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setSelectedImageUri(result.assets[0].uri);
      }
    } catch (error) {
      console.error("Error picking image", error);
      Alert.alert("Помилка", "Не вдалося вибрати зображення");
    }
  };

  // Завантаження зображення у Convex Storage
  const uploadImage = async (uri: string) => {
    const uploadUrl = await generateUploadUrl();
    const file = new File(uri);

    const uploadResponse = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "image/jpeg" },
      body: file,
    });

    if (!uploadResponse.ok) {
      throw new Error(`Upload failed with status ${uploadResponse.status}`);
    }

    const { storageId } = (await uploadResponse.json()) as {
      storageId: Id<"_storage">;
    };
    return storageId;
  };

  // Відправка нового повідомлення або збереження відредагованого
  const handleSend = async () => {
    const text = inputText.trim();
    if (isSending) return;
    if (editingMessageId ? !text : !text && !selectedImageUri) return;

    setIsSending(true);
    try {
      if (editingMessageId) {
        await editMessage({
          messageId: editingMessageId,
          content: text,
        });
        setEditingMessageId(null);
        setInputText("");
      } else if (selectedImageUri) {
        // Завантажуємо фото в Convex Storage та надсилаємо медіа-повідомлення
        const storageId = await uploadImage(selectedImageUri);
        await sendMediaMessage({
          chatRoomId: roomId,
          storageId,
          caption: text || undefined,
        });
        setSelectedImageUri(null);
        setInputText("");
      } else {
        await sendMessage({
          chatRoomId: roomId,
          content: text,
        });
        setInputText("");
      }

      // Після успішного надсилання прибираємо індикатор набору
      lastTypingSentRef.current = 0;
      clearTyping({ chatRoomId: roomId }).catch(() => {});
    } catch (error) {
      console.error("Error sending message", error);
      Alert.alert(
        "Помилка",
        editingMessageId
          ? "Не вдалося зберегти зміни"
          : selectedImageUri
          ? "Не вдалося надіслати зображення"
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
          setSelectedImageUri(null);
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

  const canSend = editingMessageId
    ? inputText.trim().length > 0
    : inputText.trim().length > 0 || !!selectedImageUri;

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
                  {item.imageUrl ? (
                    <TouchableOpacity
                      activeOpacity={0.9}
                      onPress={() => setFullscreenImage(item.imageUrl ?? null)}
                      onLongPress={
                        isMe ? () => handleMessageLongPress(item) : undefined
                      }
                      delayLongPress={300}
                    >
                      <Image
                        source={{ uri: item.imageUrl }}
                        className="w-56 h-56 rounded-xl mb-1 bg-surface"
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ) : null}
                  {item.content ? (
                    <Text className="text-white text-base leading-5">
                      {item.content}
                    </Text>
                  ) : null}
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

      {/* Індикатор набору тексту іншими користувачами */}
      {typingUsers.length > 0 && <TypingDots typingUsers={typingUsers} />}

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

      {/* Прев'ю вибраного зображення перед відправкою */}
      {selectedImageUri && (
        <View className="flex-row items-center px-4 py-2 bg-secondary border-t border-surfaceLight">
          <Image
            source={{ uri: selectedImageUri }}
            className="w-12 h-12 rounded-lg mr-3"
          />
          <View className="flex-1 mr-2">
            <Text className="text-white text-xs font-semibold">
              {isSending ? "Завантаження фото..." : "Фото додано до відправки"}
            </Text>
            <Text className="text-textMuted text-[10px] mt-0.5">
              {isSending
                ? "Зачекайте, триває завантаження"
                : "Додайте підпис або надішліть як є"}
            </Text>
          </View>
          {isSending ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <TouchableOpacity
              onPress={() => setSelectedImageUri(null)}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={22} color={COLORS.danger} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Панель введення повідомлення */}
      <View
        style={{ paddingBottom: Math.max(insets.bottom, 10) }}
        className="px-4 py-2 bg-surface border-t border-surfaceLight flex-row items-end gap-2"
      >
        <TouchableOpacity
          onPress={pickImage}
          disabled={isSending || editingMessageId !== null}
          className={`w-11 h-11 rounded-2xl items-center justify-center bg-secondary border border-surfaceLight ${
            isSending || editingMessageId ? "opacity-40" : ""
          }`}
          activeOpacity={0.8}
        >
          <Ionicons name="image-outline" size={20} color={COLORS.primary} />
        </TouchableOpacity>

        <TextInput
          className="flex-1 bg-secondary border border-surfaceLight rounded-2xl px-4 py-2.5 text-white text-base max-h-28 min-h-[42px]"
          placeholder={
            editingMessageId
              ? "Змініть текст..."
              : selectedImageUri
              ? "Додайте підпис до фото..."
              : "Повідомлення..."
          }
          placeholderTextColor={COLORS.textMuted}
          value={inputText}
          onChangeText={handleTextChange}
          multiline
        />

        <TouchableOpacity
          onPress={handleSend}
          disabled={!canSend || isSending}
          className={`w-11 h-11 rounded-2xl items-center justify-center ${
            canSend && !isSending ? "bg-primary" : "bg-secondary"
          }`}
          activeOpacity={0.8}
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name={editingMessageId ? "checkmark" : "send"}
              size={18}
              color={canSend ? "#FFFFFF" : COLORS.textMuted}
            />
          )}
        </TouchableOpacity>
      </View>

      {/* Повноекранний переглядач зображення */}
      <ImageViewerModal
        visible={!!fullscreenImage}
        imageUrl={fullscreenImage}
        onClose={() => setFullscreenImage(null)}
      />
    </KeyboardAvoidingView>
  );
}
