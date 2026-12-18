// components/ReplyPreviewBar.tsx
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";

export type ReplyTarget = {
  messageId: string;
  senderName: string;
  text: string;
};

type Props = {
  replyTarget: ReplyTarget;
  onCancel: () => void;
};

export function ReplyPreviewBar({ replyTarget, onCancel }: Props) {
  return (
    <View className="flex-row items-center px-4 py-2 bg-secondary border-t border-surfaceLight">
      {/* Акцентна лінія зліва */}
      <View className="w-1 self-stretch rounded-full bg-primary mr-3" />

      <Ionicons
        name="arrow-undo"
        size={16}
        color={COLORS.primary}
        style={{ marginRight: 8 }}
      />

      <View className="flex-1 mr-2">
        <Text className="text-primary font-bold text-xs" numberOfLines={1}>
          Відповідь для {replyTarget.senderName}
        </Text>
        <Text className="text-textMuted text-xs mt-0.5" numberOfLines={1}>
          {replyTarget.text || "📷 Фотографія"}
        </Text>
      </View>

      <TouchableOpacity onPress={onCancel} hitSlop={8} className="p-1">
        <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
      </TouchableOpacity>
    </View>
  );
}
