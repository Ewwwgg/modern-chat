// components/ImageViewerModal.tsx
import { Modal, View, Image, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  imageUrl: string | null;
  onClose: () => void;
};

export function ImageViewerModal({ visible, imageUrl, onClose }: Props) {
  const insets = useSafeAreaInsets();

  if (!imageUrl) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black justify-center items-center">
        {/* Кнопка закриття у правому верхньому кутку */}
        <TouchableOpacity
          onPress={onClose}
          hitSlop={8}
          style={{ top: insets.top + 16 }}
          className="absolute right-6 z-20 w-10 h-10 rounded-full bg-surface/80 items-center justify-center"
          activeOpacity={0.8}
        >
          <Ionicons name="close" size={26} color={COLORS.white} />
        </TouchableOpacity>

        {/* Зображення */}
        <Image
          source={{ uri: imageUrl }}
          className="w-full h-4/5"
          resizeMode="contain"
        />
      </View>
    </Modal>
  );
}
