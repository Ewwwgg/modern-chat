// components/VoiceMessagePlayer.tsx
import { View, Text, TouchableOpacity } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";

type Props = {
  audioUrl: string;
  duration?: number;
  isMyMessage?: boolean;
};

export function VoiceMessagePlayer({
  audioUrl,
  duration = 0,
  isMyMessage = false,
}: Props) {
  const player = useAudioPlayer(audioUrl);
  const status = useAudioPlayerStatus(player);

  const togglePlayPause = async () => {
    try {
      if (status.playing) {
        player.pause();
      } else {
        // Після завершення відтворення починаємо запис спочатку
        if (
          status.didJustFinish ||
          (status.duration > 0 && status.currentTime >= status.duration)
        ) {
          await player.seekTo(0);
        }
        player.play();
      }
    } catch (error) {
      console.error("Error toggling voice playback", error);
    }
  };

  const formatTime = (seconds: number) => {
    const total = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
    const mins = Math.floor(total / 60);
    const secs = Math.floor(total % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const effectiveDuration = status.duration > 0 ? status.duration : duration;
  const progress =
    effectiveDuration > 0
      ? Math.min(status.currentTime / effectiveDuration, 1)
      : 0;

  const timeTextClass = isMyMessage ? "text-white/80" : "text-textMuted";

  return (
    <View className="flex-row items-center gap-3 py-1 px-1 min-w-[210px]">
      {/* Кнопка Play / Pause */}
      <TouchableOpacity
        onPress={togglePlayPause}
        activeOpacity={0.8}
        className={`w-10 h-10 rounded-full items-center justify-center ${
          isMyMessage ? "bg-white" : "bg-primary"
        }`}
      >
        <Ionicons
          name={status.playing ? "pause" : "play"}
          size={20}
          color={isMyMessage ? COLORS.primary : "#FFFFFF"}
          style={{ marginLeft: status.playing ? 0 : 2 }}
        />
      </TouchableOpacity>

      {/* Шкала прогресу та таймер */}
      <View className="flex-1 justify-center">
        <View
          className={`h-1.5 rounded-full overflow-hidden mb-1.5 ${
            isMyMessage ? "bg-white/30" : "bg-surfaceLight"
          }`}
        >
          <View
            className={`h-full rounded-full ${
              isMyMessage ? "bg-white" : "bg-primary"
            }`}
            style={{ width: `${Math.min(progress * 100, 100)}%` }}
          />
        </View>

        <View className="flex-row justify-between items-center">
          <Text className={`text-xs ${timeTextClass}`}>
            {formatTime(status.currentTime || 0)}
          </Text>
          <Text className={`text-xs ${timeTextClass}`}>
            {formatTime(effectiveDuration)}
          </Text>
        </View>
      </View>

      {/* Іконка мікрофона */}
      <Ionicons
        name="mic"
        size={16}
        color={isMyMessage ? "rgba(255,255,255,0.7)" : COLORS.primary}
      />
    </View>
  );
}
