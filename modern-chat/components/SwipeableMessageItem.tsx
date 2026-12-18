// components/SwipeableMessageItem.tsx
import { View, Text, TouchableOpacity, Image, StyleSheet } from "react-native";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { VoiceMessagePlayer } from "@/components/VoiceMessagePlayer";
import { ReactionBadges } from "@/components/ReactionBadges";
import { VideoNotePlayer } from "@/components/VideoNotePlayer";

export type MessageItemData = Doc<"messages">;

type Props = {
  item: MessageItemData;
  isOwn: boolean;
  onLongPress: () => void;
  onReply: (message: MessageItemData) => void;
  onImagePress?: (url: string) => void;
  onAuthorPress?: (userId: Id<"users">) => void;
};

const SWIPE_THRESHOLD = 50;
const MAX_SWIPE_DISTANCE = 80;

export function SwipeableMessageItem({
  item,
  isOwn,
  onLongPress,
  onReply,
  onImagePress,
  onAuthorPress,
}: Props) {
  const translateX = useSharedValue(0);

  const triggerReply = () => {
    onReply(item);
  };

  // Жест свайпу вправо для швидкої відповіді
  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .onUpdate((event) => {
      // Дозволяємо тягнути лише вправо (від 0 до 80)
      translateX.value = Math.max(
        0,
        Math.min(event.translationX, MAX_SWIPE_DISTANCE)
      );
    })
    .onEnd((event) => {
      if (event.translationX > SWIPE_THRESHOLD) {
        runOnJS(triggerReply)();
      }
    })
    .onFinalize(() => {
      // Бульбашка пружинно повертається на своє місце
      translateX.value = withSpring(0, { damping: 16, stiffness: 200 });
    });

  const animatedBubbleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const animatedIconStyle = useAnimatedStyle(() => {
    const progress = Math.min(translateX.value / SWIPE_THRESHOLD, 1);
    return {
      opacity: progress,
      transform: [{ scale: 0.5 + progress * 0.5 }],
    };
  });

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const isVideoNote = !!item.videoUrl && !!item.isVideoNote;

  return (
    <View className="relative justify-center">
      {/* Прихована іконка відповіді зліва */}
      <Animated.View style={[styles.replyIconContainer, animatedIconStyle]}>
        <View className="w-8 h-8 rounded-full bg-primary/30 items-center justify-center">
          <Ionicons name="arrow-undo" size={16} color={COLORS.primary} />
        </View>
      </Animated.View>

      {/* Бульбашка повідомлення із підтримкою жесту свайпу */}
      <GestureDetector gesture={panGesture}>
        <Animated.View style={[animatedBubbleStyle, styles.bubbleWrapper]}>
          <View
            className={`flex-row items-end gap-2 ${
              isOwn ? "justify-end" : "justify-start"
            }`}
          >
            {!isOwn && (
              <TouchableOpacity
                onPress={() => onAuthorPress?.(item.senderId)}
                disabled={!onAuthorPress}
                activeOpacity={0.8}
                className="w-7 h-7 rounded-full bg-secondary border border-surfaceLight items-center justify-center mb-1"
              >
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
              </TouchableOpacity>
            )}

            <TouchableOpacity
              activeOpacity={0.85}
              onLongPress={onLongPress}
              delayLongPress={300}
              className={`max-w-[78%] rounded-2xl ${
                isVideoNote
                  ? "bg-transparent p-0"
                  : `px-4 py-2.5 ${
                      isOwn
                        ? "bg-primary rounded-br-none"
                        : "bg-secondary border border-surfaceLight rounded-bl-none"
                    }`
              }`}
            >
              {!isOwn && (
                <TouchableOpacity
                  onPress={() => onAuthorPress?.(item.senderId)}
                  disabled={!onAuthorPress}
                  activeOpacity={0.7}
                >
                  <Text className="text-primary text-xs font-bold mb-1">
                    {item.senderName}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Блок цитованого повідомлення (Reply Box) */}
              {item.replyToSender && (
                <View
                  className={`mb-1.5 px-2.5 py-1.5 rounded-lg ${
                    isOwn ? "bg-primaryDark/60" : "bg-surface/70"
                  }`}
                  style={[
                    styles.replyQuoteAccent,
                    {
                      borderLeftColor: isOwn
                        ? "rgba(255,255,255,0.8)"
                        : COLORS.primary,
                    },
                  ]}
                >
                  <Text
                    className={`text-[11px] font-bold ${
                      isOwn ? "text-white" : "text-primary"
                    }`}
                    numberOfLines={1}
                  >
                    {item.replyToSender}
                  </Text>
                  <Text
                    className={`text-xs mt-0.5 ${
                      isOwn ? "text-white/80" : "text-textMuted"
                    }`}
                    numberOfLines={2}
                  >
                    {item.replyToText || "📷 Фотографія"}
                  </Text>
                </View>
              )}

              {/* Відеокружечок (Video Note) */}
              {isVideoNote && item.videoUrl && (
                <VideoNotePlayer
                  videoUrl={item.videoUrl}
                  duration={item.videoDuration}
                  size={210}
                />
              )}

              {/* Голосове повідомлення */}
              {item.audioUrl && (
                <View className="my-1">
                  <VoiceMessagePlayer
                    audioUrl={item.audioUrl}
                    duration={item.audioDuration}
                    isMyMessage={isOwn}
                  />
                </View>
              )}

              {item.imageUrl ? (
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => onImagePress?.(item.imageUrl!)}
                  onLongPress={onLongPress}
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
                      isOwn ? "text-white/70" : "text-textMuted"
                    }`}
                  >
                    (ред.)
                  </Text>
                )}
                <Text
                  className={`text-[10px] ${
                    isOwn ? "text-white/70" : "text-textMuted"
                  }`}
                >
                  {formatTime(item._creationTime)}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* Бейджі реакцій під бульбашкою */}
          <ReactionBadges
            messageId={item._id}
            align={isOwn ? "right" : "left"}
          />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  replyIconContainer: {
    position: "absolute",
    left: 8,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    zIndex: 0,
  },
  bubbleWrapper: {
    zIndex: 1,
  },
  replyQuoteAccent: {
    borderLeftWidth: 2,
  },
});
