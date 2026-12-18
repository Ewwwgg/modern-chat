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
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { fetch } from "expo/fetch";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { TypingDots } from "@/components/TypingDots";
import {
  SwipeableMessageItem,
  type MessageItemData,
} from "@/components/SwipeableMessageItem";
import { ReplyPreviewBar, type ReplyTarget } from "@/components/ReplyPreviewBar";
import { ReactionPickerModal } from "@/components/ReactionPickerModal";
import { VideoNoteRecorder } from "@/components/VideoNoteRecorder";

const TYPING_TIMEOUT_MS = 3000;
const TYPING_THROTTLE_MS = 1500;
// Кількість повідомлень в одній порції пагінації
const MESSAGES_PAGE_SIZE = 25;

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const roomId = id as Id<"chatRooms">;
  const room = useQuery(api.rooms.getRoom, { roomId });
  // Курсорна пагінація: найновіші повідомлення завантажуються першими (order desc)
  const {
    results: messages,
    status,
    loadMore,
  } = usePaginatedQuery(
    api.messages.getPaginatedMessages,
    { chatRoomId: roomId },
    { initialNumItems: MESSAGES_PAGE_SIZE }
  );
  const currentUser = useQuery(api.users.currentUser);
  const sendMessage = useMutation(api.messages.sendMessage);
  const editMessage = useMutation(api.messages.editMessage);
  const deleteMessage = useMutation(api.messages.deleteMessage);
  const generateUploadUrl = useMutation(api.messages.generateUploadUrl);
  const sendMediaMessage = useMutation(api.messages.sendMediaMessage);
  const sendAudioMessage = useMutation(api.messages.sendAudioMessage);
  const sendVideoNoteMessage = useMutation(api.messages.sendVideoNoteMessage);
  const toggleReaction = useMutation(api.reactions.toggleReaction);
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
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [reactionTargetId, setReactionTargetId] =
    useState<Id<"messages"> | null>(null);
  const [isVideoRecorderVisible, setIsVideoRecorderVisible] = useState(false);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const lastTypingSentRef = useRef(0);

  // Аудіорекордер для голосових повідомлень
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);

  // Довантаження старіших повідомлень при скролі вгору (інвертований список)
  const handleLoadMore = () => {
    if (status === "CanLoadMore") {
      loadMore(MESSAGES_PAGE_SIZE);
    }
  };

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

  // Початок відповіді на повідомлення (свайп або пункт меню «Відповісти»)
  const handleStartReply = (message: MessageItemData) => {
    setReplyTarget({
      messageId: message._id,
      senderName: message.senderName,
      text:
        message.content ||
        (message.imageUrl
          ? "📷 Фотографія"
          : message.videoUrl
          ? "🎬 Відеокружечок"
          : message.audioUrl
          ? "🎤 Голосове повідомлення"
          : ""),
    });
    // Відповідь і редагування взаємовиключні
    setEditingMessageId(null);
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

  // Завантаження аудіофайлу у Convex Storage
  const uploadAudio = async (uri: string) => {
    const uploadUrl = await generateUploadUrl();
    const file = new File(uri);

    const uploadResponse = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "audio/m4a" },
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
          replyToId: replyTarget
            ? (replyTarget.messageId as Id<"messages">)
            : undefined,
          replyToSender: replyTarget?.senderName,
          replyToText: replyTarget?.text,
        });
        setSelectedImageUri(null);
        setReplyTarget(null);
        setInputText("");
      } else {
        await sendMessage({
          chatRoomId: roomId,
          content: text,
          replyToId: replyTarget
            ? (replyTarget.messageId as Id<"messages">)
            : undefined,
          replyToSender: replyTarget?.senderName,
          replyToText: replyTarget?.text,
        });
        setReplyTarget(null);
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

  // Старт запису голосового повідомлення
  const startRecording = async () => {
    if (isSending) return;

    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Дозвіл не надано",
          "Для запису голосових повідомлень потрібен доступ до мікрофона."
        );
        return;
      }

      // Дозволяємо запис у аудіосесії (важливо для iOS)
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
    } catch (error) {
      console.error("Error starting recording", error);
      Alert.alert("Помилка", "Не вдалося розпочати запис аудіо.");
    }
  };

  // Скасування запису без надсилання
  const cancelRecording = async () => {
    try {
      await audioRecorder.stop();
    } catch (error) {
      console.error("Error cancelling recording", error);
    } finally {
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
  };

  // Зупинка запису та надсилання голосового повідомлення
  const stopAndSendRecording = async () => {
    if (isSending) return;

    try {
      const durationSeconds = Math.round(
        (recorderState.durationMillis || 0) / 1000
      );

      await audioRecorder.stop();
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      const uri = audioRecorder.uri;

      if (!uri) {
        Alert.alert("Помилка", "Не вдалося отримати аудіофайл.");
        return;
      }

      if (durationSeconds < 1) {
        Alert.alert(
          "Занадто коротке",
          "Голосове повідомлення занадто коротке."
        );
        return;
      }

      setIsSending(true);

      // 1. Завантажуємо аудіо у Convex Storage
      const audioStorageId = await uploadAudio(uri);

      // 2. Зберігаємо повідомлення в базі
      await sendAudioMessage({
        chatRoomId: roomId,
        audioStorageId,
        audioDuration: durationSeconds,
        replyToId: replyTarget
          ? (replyTarget.messageId as Id<"messages">)
          : undefined,
        replyToSender: replyTarget?.senderName,
        replyToText: replyTarget?.text,
      });

      setReplyTarget(null);
      lastTypingSentRef.current = 0;
      clearTyping({ chatRoomId: roomId }).catch(() => {});
    } catch (error) {
      console.error("Error sending voice message", error);
      Alert.alert("Помилка", "Не вдалося надіслати голосове повідомлення.");
    } finally {
      setIsSending(false);
    }
  };

  // Завантаження та надсилання відеокружечка у Convex Storage
  const handleSendVideoNote = async (videoUri: string, duration: number) => {
    const uploadUrl = await generateUploadUrl();
    const file = new File(videoUri);

    const uploadResponse = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "video/mp4" },
      body: file,
    });

    if (!uploadResponse.ok) {
      throw new Error(`Upload failed with status ${uploadResponse.status}`);
    }

    const { storageId } = (await uploadResponse.json()) as {
      storageId: Id<"_storage">;
    };

    await sendVideoNoteMessage({
      chatRoomId: roomId,
      videoStorageId: storageId,
      videoDuration: duration,
      replyToId: replyTarget
        ? (replyTarget.messageId as Id<"messages">)
        : undefined,
      replyToSender: replyTarget?.senderName,
      replyToText: replyTarget?.text,
    });

    setReplyTarget(null);
  };

  // Вибір емодзі у модальному вікні реакцій
  const handleSelectReaction = async (emoji: string) => {
    if (!reactionTargetId) return;
    try {
      await toggleReaction({ messageId: reactionTargetId, emoji });
    } catch (error) {
      console.error("Error toggling reaction", error);
      Alert.alert("Помилка", "Не вдалося встановити реакцію");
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

  // Меню дій над повідомленням (довге натискання): «Відповісти» доступне для всіх,
  // «Редагувати» / «Видалити» — лише для власних повідомлень
  const handleMessageLongPress = (message: MessageItemData) => {
    const isMe = currentUser && message.senderId === currentUser._id;

    const actions: AlertButton[] = [
      {
        text: "Відповісти",
        onPress: () => handleStartReply(message),
      },
      {
        text: "Реакція",
        onPress: () => setReactionTargetId(message._id),
      },
    ];

    if (isMe) {
      if (message.content) {
        actions.push({
          text: "Редагувати",
          onPress: () => {
            setEditingMessageId(message._id);
            setInputText(message.content ?? "");
            setSelectedImageUri(null);
            setReplyTarget(null);
          },
        });
      }

      actions.push({
        text: "Видалити",
        style: "destructive",
        onPress: () => confirmDelete(message._id),
      });
    }

    actions.push({ text: "Скасувати", style: "cancel" });

    Alert.alert("Дії з повідомленням", "Оберіть дію:", actions);
  };

  const canSend = editingMessageId
    ? inputText.trim().length > 0
    : inputText.trim().length > 0 || !!selectedImageUri;

  // Кнопка мікрофона показується, коли немає тексту, фото чи редагування
  const showMicButton =
    !editingMessageId && !inputText.trim() && !selectedImageUri;

  const recordingSeconds = Math.floor(
    (recorderState.durationMillis || 0) / 1000
  );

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

      {/* Список повідомлень (інвертований: найновіші внизу біля поля вводу) */}
      {status === "LoadingFirstPage" ? (
        <View className="flex-1 justify-center items-center">
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={messages}
          keyExtractor={(item) => item._id}
          inverted={true}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingVertical: 16,
            gap: 12,
          }}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            status === "LoadingMore" ? (
              <View className="py-4 items-center w-full">
                <ActivityIndicator size="small" color={COLORS.primary} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View className="items-center justify-center py-20">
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
          renderItem={({ item }) => (
            <SwipeableMessageItem
              item={item}
              isOwn={!!currentUser && item.senderId === currentUser._id}
              onLongPress={() => handleMessageLongPress(item)}
              onReply={handleStartReply}
              onImagePress={(url) => setFullscreenImage(url)}
              onAuthorPress={(authorId) => router.push(`/user/${authorId}`)}
            />
          )}
        />
      )}

      {/* Індикатор набору тексту іншими користувачами */}
      {typingUsers.length > 0 && <TypingDots typingUsers={typingUsers} />}

      {/* Панель активного цитування (Reply Bar) */}
      {replyTarget && (
        <ReplyPreviewBar
          replyTarget={replyTarget}
          onCancel={() => setReplyTarget(null)}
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
        {recorderState.isRecording ? (
          /* Інтерфейс активного запису голосового повідомлення */
          <View className="flex-1 flex-row items-center justify-between bg-secondary border border-surfaceLight rounded-2xl px-4 py-2.5">
            <View className="flex-row items-center gap-3">
              <View className="w-3 h-3 rounded-full bg-danger" />
              <Text className="text-white font-medium">
                Запис: {recordingSeconds} с
              </Text>
            </View>

            <View className="flex-row items-center gap-3">
              <TouchableOpacity
                onPress={cancelRecording}
                hitSlop={8}
                className="p-1.5 active:opacity-70"
              >
                <Ionicons name="trash-outline" size={22} color={COLORS.danger} />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={stopAndSendRecording}
                disabled={isSending}
                className="w-10 h-10 rounded-full bg-primary items-center justify-center active:opacity-80"
              >
                {isSending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="arrow-up" size={20} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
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
                  : replyTarget
                  ? `Відповідь для ${replyTarget.senderName}...`
                  : selectedImageUri
                  ? "Додайте підпис до фото..."
                  : "Повідомлення..."
              }
              placeholderTextColor={COLORS.textMuted}
              value={inputText}
              onChangeText={handleTextChange}
              multiline
            />

            {showMicButton ? (
              <View className="flex-row items-center gap-2">
                <TouchableOpacity
                  onPress={() => setIsVideoRecorderVisible(true)}
                  disabled={isSending}
                  className={`w-11 h-11 rounded-2xl items-center justify-center bg-secondary border border-surfaceLight ${
                    isSending ? "opacity-40" : ""
                  }`}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="videocam-outline"
                    size={20}
                    color={COLORS.primary}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={startRecording}
                  disabled={isSending}
                  className={`w-11 h-11 rounded-2xl items-center justify-center bg-secondary border border-surfaceLight ${
                    isSending ? "opacity-40" : ""
                  }`}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="mic-outline"
                    size={20}
                    color={COLORS.primary}
                  />
                </TouchableOpacity>
              </View>
            ) : (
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
            )}
          </>
        )}
      </View>

      {/* Модальне вікно вибору реакції */}
      <ReactionPickerModal
        visible={!!reactionTargetId}
        onClose={() => setReactionTargetId(null)}
        onSelectEmoji={handleSelectReaction}
      />

      {/* Модальне вікно запису відеокружечка */}
      <VideoNoteRecorder
        visible={isVideoRecorderVisible}
        onClose={() => setIsVideoRecorderVisible(false)}
        onSendVideo={handleSendVideoNote}
      />

      {/* Повноекранний переглядач зображення */}
      <ImageViewerModal
        visible={!!fullscreenImage}
        imageUrl={fullscreenImage}
        onClose={() => setFullscreenImage(null)}
      />
    </KeyboardAvoidingView>
  );
}
