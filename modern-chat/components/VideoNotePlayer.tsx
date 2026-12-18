// components/VideoNotePlayer.tsx
import { useState } from "react";
import { View, TouchableOpacity, Text } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEvent } from "expo";
import Svg, { Circle } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";

type Props = {
  videoUrl: string;
  duration?: number;
  size?: number;
};

export function VideoNotePlayer({ videoUrl, duration = 0, size = 200 }: Props) {
  const [isMuted, setIsMuted] = useState(true);
  const strokeWidth = 3;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;

  // Створюємо та налаштовуємо плеєр через офіційний хук useVideoPlayer:
  // автовідтворення у зацикленому режимі без звуку
  const player = useVideoPlayer(videoUrl, (p) => {
    p.loop = true;
    p.muted = true;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });

  // Реактивно відстежуємо поточний час відтворення для прогресу
  const timeUpdate = useEvent(player, "timeUpdate", {
    currentTime: player.currentTime ?? 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

  const toggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    if (player) {
      player.muted = nextMute;
    }
  };

  // Розраховуємо прогрес відтворення для кругового індикатора
  const currentTime = timeUpdate?.currentTime ?? 0;
  const effectiveDuration = duration > 0 ? duration : player?.duration ?? 0;
  const currentProgress =
    effectiveDuration > 0
      ? Math.min(currentTime / effectiveDuration, 1)
      : 0;
  const strokeDashoffset = circumference - currentProgress * circumference;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={toggleMute}
      style={{ width: size, height: size }}
      className="relative items-center justify-center"
    >
      {/* Кругле вікно відео */}
      <View
        style={{
          width: size - 8,
          height: size - 8,
          borderRadius: (size - 8) / 2,
        }}
        className="overflow-hidden bg-surfaceLight items-center justify-center"
      >
        <VideoView
          player={player}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          nativeControls={false}
        />
      </View>

      {/* Круговий SVG-індикатор тривалості */}
      <Svg
        width={size}
        height={size}
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        {/* Фонове кільце */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="rgba(255,255,255,0.2)"
          strokeWidth={strokeWidth}
          fill="none"
        />
        {/* Активне кільце прогресу */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={COLORS.primary}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          rotation="-90"
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>

      {/* Індикатор звуку та тривалість */}
      <View className="absolute bottom-2 right-2 bg-black/60 px-2 py-1 rounded-full flex-row items-center gap-1">
        <Ionicons
          name={isMuted ? "volume-mute" : "volume-high"}
          size={12}
          color="#FFFFFF"
        />
        {duration > 0 && (
          <Text className="text-[10px] text-white font-mono">
            {Math.round(duration)}s
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}
