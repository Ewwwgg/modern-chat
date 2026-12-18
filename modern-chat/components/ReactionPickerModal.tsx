// components/ReactionPickerModal.tsx
import { View, Text, TouchableOpacity, Modal, Pressable } from "react-native";

const POPULAR_EMOJIS = ["👍", "❤️", "🔥", "😂", "😮", "😢"];

type Props = {
  visible: boolean;
  onClose: () => void;
  onSelectEmoji: (emoji: string) => void;
};

export function ReactionPickerModal({
  visible,
  onClose,
  onSelectEmoji,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        onPress={onClose}
        className="flex-1 bg-black/50 justify-center items-center px-4"
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="bg-surface border border-surfaceLight rounded-3xl p-3 flex-row items-center gap-2"
        >
          {POPULAR_EMOJIS.map((emoji) => (
            <TouchableOpacity
              key={emoji}
              onPress={() => {
                onSelectEmoji(emoji);
                onClose();
              }}
              className="w-12 h-12 rounded-2xl bg-surfaceLight/80 items-center justify-center active:scale-125"
              activeOpacity={0.7}
            >
              <Text className="text-2xl">{emoji}</Text>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
