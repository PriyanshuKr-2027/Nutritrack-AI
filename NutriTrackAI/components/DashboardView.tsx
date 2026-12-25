import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Flame } from "lucide-react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { supabase, useSession } from "../lib/supabase";
import {
  getLocalDateString,
  getLocalDayRangeUtc,
  shiftLocalDate,
  computeStreakMetrics,
} from "../lib/dateUtils";
import { queryKeys } from "../lib/queryKeys";
import { FLUID_SPRING, PRESS_SPRING, TABULAR_NUMS, hapticLight } from "../lib/motion";
import { getFoodCategoryUri } from "../lib/foodVisuals";
import { fetchYesterdayMeals, type YesterdayMealGroup } from "../lib/favorites";
import { CircularProgress } from "./CircularProgress";
import { MealItem } from "./MealItem";
import { StreakScreen } from "./StreakScreen";
import { DashboardStatSkeleton, MealCardSkeleton } from "./SkeletonLoaders";
import { useNetInfo } from "../lib/useNetInfo";
import { StateView } from "./StateView";

interface DashboardViewProps {
  onOpenCam?: () => void;
  onOpenSearch?: () => void;
  onOpenScanLabel?: () => void;
  onOpenDayDetail?: (date: string) => void;
  onOpenMealDetail?: (id: string) => void;
  onOpenHistory?: () => void;
  onOpenVoice?: () => void;
  onOpenProfile?: () => void;
  onCopyYesterdayMeal?: (meal: YesterdayMealGroup) => void;
  pendingOfflineCount?: number;
  onSyncPending?: () => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function DashboardView({
  onOpenCam,
  onOpenSearch,
  onOpenScanLabel,
  onOpenDayDetail,
  onOpenMealDetail,
  onOpenHistory,
  onOpenVoice,
  onOpenProfile,
  onCopyYesterdayMeal,
  pendingOfflineCount = 0,
  onSyncPending,
}: DashboardViewProps) {
  const { user } = useSession();
  const insets = useSafeAreaInsets();
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [showStreakScreen, setShowStreakScreen] = useState(false);
  const { isConnected } = useNetInfo();

  const todayLocal = getLocalDateString();

  // ─── Data Fetching with React Query ──────────────────────────────────────────
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.dashboard(user?.id),
    enabled: !!user?.id,
    queryFn: async () => {
      // 1. Get profile goals
      const { data: profile } = await supabase
        .from("profiles")
        .select("calorie_goal, protein_goal_g, carbs_goal_g, fat_goal_g")
        .eq("id", user!.id)
        .maybeSingle();

      const goals = {
        cal: profile?.calorie_goal || 2000,
        p: profile?.protein_goal_g || 150,
        c: profile?.carbs_goal_g || 200,
        f: profile?.fat_goal_g || 65,
      };

      // 2. Get today's consumed items using local-calendar day bounds
      const { startIso, endIso } = getLocalDayRangeUtc(todayLocal);
      const { data: meals, error: mealsError } = await supabase
        .from("meals")
        .select("id, meal_type, logged_at")
        .eq("user_id", user!.id)
        .gte("logged_at", startIso)
        .lte("logged_at", endIso);

      if (mealsError) throw mealsError;

      let consumed = { cal: 0, p: 0, c: 0, f: 0, fib: 0 };
      let recentMeals: any[] = [];

      if (meals && meals.length > 0) {
        const mealIds = meals.map((m) => m.id);
        const { data: items, error: itemsError } = await supabase
          .from("meal_items")
          .select("*")
          .in("meal_id", mealIds);

        if (itemsError) throw itemsError;

        if (items) {
          consumed = items.reduce(
            (acc, curr) => {
              acc.cal += Math.round(curr.calories || 0);
              acc.p += Math.round(curr.protein_g || 0);
              acc.c += Math.round(curr.carbs_g || 0);
              acc.f += Math.round(curr.fat_g || 0);
              acc.fib += Math.round(curr.fiber_g || 0);
              return acc;
            },
            { cal: 0, p: 0, c: 0, f: 0, fib: 0 }
          );

          recentMeals = items.map((item) => {
            const parentMeal = meals.find((m) => m.id === item.meal_id);
            const dateObj = new Date(parentMeal?.logged_at || Date.now());
            const timeStr = dateObj.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            const mealTypeLabel = parentMeal?.meal_type
              ? parentMeal.meal_type.charAt(0).toUpperCase() + parentMeal.meal_type.slice(1)
              : "Snack";

            return {
              id: item.id,
              mealId: parentMeal?.id,
              title: item.food_name,
              sub: mealTypeLabel,
              time: timeStr,
              cal: Math.round(item.calories || 0),
              img: getFoodCategoryUri(item.food_name),
            };
          }).reverse();
        }
      }

      // 3. Compute live streak metrics from logged_at timestamps (last 180 days)
      const sinceIso = getLocalDayRangeUtc(shiftLocalDate(todayLocal, -180)).startIso;
      const { data: historyRows } = await supabase
        .from("meals")
        .select("logged_at")
        .eq("user_id", user!.id)
        .gte("logged_at", sinceIso);

      const streak = computeStreakMetrics(
        (historyRows || []).map((r) => r.logged_at)
      );

      return { goals, consumed, recentMeals, streak };
    }
  });

  const goals = data?.goals || { cal: 2000, p: 150, c: 200, f: 65 };
  const consumed = data?.consumed || { cal: 0, p: 0, c: 0, f: 0, fib: 0 };
  const recentMeals = data?.recentMeals || [];
  const { data: yesterdayMeals = [] } = useQuery({
    queryKey: queryKeys.yesterdayMeals(user?.id),
    enabled: !!user?.id && !!onCopyYesterdayMeal,
    queryFn: () => fetchYesterdayMeals(user!.id),
  });
  const streak = data?.streak || {
    currentStreak: 0,
    longestStreak: 0,
    daysThisWeek: 0,
    weekLoggedFlags: [false, false, false, false, false, false, false],
    totalDaysLogged: 0,
  };

  // FAB Animation state
  const fabRotation = useSharedValue(0);
  const fabScale = useSharedValue(1);

  const toggleFab = () => {
    hapticLight();
    const next = !isFabOpen;
    setIsFabOpen(next);
    fabRotation.value = withSpring(next ? 135 : 0, FLUID_SPRING);
  };

  const fabIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${fabRotation.value}deg` }],
  }));

  const fabPressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View
          className="flex-row justify-between items-center px-6 pb-4"
          style={{ paddingTop: Math.max(insets.top, 16) }}
        >
          <Text className="text-2xl font-bold text-white tracking-wide">
            NutriTrack
          </Text>
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => {
                hapticLight();
                setShowStreakScreen(true);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Current streak: ${streak.currentStreak} days`}
              style={({ pressed }) => [
                { transform: [{ scale: pressed ? 0.97 : 1 }], opacity: pressed ? 0.85 : 1 },
              ]}
              className="flex-row items-center gap-1.5 bg-[#2a1705] border border-orange-900/30 px-3 min-h-[36px] rounded-full"
            >
              <Flame size={16} color="#f97316" />
              <Text style={TABULAR_NUMS} className="text-orange-400 text-sm font-bold">{streak.currentStreak}d</Text>
            </Pressable>
            <Pressable
              onPress={onOpenProfile}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              style={({ pressed }) => [
                { transform: [{ scale: pressed ? 0.97 : 1 }], opacity: pressed ? 0.85 : 1 },
              ]}
              className="w-11 h-11 items-center justify-center bg-zinc-900 border border-zinc-800 rounded-full"
            >
              <Feather name="user" size={18} color="#a1a1aa" />
            </Pressable>
          </View>
        </View>

        <View className="px-6 flex-1">
          {(!isConnected || pendingOfflineCount > 0) && (
            <View className="mb-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 flex-row items-center justify-between">
              <View className="flex-row items-center gap-2.5 flex-1 pr-3">
                <Feather name={isConnected ? "upload-cloud" : "wifi-off"} size={16} color="#fbbf24" />
                <Text className="text-xs text-amber-300 font-medium flex-1">
                  {pendingOfflineCount > 0
                    ? `${pendingOfflineCount} meal${pendingOfflineCount > 1 ? "s" : ""} pending sync`
                    : "Offline mode — meals will queue locally"}
                </Text>
              </View>
              {isConnected && pendingOfflineCount > 0 && onSyncPending && (
                <Pressable
                  onPress={onSyncPending}
                  className="bg-amber-400 px-3 py-1 rounded-full"
                >
                  <Text className="text-black text-xs font-bold">Sync / review</Text>
                </Pressable>
              )}
            </View>
          )}
          {isLoading ? (
            <>
              <DashboardStatSkeleton />
              <MealCardSkeleton />
              <MealCardSkeleton />
              <MealCardSkeleton />
            </>
          ) : isError && !data ? (
            <View className="mt-10">
              <StateView
                card
                icon="wifi-off"
                tone="error"
                title="Couldn't load today's meals"
                description="Your saved meals are safe. Check your connection and retry."
                primaryLabel="Retry"
                onPrimary={() => refetch()}
              />
            </View>
          ) : (
          <>
          {/* Calorie Card */}
          <View className="bg-zinc-900 rounded-[32px] p-8 items-center justify-center relative border border-zinc-800/50 overflow-hidden mb-6">
            {/* Custom Gradient Glow - Approximated with View since blur is hard in RN */}
            <View
              style={[
                StyleSheet.absoluteFillObject,
                { backgroundColor: "rgba(34, 197, 94, 0.05)" },
              ]}
            />

            <CircularProgress value={consumed.cal} max={goals.cal} />
            <Text className="mt-4 text-zinc-400 font-medium text-sm">
              of {goals.cal.toLocaleString()} cal goal
            </Text>
          </View>

          {/* Macros Card */}
          <View className="bg-zinc-900 rounded-[32px] p-6 border border-zinc-800/50 mb-6">
            <View className="flex-row justify-between items-center mb-6">
              <Text className="text-lg font-bold text-white">Macros</Text>
              <Pressable onPress={() => onOpenDayDetail?.(getLocalDateString())}>
                <Text className="text-green-500 text-xs font-bold">
                  View Details
                </Text>
              </Pressable>
            </View>

            <View className="">
              {/* Protein */}
              <View className="mb-4">
                <View className="flex-row justify-between mb-2">
                  <Text className="text-sm text-zinc-300 font-medium">Protein</Text>
                  <View className="flex-row">
                    <Text className="text-sm text-white font-bold">{Math.round(consumed.p)}g</Text>
                    <Text className="text-sm text-zinc-400"> / {Math.round(goals.p)}g</Text>
                  </View>
                </View>
                <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                  <View 
                    style={{ width: `${Math.min(100, (consumed.p / Math.max(1, goals.p)) * 100)}%` }} 
                    className="h-full bg-cyan-400 rounded-full" 
                  />
                </View>
              </View>

              {/* Carbs */}
              <View className="mb-4">
                <View className="flex-row justify-between mb-2">
                  <Text className="text-sm text-zinc-300 font-medium">Carbs</Text>
                  <View className="flex-row">
                    <Text className="text-sm text-white font-bold">{Math.round(consumed.c)}g</Text>
                    <Text className="text-sm text-zinc-400"> / {Math.round(goals.c)}g</Text>
                  </View>
                </View>
                <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                  <View 
                    style={{ width: `${Math.min(100, (consumed.c / Math.max(1, goals.c)) * 100)}%` }} 
                    className="h-full bg-yellow-400 rounded-full" 
                  />
                </View>
              </View>

              {/* Fat */}
              <View className="mb-4">
                <View className="flex-row justify-between mb-2">
                  <Text className="text-sm text-zinc-300 font-medium">Fat</Text>
                  <View className="flex-row">
                    <Text className="text-sm text-white font-bold">{Math.round(consumed.f)}g</Text>
                    <Text className="text-sm text-zinc-400"> / {Math.round(goals.f)}g</Text>
                  </View>
                </View>
                <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                  <View
                    style={{ width: `${Math.min(100, (consumed.f / Math.max(1, goals.f)) * 100)}%` }}
                    className="h-full bg-blue-500 rounded-full"
                  />
                </View>
              </View>

              {/* Fiber */}
              <View>
                <View className="flex-row justify-between mb-2">
                  <Text className="text-sm text-zinc-300 font-medium">Fiber</Text>
                  <View className="flex-row">
                    <Text className="text-sm text-white font-bold">{Math.round(consumed.fib || 0)}g</Text>
                    <Text className="text-sm text-zinc-400"> / 30g</Text>
                  </View>
                </View>
                <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                  <View
                    style={{ width: `${Math.min(100, ((consumed.fib || 0) / 30) * 100)}%` }}
                    className="h-full bg-emerald-400 rounded-full"
                  />
                </View>
              </View>
            </View>
          </View>

          {/* Repeat Yesterday Quick Chips */}
          {onCopyYesterdayMeal && yesterdayMeals.length > 0 && (
            <View className="mb-6">
              <Text className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2.5">
                Copy Yesterday
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2.5">
                  {yesterdayMeals.map((ym) => (
                    <Pressable
                      key={ym.mealId}
                      onPress={() => {
                        hapticLight();
                        onCopyYesterdayMeal(ym);
                      }}
                      className="bg-zinc-900 border border-zinc-800 rounded-2xl px-3.5 py-2.5 flex-row items-center gap-2"
                    >
                      <Feather name="copy" size={13} color="#4ade80" />
                      <Text className="text-xs font-semibold text-white capitalize">
                        {ym.mealType}
                      </Text>
                      <Text style={TABULAR_NUMS} className="text-xs text-zinc-400">
                        {ym.totalCalories} cal
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            </View>
          )}

          {/* Meals Section */}
          <View>
            <View className="flex-row justify-between items-center mb-4">
              <Text className="text-lg font-bold text-white">Today's Meals</Text>
              <Pressable
                onPress={onOpenHistory}
                accessibilityRole="button"
                accessibilityLabel="View meal history"
                className="w-8 h-8 rounded-full bg-zinc-900 items-center justify-center"
              >
                <Feather name="more-horizontal" size={18} color="#a1a1aa" />
              </Pressable>
            </View>

            {recentMeals.length === 0 ? (
              <View className="py-6 items-center">
                <Text className="text-zinc-400">No meals logged today yet.</Text>
                <Text className="text-zinc-400 text-sm mt-1">Tap + to add your first meal</Text>
              </View>
            ) : (
              recentMeals.map((meal, index) => (
                <Pressable key={`${meal.id}-${index}`} onPress={() => onOpenMealDetail?.(meal.mealId || meal.id)}>
                  <MealItem
                    title={meal.title}
                    sub={meal.sub}
                    time={meal.time}
                    cal={meal.cal}
                    img={meal.img}
                  />
                </Pressable>
              ))
            )}
          </View>
          </>
          )}
        </View>
      </ScrollView>

      {/* FAB Overlay & Menu */}
      {isFabOpen && (
        <>
          {/* Dim Overlay */}
          <AnimatedPressable
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(200)}
            onPress={toggleFab}
            style={StyleSheet.absoluteFill}
            className="bg-black/80 z-40 flex-1"
          />

          {/* FAB Options */}
          <View className="absolute bottom-[170px] right-6 z-50 flex-col items-end">
            <FabAction
              label="Manual Add"
              icon="edit-2"
              delay={50}
              onPress={() => {
                onOpenSearch?.();
                setIsFabOpen(false);
              }}
            />
            <FabAction
              label="Scan Label"
              icon="maximize"
              delay={100}
              onPress={() => {
                onOpenScanLabel?.();
                setIsFabOpen(false);
              }}
            />
            <FabAction
              label="Mic"
              icon="mic"
              delay={150}
              disabled={!isConnected}
              tooltip="Needs internet"
              onPress={() => {
                onOpenVoice?.();
                setIsFabOpen(false);
              }}
            />
            <FabAction
              label="Camera"
              icon="camera"
              delay={200}
              disabled={!isConnected}
              tooltip="Needs internet"
              onPress={() => {
                onOpenCam?.();
                setIsFabOpen(false);
              }}
            />
          </View>
        </>
      )}

      {/* Main FAB */}
      <AnimatedPressable
        onPress={toggleFab}
        onPressIn={() => {
          fabScale.value = withSpring(0.95, PRESS_SPRING);
        }}
        onPressOut={() => {
          fabScale.value = withSpring(1, PRESS_SPRING);
        }}
        accessibilityRole="button"
        accessibilityLabel={isFabOpen ? "Close quick log menu" : "Open quick log menu"}
        accessibilityState={{ expanded: isFabOpen }}
        className="absolute bottom-[96px] right-6 w-16 h-16 rounded-full items-center justify-center bg-green-500 z-50"
        style={[
          fabPressStyle,
          {
            shadowColor: "#064e3b",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
            elevation: 8,
          },
        ]}
      >
        <Animated.View style={fabIconStyle}>
          <Feather name="plus" size={32} color="black" />
        </Animated.View>
      </AnimatedPressable>

      {/* Streak Screen */}
      <StreakScreen
        isOpen={showStreakScreen}
        onClose={() => setShowStreakScreen(false)}
        currentStreak={streak.currentStreak}
        longestStreak={streak.longestStreak}
        daysThisWeek={streak.daysThisWeek}
        weekLoggedFlags={streak.weekLoggedFlags}
        totalDaysLogged={streak.totalDaysLogged}
      />
    </View>
  );
}

// Helper component for FAB actions
function FabAction({
  label,
  icon,
  delay,
  onPress,
  disabled = false,
  tooltip,
}: {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  delay: number;
  onPress: () => void;
  disabled?: boolean;
  tooltip?: string;
}) {
  return (
    <Animated.View
      entering={SlideInDown.duration(220).delay(delay)}
      exiting={SlideOutDown.duration(160)}
      className="flex-row items-center gap-4 mb-5"
    >
      <View style={{ alignItems: "flex-end" }}>
        <Text className="text-white font-bold text-base tracking-wide">
          {label}
        </Text>
        {disabled && tooltip && (
          <Text style={{ color: "#f97316", fontSize: 11, marginTop: 2 }}>{tooltip}</Text>
        )}
      </View>
      <Pressable
        onPress={disabled ? undefined : () => {
          hapticLight();
          onPress();
        }}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          {
            transform: [{ scale: pressed && !disabled ? 0.96 : 1 }],
            opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
          },
        ]}
        className="w-14 h-14 rounded-full bg-zinc-800 items-center justify-center border border-zinc-700"
      >
        <Feather name={icon} size={24} color={disabled ? "#52525b" : "white"} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "black",
  },
  scrollContent: {
    paddingBottom: 200, // Make room for FAB
  },
});
