// components/EditProfileModal.tsx
import { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { fetch } from "expo/fetch";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  currentUser: {
    name?: string;
    username?: string;
    bio?: string;
    image?: string;
  } | null;
};

export function EditProfileModal({ visible, onClose, currentUser }: Props) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateUserProfile = useMutation(api.users.updateUserProfile);
  const generateAvatarUploadUrl = useMutation(
    api.users.generateAvatarUploadUrl
  );

  // Заповнюємо поля актуальними даними при відкритті модального вікна
  useEffect(() => {
    if (visible && currentUser) {
      setName(currentUser.name ?? "");
      setUsername(currentUser.username ?? "");
      setBio(currentUser.bio ?? "");
      setAvatarUri(currentUser.image ?? null);
    }
  }, [visible, currentUser]);

  // Вибір нового фото профілю з галереї
  const pickAvatar = async () => {
    if (isSubmitting) return;

    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Потрібен доступ",
          "Дозвольте додатку доступ до галереї для вибору фото."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setAvatarUri(result.assets[0].uri);
      }
    } catch (error) {
      console.error("Error picking avatar", error);
      Alert.alert("Помилка", "Не вдалося вибрати аватар");
    }
  };

  // Збереження змін профілю (з завантаженням нового аватара у Convex Storage)
  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert("Помилка", "Ім'я не може бути порожнім");
      return;
    }
    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      let newStorageId: Id<"_storage"> | undefined;

      // Якщо вибрано новий локальний файл аватара — завантажуємо у сховище
      if (avatarUri && avatarUri !== currentUser?.image) {
        const uploadUrl = await generateAvatarUploadUrl();
        const file = new File(avatarUri);

        const uploadResult = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "image/jpeg" },
          body: file,
        });

        if (!uploadResult.ok) {
          throw new Error("Не вдалося завантажити фото");
        }

        const { storageId } = (await uploadResult.json()) as {
          storageId: Id<"_storage">;
        };
        newStorageId = storageId;
      }

      await updateUserProfile({
        name: name.trim(),
        username: username.trim() || undefined,
        bio: bio.trim() || undefined,
        avatarStorageId: newStorageId,
      });

      Alert.alert("Успіх", "Профіль успішно оновлено!");
      onClose();
    } catch (error) {
      console.error("Error updating profile", error);
      Alert.alert(
        "Помилка",
        error instanceof Error
          ? error.message
          : "Не вдалося оновити профіль"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 justify-end bg-black/70"
      >
        <View className="bg-surface rounded-t-3xl border-t border-surfaceLight max-h-[90%] p-6">
          {/* Заголовок модального вікна */}
          <View className="flex-row items-center justify-between pb-4 border-b border-surfaceLight">
            <Text className="text-white text-lg font-bold">
              Редагувати профіль
            </Text>
            <TouchableOpacity
              onPress={onClose}
              disabled={isSubmitting}
              hitSlop={8}
            >
              <Ionicons name="close" size={24} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            className="mt-4"
            keyboardShouldPersistTaps="handled"
          >
            {/* Вибір фото профілю */}
            <View className="items-center my-4">
              <TouchableOpacity
                onPress={pickAvatar}
                disabled={isSubmitting}
                className="relative"
                activeOpacity={0.8}
              >
                <View className="w-24 h-24 rounded-full bg-secondary border-2 border-primary/50 overflow-hidden items-center justify-center">
                  {avatarUri ? (
                    <Image
                      source={{ uri: avatarUri }}
                      className="w-full h-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <Ionicons name="person" size={44} color={COLORS.primary} />
                  )}
                </View>
                <View className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary items-center justify-center border-2 border-surface">
                  <Ionicons name="camera" size={16} color="#FFFFFF" />
                </View>
              </TouchableOpacity>
              <Text className="text-primary text-xs font-semibold mt-2">
                Змінити фотографію
              </Text>
            </View>

            {/* Поле: Ім'я */}
            <View className="mb-4">
              <Text className="text-textMuted text-xs font-semibold uppercase mb-1.5">
                Ім'я користувача *
              </Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Ваше повне ім'я"
                placeholderTextColor={COLORS.textMuted}
                editable={!isSubmitting}
                className="bg-secondary border border-surfaceLight rounded-xl px-4 py-3 text-white text-base"
              />
            </View>

            {/* Поле: Нікнейм */}
            <View className="mb-4">
              <Text className="text-textMuted text-xs font-semibold uppercase mb-1.5">
                Нікнейм (@username)
              </Text>
              <TextInput
                value={username}
                onChangeText={setUsername}
                placeholder="alex_dev"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
                editable={!isSubmitting}
                className="bg-secondary border border-surfaceLight rounded-xl px-4 py-3 text-white text-base"
              />
            </View>

            {/* Поле: Статус / Bio */}
            <View className="mb-6">
              <Text className="text-textMuted text-xs font-semibold uppercase mb-1.5">
                Про себе (Статус)
              </Text>
              <TextInput
                value={bio}
                onChangeText={setBio}
                placeholder="Розробляю чудові додатки на React Native 🚀"
                placeholderTextColor={COLORS.textMuted}
                multiline
                numberOfLines={3}
                editable={!isSubmitting}
                className="bg-secondary border border-surfaceLight rounded-xl px-4 py-3 text-white text-base min-h-[80px]"
              />
            </View>

            {/* Кнопка збереження */}
            <TouchableOpacity
              onPress={handleSave}
              disabled={isSubmitting}
              className={`bg-primary rounded-xl py-3.5 items-center justify-center active:opacity-80 mb-6 ${
                isSubmitting ? "opacity-60" : ""
              }`}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-white font-bold text-base">
                  Зберегти зміни
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
