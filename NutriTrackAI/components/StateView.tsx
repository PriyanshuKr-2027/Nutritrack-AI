// components/StateView.tsx
// Calm, centered OLED state view for empty, loading-fallback, unsupported, and error screens.

import React from "react";
import { View, Text, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";

export type StateTone = "neutral" | "error" | "warning" | "emerald";

const TONE_STYLES: Record<
  StateTone,
  {
    circleBg: string;
    circleBorder: string;
    iconColor: string;
  }
> = {
  neutral: {
    circleBg: "rgba(39, 39, 42, 0.7)",
    circleBorder: "#3f3f46",
    iconColor: "#a1a1aa",
  },
  error: {
    circleBg: "rgba(239, 68, 68, 0.14)",
    circleBorder: "rgba(239, 68, 68, 0.35)",
    iconColor: "#ef4444",
  },
  warning: {
    circleBg: "rgba(245, 158, 11, 0.14)",
    circleBorder: "rgba(245, 158, 11, 0.35)",
    iconColor: "#f59e0b",
  },
  emerald: {
    circleBg: "rgba(34, 197, 94, 0.14)",
    circleBorder: "rgba(34, 197, 94, 0.35)",
    iconColor: "#22c55e",
  },
};

export interface StateViewProps {
  icon: keyof typeof Feather.glyphMap;
  tone?: StateTone;
  title: string;
  description?: string;
  primaryLabel?: string;
  onPrimary?: () => void;
  primaryIcon?: keyof typeof Feather.glyphMap;
  secondaryLabel?: string;
  onSecondary?: () => void;
  card?: boolean;
  dashed?: boolean;
  compact?: boolean;
}

export function StateView({
  icon,
  tone = "neutral",
  title,
  description,
  primaryLabel,
  onPrimary,
  primaryIcon,
  secondaryLabel,
  onSecondary,
  card = false,
  dashed = false,
  compact = false,
}: StateViewProps) {
  const palette = TONE_STYLES[tone];
  const circleSize = compact ? 56 : 72;
  const iconSize = compact ? 24 : 30;

  const content = (
    <View
      className={`items-center justify-center ${
        card
          ? `w-full bg-zinc-900 rounded-3xl px-6 ${compact ? "py-7" : "py-9"} border ${
              dashed ? "border-dashed border-zinc-700" : "border-zinc-800"
            }`
          : "w-full px-6 py-10"
      }`}
    >
      <View
        style={{
          width: circleSize,
          height: circleSize,
          borderRadius: circleSize / 2,
          backgroundColor: palette.circleBg,
          borderColor: palette.circleBorder,
          borderWidth: 1.5,
        }}
        className="items-center justify-center mb-5"
      >
        <Feather name={icon} size={iconSize} color={palette.iconColor} />
      </View>

      <Text
        className={`${
          compact ? "text-lg" : "text-xl"
        } font-bold text-white text-center mb-2`}
      >
        {title}
      </Text>

      {description ? (
        <Text className="text-sm text-zinc-400 text-center max-w-[280px] leading-5 mb-6">
          {description}
        </Text>
      ) : (
        <View className="mb-4" />
      )}

      {primaryLabel && onPrimary && (
        <Pressable
          onPress={onPrimary}
          accessibilityRole="button"
          accessibilityLabel={primaryLabel}
          style={({ pressed }) => [
            { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
          ]}
          className="bg-green-500 rounded-full px-8 py-3.5 flex-row items-center justify-center gap-2 min-w-[180px]"
        >
          {primaryIcon && <Feather name={primaryIcon} size={18} color="#000000" />}
          <Text className="text-black font-bold text-sm">{primaryLabel}</Text>
        </Pressable>
      )}

      {secondaryLabel && onSecondary && (
        <Pressable
          onPress={onSecondary}
          accessibilityRole="button"
          accessibilityLabel={secondaryLabel}
          style={({ pressed }) => [{ opacity: pressed ? 0.65 : 1 }]}
          className="mt-4 py-2 px-4"
        >
          <Text className="text-green-400 font-semibold text-sm">{secondaryLabel}</Text>
        </Pressable>
      )}
    </View>
  );

  return content;
}
