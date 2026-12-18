// app/(app)/profile.tsx
import { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  ScrollView,
  Switch,
  Linking,
  Platform,
} from "react-native";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";
import { EditProfileModal } from "@/components/EditProfileModal";
import { usePushNotifications } from "@/components/PushNotificationsProvider";

export default function ProfileScreen() {
  const router = useRouter();
  const currentUser = useQuery(api.users.currentUser);
  const { signOut } = useAuthActions();
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const {
    status: pushStatus,
    errorMessage: pushError,
    enabled: pushEnabled,
    isBusy: pushBusy,
    enableNotifications,
    disableNotifications,
    unregisterDevice,
  } = usePushNotifications();

  // Завантажуємо розширені дані та статистику
  const profileDetails = useQuery(
    api.users.getUserProfile,
    currentUser?._id ? { userId: currentUser._id } : "skip"
  );

  const handleSignOut = () => {
    Alert.alert("Вихід з акаунта", "Ви дійсно бажаєте вийти з Modern Chat?", [
      { text: "Скасувати", style: "cancel" },
      {
        text: "Вийти",
        style: "destructive",
        onPress: async () => {
          // Прибираємо токен пристрою, щоб не надсилати сповіщення після виходу
          await unregisterDevice();
          await signOut();
          router.replace("/(auth)/login");
        },
      },
    ]);
  };

  // Перемикач push-сповіщень у профілі
  const handleToggleNotifications = async (value: boolean) => {
    if (!value) {
      await disableNotifications();
      return;
    }

    const result = await enableNotifications();
    if (!result) return;

    if (result.status === "denied") {
      Alert.alert(
        "Дозвіл не надано",
        "Сповіщення заблоковано в налаштуваннях пристрою. Дозвольте їх для Modern Chat, щоб отримувати нові повідомлення.",
        [
          { text: "Скасувати", style: "cancel" },
          {
            text: "Відкрити налаштування",
            onPress: () => {
              Linking.openSettings().catch(() => {});
            },
          },
        ]
      );
    } else if (result.status === "unsupported") {
      Alert.alert("Push-сповіщення недоступні", result.reason);
    } else if (result.status === "error") {
      Alert.alert("Помилка push-сповіщень", result.message);
    }
  };

  const pushSubtitle = !pushEnabled
    ? Platform.OS === "web"
      ? "Недоступно у веб-версії"
      : "Вимкнено"
    : pushStatus === "loading"
    ? "Реєстрація пристрою..."
    : pushStatus === "granted"
    ? "Увімкнено — сповіщення надходитимуть на цей пристрій"
    : pushStatus === "denied"
    ? "Дозвіл заблоковано в системі. Увімкніть у налаштуваннях пристрою."
    : pushStatus === "unsupported"
    ? pushError ?? "Потрібен development build"
    : pushStatus === "error"
    ? pushError ?? "Не вдалося зареєструвати пристрій"
    : "Сповіщення про нові повідомлення";

  if (currentUser === undefined || profileDetails === undefined) {
    return (
      <View className="flex-1 bg-surface justify-center items-center">
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ padding: 20 }}
    >
      {/* Шапка профілю */}
      <View className="items-center mt-4 mb-6">
        <View className="w-28 h-28 rounded-full bg-secondary border-4 border-primary/40 items-center justify-center overflow-hidden mb-3">
          {currentUser?.image ? (
            <Image
              source={{ uri: currentUser.image }}
              className="w-full h-full"
              resizeMode="cover"
            />
          ) : (
            <Ionicons name="person" size={54} color={COLORS.primary} />
          )}
        </View>

        <Text className="text-white text-2xl font-bold">
          {currentUser?.name ?? "Користувач"}
        </Text>

        {currentUser?.username && (
          <Text className="text-primary text-sm font-semibold mt-0.5">
            @{currentUser.username}
          </Text>
        )}

        <Text className="text-textMuted text-xs mt-1">{currentUser?.email}</Text>

        {/* Статус / Bio */}
        {currentUser?.bio ? (
          <View className="mt-3 px-4 py-2 bg-secondary rounded-xl border border-surfaceLight max-w-[90%]">
            <Text className="text-white/90 text-sm text-center italic">
              {currentUser.bio}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Блок статистики активності */}
      <View className="flex-row gap-3 mb-6">
        <View className="flex-1 bg-secondary border border-surfaceLight rounded-2xl p-4 items-center">
          <View className="w-10 h-10 rounded-full bg-primary/20 items-center justify-center mb-2">
            <Ionicons
              name="chatbubble-ellipses"
              size={20}
              color={COLORS.primary}
            />
          </View>
          <Text className="text-white text-xl font-bold">
            {profileDetails?.stats.messagesCount ?? 0}
          </Text>
          <Text className="text-textMuted text-xs mt-0.5">Повідомлень</Text>
        </View>

        <View className="flex-1 bg-secondary border border-surfaceLight rounded-2xl p-4 items-center">
          <View className="w-10 h-10 rounded-full bg-purple-500/20 items-center justify-center mb-2">
            <Ionicons name="folder" size={20} color="#A855F7" />
          </View>
          <Text className="text-white text-xl font-bold">
            {profileDetails?.stats.roomsCreatedCount ?? 0}
          </Text>
          <Text className="text-textMuted text-xs mt-0.5">Створено кімнат</Text>
        </View>
      </View>

      {/* Push-сповіщення */}
      <View className="bg-secondary border border-surfaceLight rounded-2xl p-4 mb-6">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center flex-1 mr-3">
            <View className="w-10 h-10 rounded-full bg-primary/20 items-center justify-center mr-3">
              <Ionicons
                name="notifications-outline"
                size={20}
                color={COLORS.primary}
              />
            </View>
            <View className="flex-1">
              <Text className="text-white text-base font-semibold">
                Push-сповіщення
              </Text>
              <Text className="text-textMuted text-xs mt-0.5">
                {pushSubtitle}
              </Text>
            </View>
          </View>
          <Switch
            value={pushEnabled && Platform.OS !== "web"}
            onValueChange={handleToggleNotifications}
            disabled={
              pushBusy || pushStatus === "loading" || Platform.OS === "web"
            }
            trackColor={{ false: COLORS.surfaceLight, true: COLORS.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        {pushEnabled && pushStatus === "denied" && Platform.OS !== "web" && (
          <TouchableOpacity
            onPress={() => {
              Linking.openSettings().catch(() => {});
            }}
            className="flex-row items-center justify-center mt-3 bg-primary/20 border border-primary/40 rounded-xl py-2.5 px-3 active:opacity-80"
            activeOpacity={0.8}
          >
            <Ionicons
              name="settings-outline"
              size={16}
              color={COLORS.primary}
              style={{ marginRight: 6 }}
            />
            <Text className="text-primary text-xs font-semibold">
              Відкрити налаштування
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Дії з акаунтом */}
      <View className="gap-3">
        <TouchableOpacity
          onPress={() => setIsEditModalOpen(true)}
          className="flex-row items-center justify-center bg-primary rounded-2xl py-3.5 px-4 active:opacity-80"
          activeOpacity={0.8}
        >
          <Ionicons
            name="create-outline"
            size={20}
            color="#FFFFFF"
            style={{ marginRight: 8 }}
          />
          <Text className="text-white font-bold text-base">
            Редагувати профіль
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleSignOut}
          className="flex-row items-center justify-center bg-danger/10 border border-danger/30 rounded-2xl py-3.5 px-4 active:opacity-80"
          activeOpacity={0.8}
        >
          <Ionicons
            name="log-out-outline"
            size={20}
            color={COLORS.danger}
            style={{ marginRight: 8 }}
          />
          <Text className="text-danger font-bold text-base">
            Вийти з акаунта
          </Text>
        </TouchableOpacity>
      </View>

      {/* Модальне вікно редагування */}
      <EditProfileModal
        visible={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        currentUser={currentUser}
      />
    </ScrollView>
  );
}
