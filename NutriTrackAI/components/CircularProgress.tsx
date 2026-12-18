import React, { useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { TABULAR_NUMS } from "../lib/motion";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface CircularProgressProps {
  value: number;
  max: number;
  size?: number;
  strokeWidth?: number;
}

export function CircularProgress({
  value,
  max,
  size = 200,
  strokeWidth = 15,
}: CircularProgressProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const safeMax = Math.max(1, Number.isFinite(max) ? max : 1);
  const safeValue = Number.isFinite(value) ? value : 0;
  const progress = Math.min(Math.max(safeValue / safeMax, 0), 1);
  const targetOffset = circumference - progress * circumference;

  const dashOffset = useSharedValue(circumference);

  useEffect(() => {
    dashOffset.value = withSpring(targetOffset, {
      duration: 500,
      dampingRatio: 1,
      reduceMotion: ReduceMotion.System,
    });
  }, [targetOffset, dashOffset]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: dashOffset.value,
  }));

  return (
    <View style={[{ width: size, height: size }, styles.container]}>
      <Svg width={size} height={size} style={styles.svg}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#1f2937"
          strokeWidth={strokeWidth}
          fill="transparent"
          strokeLinecap="round"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#22c55e"
          strokeWidth={strokeWidth}
          fill="transparent"
          strokeDasharray={circumference}
          animatedProps={animatedProps}
          strokeLinecap="round"
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.contentContainer]}>
        <Text
          style={[TABULAR_NUMS, { letterSpacing: -1, lineHeight: 42 }]}
          className="text-4xl font-bold text-white"
        >
          {Math.round(safeValue)}
        </Text>
        <Text style={{ letterSpacing: 0.5 }} className="text-zinc-500 text-sm font-medium">
          kcal
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: "center",
    alignItems: "center",
  },
  svg: {
    transform: [{ rotate: "-90deg" }],
  },
  contentContainer: {
    justifyContent: "center",
    alignItems: "center",
  },
});
