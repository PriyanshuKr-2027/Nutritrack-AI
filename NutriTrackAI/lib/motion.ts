// lib/motion.ts
// Reanimated 4 + Gesture Handler 2 fluid motion primitives (Apple fluid-interface physics).
// Uses duration + dampingRatio exclusively — never mixes stiffness/damping/mass.

import { Gesture } from 'react-native-gesture-handler';
import {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';

// ─── Physics Presets ──────────────────────────────────────────────────────────

export const FLUID_SPRING = {
  duration: 320,
  dampingRatio: 1, // critically damped, zero overshoot (tabs, toggles, modals, progress)
  reduceMotion: ReduceMotion.System,
} as const;

export const PRESS_SPRING = {
  duration: 140,
  dampingRatio: 1,
  reduceMotion: ReduceMotion.System,
} as const;

export const SHEET_SPRING = {
  duration: 300,
  dampingRatio: 0.85,
  reduceMotion: ReduceMotion.System,
} as const;

export const MOMENTUM_SPRING = {
  duration: 340,
  dampingRatio: 0.82,
  reduceMotion: ReduceMotion.System,
} as const;

export const TABULAR_NUMS = {
  fontVariant: ['tabular-nums'] as ('tabular-nums')[],
};

// ─── Worklet Math ─────────────────────────────────────────────────────────────

export function rubberband(overshoot: number, dim: number, c = 0.55): number {
  'worklet';
  if (dim <= 0) return 0;
  return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
}

export function project(velocity: number, d = 0.99): number {
  'worklet';
  return ((velocity / 1000) * d) / (1 - d);
}

// ─── Haptics (safe no-op wrapper for unsupported environments) ────────────────

export function hapticSelection(): void {
  Haptics.selectionAsync().catch(() => {});
}

export function hapticLight(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function hapticSuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function hapticError(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
}

// ─── Fluid Horizontal Day Swipe (1:1 tracking, rubber-band, momentum) ────────

export function useFluidDaySwipe(
  onPrev: () => void,
  onNext: () => void,
  canGoNext: boolean,
  width = 360,
) {
  const translateX = useSharedValue(0);

  const gesture = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onUpdate((e) => {
      const goingNext = e.translationX < 0;
      if (goingNext && !canGoNext) {
        translateX.value = -rubberband(-e.translationX, width);
      } else {
        translateX.value = e.translationX * 0.85;
      }
    })
    .onEnd((e) => {
      const projected = e.translationX + project(e.velocityX, 0.99);
      if (projected > 80) {
        scheduleOnRN(hapticSelection);
        scheduleOnRN(onPrev);
        translateX.value = withSpring(0, {
          duration: 280,
          dampingRatio: 1,
          velocity: e.velocityX,
          reduceMotion: ReduceMotion.System,
        });
      } else if (projected < -80 && canGoNext) {
        scheduleOnRN(hapticSelection);
        scheduleOnRN(onNext);
        translateX.value = withSpring(0, {
          duration: 280,
          dampingRatio: 1,
          velocity: e.velocityX,
          reduceMotion: ReduceMotion.System,
        });
      } else {
        translateX.value = withSpring(0, {
          duration: 300,
          dampingRatio: 0.85,
          velocity: e.velocityX,
          reduceMotion: ReduceMotion.System,
        });
      }
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return { gesture, animatedStyle };
}

// ─── Fluid Bottom Sheet Swipe-to-Dismiss ──────────────────────────────────────

export function useFluidSheetDismiss(onDismiss: () => void, sheetHeight = 420) {
  const translateY = useSharedValue(0);

  const gesture = Gesture.Pan()
    .activeOffsetY([8, 999])
    .onUpdate((e) => {
      if (e.translationY < 0) {
        // Gentle rubber-band resistance when pulled upward past resting detent.
        translateY.value = -rubberband(-e.translationY, sheetHeight * 0.6);
      } else {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      const projected = e.translationY + project(e.velocityY, 0.99);
      if (projected > Math.min(120, sheetHeight * 0.32)) {
        translateY.value = withTiming(
          sheetHeight,
          { duration: 200, reduceMotion: ReduceMotion.System },
          (finished) => {
            if (finished) {
              scheduleOnRN(onDismiss);
            }
          },
        );
      } else {
        translateY.value = withSpring(0, {
          duration: 300,
          dampingRatio: 0.85,
          velocity: e.velocityY,
          reduceMotion: ReduceMotion.System,
        });
      }
    });

  const reset = () => {
    translateY.value = 0;
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return { gesture, animatedStyle, reset };
}
