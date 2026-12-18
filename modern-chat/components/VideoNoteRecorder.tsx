// components/VideoNoteRecorder.tsx
import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Alert,
} from "react-native";
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
} from "expo-camera";
import type { CameraType } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  onSendVideo: (videoUri: string, duration: number) => Promise<void>;
};

const MAX_DURATION_SECONDS = 60;

export function VideoNoteRecorder({ visible, onClose, onSendVideo }: Props) {
  const [cameraFacing, setCameraFacing] = useState<CameraType>("front");
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);

  const cameraRef = useRef<CameraView | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isRecordingRef = useRef(false);
  const recordSecondsRef = useRef(0);

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const clearRecordingTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Зупиняємо таймер при розмонтуванні компонента
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  // Завчасно запитуємо дозволи при відкритті модалки, щоб камера була готова
  useEffect(() => {
    if (!visible) return;

    if (cameraPermission && !cameraPermission.granted) {
      requestCameraPermission().catch(() => {});
    }
    if (micPermission && !micPermission.granted) {
      requestMicPermission().catch(() => {});
    }
    // Запитуємо лише у момент відкриття вікна
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handleStopRecording = () => {
    clearRecordingTimer();
    if (cameraRef.current && isRecordingRef.current) {
      isRecordingRef.current = false;
      cameraRef.current.stopRecording();
      setIsRecording(false);
    }
  };

  const handleClose = () => {
    if (isRecordingRef.current || isProcessing) return;
    clearRecordingTimer();
    recordSecondsRef.current = 0;
    setRecordSeconds(0);
    onClose();
  };

  const formatSeconds = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const remaining = sec % 60;
    return `${mins}:${remaining < 10 ? "0" : ""}${remaining}`;
  };

  const handleStartRecording = async () => {
    if (isRecordingRef.current || isProcessing) return;

    if (!cameraPermission?.granted) {
      const cam = await requestCameraPermission();
      if (!cam.granted) {
        Alert.alert(
          "Помилка",
          "Дозвольте доступ до камери для запису кружечка"
        );
        return;
      }
    }

    if (!micPermission?.granted) {
      const mic = await requestMicPermission();
      if (!mic.granted) {
        Alert.alert(
          "Помилка",
          "Дозвольте доступ до мікрофона для запису звуку"
        );
        return;
      }
    }

    if (!cameraRef.current) {
      Alert.alert("Камера не готова", "Зачекайте мить і спробуйте ще раз.");
      return;
    }

    try {
      isRecordingRef.current = true;
      recordSecondsRef.current = 0;
      setRecordSeconds(0);
      setIsRecording(true);

      // Запуск таймера запису (автозупинка на 60 секунді)
      timerRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        if (recordSecondsRef.current >= MAX_DURATION_SECONDS) {
          handleStopRecording();
        }
      }, 1000);

      const video = await cameraRef.current.recordAsync({
        maxDuration: MAX_DURATION_SECONDS,
      });

      clearRecordingTimer();
      isRecordingRef.current = false;
      setIsRecording(false);

      if (video?.uri) {
        setIsProcessing(true);
        const durationSeconds = Math.max(recordSecondsRef.current, 1);
        await onSendVideo(video.uri, durationSeconds);
        setIsProcessing(false);
        handleClose();
      }
    } catch (error) {
      console.error("Помилка запису відео:", error);
      clearRecordingTimer();
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsProcessing(false);
      Alert.alert("Помилка", "Не вдалося записати або надіслати відео");
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View className="flex-1 bg-black/90 justify-center items-center px-4">
        {/* Кнопка закриття */}
        <TouchableOpacity
          onPress={handleClose}
          disabled={isRecording || isProcessing}
          className="absolute top-12 right-6 p-2 rounded-full bg-white/10"
        >
          <Ionicons name="close" size={26} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Таймер запису */}
        <View className="mb-6 items-center">
          <View className="flex-row items-center bg-black/60 px-4 py-1.5 rounded-full border border-white/20">
            {isRecording && (
              <View className="w-2.5 h-2.5 rounded-full bg-danger mr-2" />
            )}
            <Text className="text-white font-mono text-base">
              {formatSeconds(recordSeconds)} / 1:00
            </Text>
          </View>
        </View>

        {/* Кругле вікно камери */}
        <View className="w-72 h-72 rounded-full overflow-hidden border-4 border-primary items-center justify-center bg-surface relative">
          {cameraPermission?.granted ? (
            <CameraView
              ref={cameraRef}
              style={{ width: "100%", height: "100%" }}
              facing={cameraFacing}
              mode="video"
            />
          ) : (
            <View className="items-center px-6">
              <Ionicons name="camera-outline" size={44} color={COLORS.textMuted} />
              <Text className="text-textMuted text-xs text-center mt-2">
                Надайте дозвіл на камеру, щоб записати відеокружечок
              </Text>
            </View>
          )}

          {isProcessing && (
            <View className="absolute inset-0 bg-black/70 items-center justify-center">
              <ActivityIndicator size="large" color={COLORS.primary} />
              <Text className="text-white text-xs font-semibold mt-2">
                Обробка відео...
              </Text>
            </View>
          )}
        </View>

        {/* Панель керування: перемикання камери та кнопка запису */}
        <View className="flex-row items-center justify-center gap-8 mt-10">
          {/* Перемикач передня/задня камера */}
          <TouchableOpacity
            disabled={isRecording || isProcessing}
            onPress={() =>
              setCameraFacing((prev) => (prev === "front" ? "back" : "front"))
            }
            className="w-12 h-12 rounded-full bg-white/10 items-center justify-center active:bg-white/20"
          >
            <Ionicons
              name="camera-reverse-outline"
              size={24}
              color="#FFFFFF"
            />
          </TouchableOpacity>

          {/* Кнопка Старт / Стоп запису */}
          <TouchableOpacity
            onPress={
              isRecording ? handleStopRecording : handleStartRecording
            }
            disabled={isProcessing}
            activeOpacity={0.8}
            className={`w-20 h-20 rounded-full items-center justify-center border-4 ${
              isRecording
                ? "border-danger bg-danger/30"
                : "border-white bg-primary"
            }`}
          >
            <Ionicons
              name={isRecording ? "stop" : "radio-button-on"}
              size={36}
              color={isRecording ? COLORS.danger : "#FFFFFF"}
            />
          </TouchableOpacity>

          {/* Заглушка для симетрії */}
          <View className="w-12 h-12" />
        </View>
      </View>
    </Modal>
  );
}

