import { nutrientTotals } from '../lib/nutrientTotals';
import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Modal,
  ActivityIndicator,
  Alert,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";
import { GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ImageWithFallback } from "./ImageWithFallback";
import { StateView } from "./StateView";
import { getFoodCategoryUri } from "../lib/foodVisuals";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, useSession } from "../lib/supabase";
import { invalidateMealQueries, queryKeys } from "../lib/queryKeys";
import { TABULAR_NUMS, useFluidSheetDismiss } from "../lib/motion";

interface MealDetailViewProps {
  mealId: string;
  onBack: () => void;
  onEdit?: (mealData: any) => void;
}

export function MealDetailView({
  mealId,
  onBack,
  onEdit,
}: MealDetailViewProps) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [showMenu, setShowMenu] = useState(false);
  const menuSheet = useFluidSheetDismiss(() => setShowMenu(false), 260);

  React.useEffect(() => {
    if (showMenu) menuSheet.reset();
  }, [showMenu]);

  const { data: mealData, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.meal(mealId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meals")
        .select(`
          id, meal_type, logged_at, total_calories, total_protein_g, total_carbs_g, total_fat_g,
          profiles(protein_goal_g, carbs_goal_g, fat_goal_g),
          meal_items (
            id, food_name, calories, protein_g, carbs_g, fat_g, weight_g, food_source, fiber_g, sugar_g, sodium_mg, quantity, label_nutrients(sugar_g, sodium_mg)
          )
        `)
        .eq("id", mealId)
        .single();
        
      if (error) throw error;
      return data;
    },
    enabled: !!mealId && !!user,
  });

  // Compute totals from meal_items fallback if meals.total_* wasn't populated
  const itemsList = Array.isArray(mealData?.meal_items) ? mealData.meal_items : [];
  const nutrients = nutrientTotals(itemsList);
  const totalCalories = Math.round(
    Number(mealData?.total_calories || 0) ||
      itemsList.reduce((s: number, i: any) => s + Number(i.calories || 0), 0)
  );
  const totalProtein = Math.round(
    Number(mealData?.total_protein_g || 0) ||
      itemsList.reduce((s: number, i: any) => s + Number(i.protein_g || 0), 0)
  );
  const totalCarbs = Math.round(
    Number(mealData?.total_carbs_g || 0) ||
      itemsList.reduce((s: number, i: any) => s + Number(i.carbs_g || 0), 0)
  );
  const totalFat = Math.round(
    Number(mealData?.total_fat_g || 0) ||
      itemsList.reduce((s: number, i: any) => s + Number(i.fat_g || 0), 0)
  );

  const handleDelete = () => {
    Alert.alert(
      "Delete Meal",
      "Are you sure you want to delete this meal? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Delete", 
          style: "destructive",
          onPress: async () => {
            try {
              const { error } = await supabase.from("meals").delete().eq("id", mealId);
              if (error) throw error;
              
              await invalidateMealQueries(queryClient, mealId);
              onBack();
            } catch (error) {
              console.error("Error deleting meal:", error);
              Alert.alert("Error", "Failed to delete meal.");
            }
          }
        }
      ]
    );
  };

  // Helper for progress bars
  const getProgress = (val: number, max: number) =>
    Math.min(Math.max(((val || 0) / Math.max(1, max)) * 100, 0), 100);

  const formatTime = (isoString?: string) => {
    if (!isoString) return "";
    return new Date(isoString).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  return (
    <View className="flex-1 bg-black w-full relative">
      {/* Header */}
      <View
        className="px-4 pb-4 flex-row items-center justify-between z-10 bg-black/90 border-b border-zinc-900"
        style={{ paddingTop: Math.max(insets.top, 16) }}
      >
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            { transform: [{ scale: pressed ? 0.9 : 1 }] },
          ]}
          className="w-10 h-10 -ml-2 rounded-full items-center justify-center bg-zinc-900"
        >
          <Feather name="arrow-left" size={20} color="white" />
        </Pressable>

        <View className="flex-col items-center flex-1 px-2">
          {isLoading ? (
             <ActivityIndicator color="#22c55e" />
          ) : (
            <>
              <Text className="text-lg font-bold text-white text-center" numberOfLines={1}>
                {mealData?.meal_items?.[0]?.food_name || mealData?.meal_type || "Meal Details"}
              </Text>
              <Text className="text-xs text-zinc-400 font-medium text-center">
                {mealData?.meal_type} • {formatTime(mealData?.logged_at)}
              </Text>
            </>
          )}
        </View>

        <Pressable
          onPress={() => setShowMenu(true)}
          accessibilityRole="button"
          accessibilityLabel="Meal options"
          style={({ pressed }) => [
            { transform: [{ scale: pressed ? 0.9 : 1 }] },
          ]}
          className="w-10 h-10 rounded-full items-center justify-center bg-zinc-900"
        >
          <Feather name="more-horizontal" size={20} color="white" />
        </Pressable>
      </View>

      {/* Content */}
      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }}
        showsVerticalScrollIndicator={false}
      >
        {isLoading ? (
          <View className="items-center justify-center py-20">
            <ActivityIndicator color="#22c55e" size="large" />
          </View>
        ) : mealData ? (
          <>
            {/* Image */}
            <View className="items-center mb-8">
              <View className="w-40 h-40 rounded-full overflow-hidden border-2 border-zinc-800 bg-zinc-900 justify-center items-center shadow-lg shadow-white/5">
                <View className="absolute inset-0 rounded-full border border-white/10 z-10" />
                <ImageWithFallback
                  source={{ uri: getFoodCategoryUri(itemsList[0]?.food_name || mealData?.meal_type || '') }}
                  foodName={itemsList[0]?.food_name || mealData?.meal_type || ''}
                  className="w-full h-full"
                  style={{ resizeMode: "cover" }}
                />
              </View>
            </View>

            {/* Nutrition Summary Card */}
            <View className="bg-zinc-900 rounded-[32px] p-6 mb-6 border border-zinc-800">
              <View className="items-center mb-8">
                <Text className="text-xs font-semibold text-zinc-400 tracking-widest uppercase mb-1">
                  Total Energy
                </Text>
                <View className="flex-row items-baseline justify-center gap-1">
                  <Text
                    style={[TABULAR_NUMS, { letterSpacing: -1, lineHeight: 58 }]}
                    className="text-5xl font-bold text-white"
                  >
                    {totalCalories}
                  </Text>
                  <Text className="text-lg text-zinc-400 font-medium">cal</Text>
                </View>
              </View>

              <View className="flex-col gap-6">
                {/* Protein */}
                <View>
                  <View className="flex-row justify-between text-sm mb-2">
                     <Text className="text-zinc-400 font-medium">Protein</Text>
                     <Text className="text-white font-bold">{totalProtein}g</Text>
                  </View>
                  <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex-row">
                     <View 
                       className="h-full rounded-full bg-cyan-400" 
                       style={{ width: `${getProgress(totalProtein, mealData.profiles?.protein_goal_g || 150)}%` }}
                     />
                  </View>
                </View>

                {/* Carbs */}
                <View>
                  <View className="flex-row justify-between text-sm mb-2">
                     <Text className="text-zinc-400 font-medium">Carbs</Text>
                     <Text className="text-white font-bold">{totalCarbs}g</Text>
                  </View>
                  <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex-row">
                     <View 
                       className="h-full rounded-full bg-yellow-400" 
                       style={{ width: `${getProgress(totalCarbs, mealData.profiles?.carbs_goal_g || 200)}%` }}
                     />
                  </View>
                </View>

                {/* Fat */}
                <View>
                  <View className="flex-row justify-between text-sm mb-2">
                     <Text className="text-zinc-400 font-medium">Fat</Text>
                     <Text className="text-white font-bold">{totalFat}g</Text>
                  </View>
                  <View className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex-row">
                     <View 
                       className="h-full rounded-full bg-blue-500" 
                       style={{ width: `${getProgress(totalFat, mealData.profiles?.fat_goal_g || 65)}%` }}
                     />
                  </View>
                </View>
              </View>
            </View>

            <Text className="text-zinc-300 mb-5">
              Fiber {nutrients.fiber} g · Sugar {nutrients.sugar} g · Sodium {nutrients.sodium} mg
            </Text>
            {/* Ingredients Section */}
            {mealData.meal_items && mealData.meal_items.length > 0 && (
              <View className="mb-4">
                <Text className="text-lg font-bold mb-4 px-1 text-white">
                  Items
                </Text>
                <View className="bg-zinc-900/50 rounded-2xl overflow-hidden border border-zinc-800/50 flex-col">
                  {mealData.meal_items.map((ing: any, idx: number) => (
                    <View
                      key={idx}
                      className={`flex-row items-center justify-between p-4 ${
                        idx < mealData.meal_items.length - 1
                          ? "border-b border-zinc-800"
                          : ""
                      }`}
                    >
                      <View className="flex-row items-center gap-3">
                        <View className="w-2 h-2 rounded-full bg-zinc-700" />
                        <Text className="font-medium text-zinc-200">
                          {ing.food_name}
                        </Text>
                      </View>
                      <Text className="text-sm text-zinc-400 font-medium tabular-nums">
                        {Math.round(ing.weight_g || 100)}g • {Math.round(ing.calories || 0)} cal
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </>
        ) : isError ? (
          <View className="items-center justify-center py-14">
            <StateView
              card
              icon="wifi-off"
              tone="error"
              title="Couldn't load this meal"
              description="Check your connection and try again."
              primaryLabel="Retry"
              onPrimary={() => refetch()}
            />
          </View>
        ) : (
          <View className="items-center justify-center py-14">
            <StateView
              card
              icon="trash-2"
              tone="neutral"
              title="Meal not found"
              description="This meal may have been deleted."
              primaryLabel="Go back"
              onPrimary={onBack}
            />
          </View>
        )}
      </ScrollView>

      {/* Bottom Sheet Menu */}
      <Modal
        visible={showMenu}
        transparent={true}
        animationType="none"
        onRequestClose={() => setShowMenu(false)}
      >
        <View className="flex-1 justify-end">
          <Pressable
            className="absolute inset-0 bg-black/60"
            onPress={() => setShowMenu(false)}
          />

          <GestureDetector gesture={menuSheet.gesture}>
            <Animated.View
              entering={SlideInDown.duration(260)}
              exiting={SlideOutDown.duration(200)}
              className="bg-zinc-900 rounded-t-3xl p-6 border-t border-zinc-800"
              style={[
                menuSheet.animatedStyle,
                { paddingBottom: Math.max(insets.bottom, 24) },
              ]}
            >
            <View className="w-12 h-1 bg-zinc-700 rounded-full mx-auto mb-6 opacity-50" />

            <Pressable
              onPress={() => {
                setShowMenu(false);
                handleDelete();
              }}
              style={({ pressed }) => [
                {
                  backgroundColor: pressed
                    ? "rgba(239, 68, 68, 0.1)"
                    : "transparent",
                },
              ]}
              className="w-full flex-row items-center gap-4 p-4 rounded-xl"
            >
              <Feather name="trash-2" size={20} color="#ef4444" />
              <Text className="text-red-500 font-medium text-base">
                Delete Entry
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setShowMenu(false)}
              className="w-full mt-4 py-4 items-center"
            >
              <Text className="text-zinc-400 font-medium text-base">Cancel</Text>
            </Pressable>
            </Animated.View>
          </GestureDetector>
        </View>
      </Modal>
    </View>
  );
}
