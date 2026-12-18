// components/ErrorToast.tsx
// Non-blocking toast with Reanimated 4 fluid spring, swipe-up dismiss, and scheduleOnRN.

import React, { useEffect, useRef } from "react";
import { View, Text, Pressable } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  ReduceMotion,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FLUID_SPRING, rubberband } from "../lib/motion";

export interface ErrorToastRef {
  show: (message: string, onRetry?: () => void, autoDismissMs?: number) => void;
  hide: () => void;
}

interface ToastState {
  message: string;
  onRetry?: () => void;
}

export const ErrorToast = React.forwardRef<ErrorToastRef, {}>((_props, ref) => {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = React.useState<ToastState | null>(null);
  const translateY = useSharedValue(-120);
  const opacity = useSharedValue(0);
  const autoDismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToast = React.useCallback(() => {
    setToast(null);
  }, []);

  const hide = React.useCallback(() => {
    if (autoDismissTimer.current) {
      clearTimeout(autoDismissTimer.current);
      autoDismissTimer.current = null;
    }
    translateY.value = withTiming(-120, { duration: 220, reduceMotion: ReduceMotion.System });
    opacity.value = withTiming(
      0,
      { duration: 220, reduceMotion: ReduceMotion.System },
      (finished) => {
        if (finished) scheduleOnRN(clearToast);
      },
    );
  }, [translateY, opacity, clearToast]);

  const show = React.useCallback(
    (message: string, onRetry?: () => void, autoDismissMs = 4000) => {
      if (autoDismissTimer.current) clearTimeout(autoDismissTimer.current);
      setToast({ message, onRetry });
      translateY.value = withSpring(0, FLUID_SPRING);
      opacity.value = withTiming(1, { duration: 180, reduceMotion: ReduceMotion.System });
      if (autoDismissMs > 0) {
        autoDismissTimer.current = setTimeout(hide, autoDismissMs);
      }
    },
    [translateY, opacity, hide],
  );

  React.useImperativeHandle(ref, () => ({ show, hide }), [show, hide]);

  useEffect(() => {
    return () => {
      if (autoDismissTimer.current) clearTimeout(autoDismissTimer.current);
    };
  }, []);

  const dismissGesture = Gesture.Pan()
    .activeOffsetY([-10, -1])
    .onUpdate((e) => {
      if (e.translationY > 0) {
        translateY.value = rubberband(e.translationY, 120);
      } else {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY < -36 || e.velocityY < -500) {
        scheduleOnRN(hide);
      } else {
        translateY.value = withSpring(0, {
          duration: 280,
          dampingRatio: 0.85,
          velocity: e.velocityY,
          reduceMotion: ReduceMotion.System,
        });
      }
    });

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  if (!toast) return null;

  return (
    <GestureDetector gesture={dismissGesture}>
      <Animated.View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[
          animStyle,
          {
            position: "absolute",
            top: Math.max(insets.top + 8, 16),
            left: 16,
            right: 16,
            zIndex: 9999,
          },
        ]}
      >
        <View
          style={{
            backgroundColor: "#18181b",
            borderRadius: 16,
            paddingHorizontal: 16,
            paddingVertical: 14,
            flexDirection: "row",
            alignItems: "center",
            borderWidth: 1,
            borderColor: "rgba(239,68,68,0.35)",
            gap: 12,
          }}
        >
          <Feather name="alert-circle" size={18} color="#ef4444" />
          <Text
            style={{
              color: "#e4e4e7",
              fontSize: 14,
              flex: 1,
              lineHeight: 20,
            }}
            numberOfLines={2}
          >
            {toast.message}
          </Text>
          {toast.onRetry && (
            <Pressable
              onPress={() => {
                hide();
                toast.onRetry?.();
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Retry"
              style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={{ color: "#22c55e", fontWeight: "700", fontSize: 13 }}>
                Retry
              </Text>
            </Pressable>
          )}
          <Pressable
            onPress={hide}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1, padding: 2 }]}
          >
            <Feather name="x" size={16} color="#71717a" />
          </Pressable>
        </View>
      </Animated.View>
    </GestureDetector>
  );
});

ErrorToast.displayName = "ErrorToast";
