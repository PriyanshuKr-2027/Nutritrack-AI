import { localMealLabel } from '../lib/dateUtils';
import { useLocalDay } from "../lib/useLocalDay";
import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInUp, FadeInDown } from "react-native-reanimated";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, useSession } from "../lib/supabase";
import { useNetInfo } from "../lib/useNetInfo";
import { queryKeys } from "../lib/queryKeys";
import { TABULAR_NUMS, hapticLight } from "../lib/motion";
import {
  fetchUserFavorites,
  fetchYesterdayMeals,
  toggleUserFavorite,
  type YesterdayMealGroup,
} from "../lib/favorites";
import { SearchResultsSkeleton } from "./SkeletonLoaders";
import { StateView } from "./StateView";

export interface FoodItemData {
  id?: string;
  name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  sugar: string;
  servingSize: string;
  mealType: string;
  unit?: string;
  portionType?: "quantity" | "size" | "weight";
  source?: "ifct" | "usda" | "ai_generated" | "openfoodfacts" | "custom";
}

function formatFoodName(name: string) {
  const clean = name.split(",")[0].trim();
  return clean.replace(/\(.*?\)/g, "").trim();
}

function formatConsumerServingLine(
  caloriesPer100: string,
  servingSize: string,
  unit?: string,
) {
  const cal100 = parseFloat(caloriesPer100) || 0;
  const weightG = parseFloat(servingSize) || 100;
  if (unit && unit !== "g" && weightG > 0) {
    const calPerServing = Math.round((weightG / 100) * cal100);
    return `1 ${unit} (${Math.round(weightG)}g) • ${calPerServing} cal`;
  }
  return `100g • ${Math.round(cal100)} cal`;
}

interface SearchFoodViewProps {
  onBack: () => void;
  onSelect: (data: FoodItemData[]) => void;
  onCustomFood: () => void;
  onCopyYesterdayMeal?: (meal: YesterdayMealGroup) => void;
  titleOverride?: string;
  singleSelectOnly?: boolean;
}

export function SearchFoodView({
  onBack,
  onSelect,
  onCustomFood,
  onCopyYesterdayMeal,
  titleOverride,
  singleSelectOnly = false,
}: SearchFoodViewProps) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ name: string; category: string; data: FoodItemData }[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedItems, setSelectedItems] = useState<FoodItemData[]>([]);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "favorites" | "yesterday">("all");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const { isConnected } = useNetInfo();
  const insets = useSafeAreaInsets();

  const { data: favorites = [] } = useQuery({
    queryKey: queryKeys.favorites(user?.id),
    enabled: !!user?.id,
    queryFn: () => fetchUserFavorites(user!.id),
  });

  const day = useLocalDay();
  const { data: yesterdayMeals = [] } = useQuery({
    queryKey: queryKeys.yesterdayMeals(user?.id, day),
    enabled: !!user?.id && !!onCopyYesterdayMeal && !singleSelectOnly,
    queryFn: () => fetchYesterdayMeals(user!.id, day.today),
  });

  const favoriteNames = useMemo(
    () => new Set(favorites.map((f) => f.food_name.trim().toLowerCase())),
    [favorites],
  );

  const handleToggleFavorite = async (food: FoodItemData) => {
    if (!user?.id) return;
    hapticLight();
    const isFav = favoriteNames.has(food.name.trim().toLowerCase());
    try {
      await toggleUserFavorite(
        user.id,
        {
          food_name: food.name,
          food_source: food.source || "ifct",
          food_id: food.id && /^[0-9a-f-]{36}$/i.test(food.id) ? food.id : null,
          calories_per_100g: parseFloat(food.calories) || 0,
          protein_per_100g: parseFloat(food.protein) || 0,
          carbs_per_100g: parseFloat(food.carbs) || 0,
          fat_per_100g: parseFloat(food.fat) || 0,
          fiber_per_100g: parseFloat(food.fiber) || 0,
          serving_unit: food.unit || "g",
          serving_weight_g: parseFloat(food.servingSize) || 100,
        },
        isFav,
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.favorites(user.id) });
    } catch (e) {
      console.warn("[SearchFoodView] Failed to toggle favorite:", e);
    }
  };

  React.useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      const q = query.trim();
      if (q.length < 2) {
        if (active) {
          setResults([]);
          setSearchError(null);
        }
        return;
      }

      if (!isConnected) {
        if (active) {
          setResults([]);
          setSearchError("You're offline. Pick from favorites below or connect to search.");
        }
        return;
      }

      setIsLoading(true);
      setSearchError(null);
      try {
        let { data, error } = await supabase.rpc("search_user_foods", {
          p_term: q,
          p_limit: 25,
        });

        if (error?.code === "PGRST202") {
          const fallback = await supabase.rpc("search_all_foods", {
            search_term: q,
          });
          data = fallback.data;
          error = fallback.error;
        }

        if (error) throw error;
        if (!active) return;

        const mapped = (data || []).map((row: any) => {
          const formattedName = formatFoodName(row.name);
          const category =
            row.source === "custom"
              ? "Custom"
              : row.source === "ifct"
              ? "Indian"
              : row.source === "usda"
              ? "General"
              : row.source === "openfoodfacts"
              ? "Packaged"
              : "AI";
          const servWeight = row.source === "custom" && row.serving_unit === "serving" ? "250" :
            row.serving_weight_g && Number(row.serving_weight_g) > 0
              ? String(row.serving_weight_g)
              : "100";
          const servUnit =
            row.serving_unit && String(row.serving_unit).trim()
              ? String(row.serving_unit).trim()
              : "g";

          return {
            name: formattedName,
            category,
            data: {
              id: row.id,
              name: row.name,
              calories: String(row.calories_per_100g ?? 0),
              protein: String(row.protein_per_100g ?? 0),
              carbs: String(row.carbs_per_100g ?? 0),
              fat: String(row.fat_per_100g ?? 0),
              fiber: String(row.fiber_per_100g ?? 0),
              sugar: "0",
              servingSize: servWeight,
              mealType: localMealLabel(),
              unit: servUnit,
              portionType: row.source === "custom" && servUnit === "serving"
                ? ("size" as const)
                : servUnit !== "g" ? ("quantity" as const) : ("weight" as const),
              source: (row.source as FoodItemData["source"]) || "custom",
            },
          };
        });

        setResults(mapped);
      } catch (err) {
        console.error("Search error:", err);
        if (active) setSearchError("Could not search foods right now.");
      } finally {
        if (active) setIsLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, isConnected, retryKey]);

  const displayList = results;
  const isIdleQuery = query.trim().length < 2;
  const showEmptyState = !isIdleQuery && results.length === 0 && !isLoading;

  const isItemSelected = (itemData: FoodItemData) =>
    selectedItems.some((selected) => selected.name === itemData.name);

  const toggleItemSelection = (itemData: FoodItemData) => {
    setSelectedItems((prev) =>
      prev.some((i) => i.name === itemData.name)
        ? prev.filter((i) => i.name !== itemData.name)
        : [...prev, itemData],
    );
  };

  const handleLongPress = (itemData: FoodItemData) => {
    if (singleSelectOnly) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsMultiSelectMode(true);
    toggleItemSelection(itemData);
  };

  const handlePress = (itemData: FoodItemData) => {
    if (isMultiSelectMode && !singleSelectOnly) {
      toggleItemSelection(itemData);
    } else {
      onSelect([itemData]);
    }
  };

  const handleContinue = () => {
    if (selectedItems.length > 0) {
      onSelect(selectedItems);
    }
  };

  const exitMultiSelectMode = () => {
    setIsMultiSelectMode(false);
    setSelectedItems([]);
  };

  const favItems: { name: string; category: string; data: FoodItemData }[] = useMemo(
    () =>
      favorites.map((fav) => ({
        name: formatFoodName(fav.food_name),
        category: "Favorite",
        data: {
          id: fav.food_id || fav.id,
          name: fav.food_name,
          calories: String(fav.calories_per_100g ?? 0),
          protein: String(fav.protein_per_100g ?? 0),
          carbs: String(fav.carbs_per_100g ?? 0),
          fat: String(fav.fat_per_100g ?? 0),
          fiber: String(fav.fiber_per_100g ?? 0),
          sugar: "0",
          servingSize: fav.food_source === "custom" && fav.serving_unit === "serving" ? "250" : String(fav.serving_weight_g || 100),
          mealType: localMealLabel(),
          unit: fav.serving_unit || "g",
          portionType: fav.food_source === "custom" && fav.serving_unit === "serving"
            ? "size" : fav.serving_unit && fav.serving_unit !== "g" ? "quantity" : "weight",
          source: (fav.food_source as FoodItemData["source"]) || "ifct",
        },
      })),
    [favorites],
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-black w-full"
    >
      {/* Header */}
      <View
        className="p-4 flex-row items-center justify-between z-10 shrink-0"
        style={{ paddingTop: Math.max(insets.top, 16) }}
      >
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.9 : 1 }] }]}
          className="w-10 h-10 -ml-2 rounded-full items-center justify-center bg-zinc-900"
        >
          <Feather name="arrow-left" size={20} color="white" />
        </Pressable>
        <Text className="text-lg font-bold text-white">
          {titleOverride || "Add food"}
        </Text>
        <Pressable
          onPress={onCustomFood}
          style={({ pressed }) => [{ opacity: pressed ? 0.75 : 1 }]}
          className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-full"
        >
          <Text className="text-xs font-semibold text-green-400">+ Custom</Text>
        </Pressable>
      </View>

      {/* Search Input */}
      <View className="px-4 pb-3 shrink-0 z-20">
        <View className="relative justify-center">
          <View className="absolute left-4 z-10">
            <Feather name="search" size={20} color="#a1a1aa" />
          </View>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search poha, dal, dosa, chai..."
            placeholderTextColor="#71717a"
            autoFocus
            className="w-full bg-zinc-800 rounded-full pl-12 pr-12 py-3.5 text-white text-base border border-zinc-700"
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery("")}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              className="absolute right-4 w-6 h-6 rounded-full bg-zinc-700/80 items-center justify-center"
            >
              <Feather name="x" size={14} color="#a1a1aa" />
            </Pressable>
          )}
        </View>

        {/* Filter Chips */}
        <View className="mt-3 flex-row flex-wrap items-center gap-2">
          {(
            [
              { id: "all", label: "All" },
              { id: "favorites", label: `Favorites${favorites.length ? ` (${favorites.length})` : ""}` },
              ...(onCopyYesterdayMeal && !singleSelectOnly
                ? [{ id: "yesterday", label: "Yesterday" }]
                : []),
            ] as { id: "all" | "favorites" | "yesterday"; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => {
                  hapticLight();
                  setActiveTab(tab.id);
                  if (query.trim().length > 0 && tab.id !== "all") {
                    setQuery("");
                  }
                }}
                className={`px-3.5 py-1.5 rounded-full border ${
                  active
                    ? "bg-green-500/15 border-green-500/50"
                    : "bg-zinc-900 border-zinc-800"
                }`}
              >
                <Text
                  className={`text-xs font-semibold ${
                    active ? "text-green-400" : "text-zinc-400"
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
          {!singleSelectOnly && (
            <Pressable
              onPress={() => {
                hapticLight();
                if (isMultiSelectMode) {
                  exitMultiSelectMode();
                } else {
                  setIsMultiSelectMode(true);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={
                isMultiSelectMode ? "Exit multi-add mode" : "Select multiple foods"
              }
              accessibilityState={{ selected: isMultiSelectMode }}
              className={`px-3 py-1.5 rounded-full border flex-row items-center gap-1 ${
                isMultiSelectMode
                  ? "bg-green-500 border-green-500"
                  : "bg-zinc-900 border-zinc-800"
              }`}
            >
              <Feather
                name={isMultiSelectMode ? "check-square" : "plus-square"}
                size={12}
                color={isMultiSelectMode ? "#000000" : "#a1a1aa"}
              />
              <Text
                className={`text-xs font-semibold ${
                  isMultiSelectMode ? "text-black" : "text-zinc-300"
                }`}
              >
                Multi-add
              </Text>
            </Pressable>
          )}
        </View>

        {isMultiSelectMode && (
          <Animated.View
            entering={FadeInUp.duration(200)}
            className="mt-2.5 flex-row items-center justify-between bg-green-500/10 border border-green-500/30 rounded-full px-4 py-2"
          >
            <Text className="text-xs text-green-400 font-medium">
              Tap foods to add together
            </Text>
            <Pressable hitSlop={10} onPress={exitMultiSelectMode}>
              <Text className="text-green-400 font-semibold text-xs">Cancel</Text>
            </Pressable>
          </Animated.View>
        )}
      </View>

      {/* Results / Idle Discovery */}
      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{ paddingBottom: 160 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {isIdleQuery && (
          <View className="mb-6">
            {/* Copy Yesterday's Meals */}
            {(activeTab === "all" || activeTab === "yesterday") &&
              onCopyYesterdayMeal &&
              yesterdayMeals.length > 0 && (
              <View className="mb-6">
                <Text className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">
                  Repeat Yesterday&apos;s Meal
                </Text>
                <ScrollView
                  horizontal={activeTab === "all"}
                  showsHorizontalScrollIndicator={false}
                >
                  <View className={activeTab === "all" ? "flex-row gap-3" : "gap-3"}>
                    {yesterdayMeals.map((grp) => (
                      <Pressable
                        key={grp.mealId}
                        onPress={() => {
                          hapticLight();
                          onCopyYesterdayMeal(grp);
                        }}
                        style={({ pressed }) => [{ opacity: pressed ? 0.75 : 1 }]}
                        className={`bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3 ${
                          activeTab === "all" ? "min-w-[180px]" : "w-full"
                        }`}
                      >
                        <View className="flex-row items-center justify-between mb-1">
                          <Text className="text-xs font-bold text-green-400 uppercase tracking-wider">
                            {grp.mealType}
                          </Text>
                          <Feather name="copy" size={13} color="#4ade80" />
                        </View>
                        <Text className="text-white text-sm font-semibold" numberOfLines={1}>
                          {grp.items.map((i) => i.name).join(", ")}
                        </Text>
                        <Text style={TABULAR_NUMS} className="text-zinc-400 text-xs mt-1">
                          {grp.totalCalories} cal • {grp.items.length} item{grp.items.length > 1 ? "s" : ""}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            )}
            {activeTab === "yesterday" && yesterdayMeals.length === 0 && (
              <View className="bg-zinc-900/50 border border-zinc-800/70 rounded-2xl p-4 mb-6">
                <Text className="text-zinc-400 text-sm">
                  No meals logged yesterday to repeat yet.
                </Text>
              </View>
            )}

            {/* Favorites */}
            {(activeTab === "all" || activeTab === "favorites") && (
            <View>
              <Text className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
                Favorites {favItems.length > 0 ? `(${favItems.length})` : ""}
              </Text>
              {favItems.length === 0 ? (
                <View className="bg-zinc-900/50 border border-zinc-800/70 rounded-2xl p-4">
                  <Text className="text-zinc-400 text-sm">
                    Tap the star on any food result to save your daily staples here.
                  </Text>
                </View>
              ) : (
                favItems.map((item, idx) => {
                  const isSelected = isItemSelected(item.data);
                  return (
                    <View
                      key={`fav-${item.data.name}-${idx}`}
                      className="flex-row items-center py-3.5 border-b border-zinc-900"
                    >
                      <Pressable
                        onPress={() => handlePress(item.data)}
                        onLongPress={() => handleLongPress(item.data)}
                        className="flex-1 flex-row items-center"
                      >
                        {isMultiSelectMode && !singleSelectOnly && (
                          <View
                            className={`w-6 h-6 rounded-full border-2 items-center justify-center mr-3 ${
                              isSelected ? "bg-green-500 border-green-500" : "border-zinc-600"
                            }`}
                          >
                            {isSelected && <Feather name="check" size={14} color="black" />}
                          </View>
                        )}
                        <View className="flex-1">
                          <Text className="font-bold text-white text-base">{item.name}</Text>
                          <Text style={TABULAR_NUMS} className="text-xs text-zinc-400 mt-0.5">
                            {formatConsumerServingLine(
                              item.data.calories,
                              item.data.servingSize,
                              item.data.unit,
                            )}
                          </Text>
                        </View>
                      </Pressable>
                      <Pressable
                        onPress={() => handleToggleFavorite(item.data)}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${item.name} from favorites`}
                        className="p-2"
                      >
                        <Feather name="star" size={18} color="#facc15" />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>
            )}
          </View>
        )}

        {!isIdleQuery && searchError ? (
          <View className="flex-1 items-center justify-center mt-12">
            <StateView
              icon="wifi-off"
              tone={isConnected ? "error" : "warning"}
              title={isConnected ? "Search unavailable" : "You're offline"}
              description={
                isConnected
                  ? searchError
                  : "Pick from Favorites while offline, or reconnect and retry."
              }
              primaryLabel="Retry search"
              onPrimary={() => setRetryKey((k) => k + 1)}
              secondaryLabel={!isConnected ? "Open Favorites" : undefined}
              onSecondary={
                !isConnected
                  ? () => {
                      setActiveTab("favorites");
                      setQuery("");
                    }
                  : undefined
              }
            />
          </View>
        ) : showEmptyState ? (
          <View className="flex-1 items-center justify-center mt-12">
            <StateView
              icon="search"
              tone="neutral"
              title={`No results for "${query}"`}
              description="Check the spelling or add it as a custom food."
              primaryLabel="Add custom food"
              primaryIcon="plus"
              onPrimary={onCustomFood}
            />
          </View>
        ) : isLoading && query.length >= 2 ? (
          <SearchResultsSkeleton count={5} />
        ) : !isIdleQuery ? (
          <View className="flex-col">
            {displayList.map((item, idx) => {
              const isSelected = isItemSelected(item.data);
              const isFav = favoriteNames.has(item.data.name.trim().toLowerCase());

              return (
                <View
                  key={item.data.id || `${item.data.name}-${idx}`}
                  style={
                    isSelected && isMultiSelectMode
                      ? { backgroundColor: "rgba(39, 39, 42, 0.5)" }
                      : {}
                  }
                  className="flex-row items-center py-4 border-b border-zinc-900"
                >
                  <Pressable
                    onPress={() => handlePress(item.data)}
                    onLongPress={() => handleLongPress(item.data)}
                    delayLongPress={500}
                    style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
                    className="flex-1 flex-row items-center"
                  >
                    {isMultiSelectMode && !singleSelectOnly && (
                      <View
                        className={`w-6 h-6 rounded-full border-2 items-center justify-center mr-3 ${
                          isSelected
                            ? "bg-green-500 border-green-500"
                            : "border-zinc-600 bg-transparent"
                        }`}
                      >
                        {isSelected && <Feather name="check" size={14} color="black" />}
                      </View>
                    )}

                    <View className="flex-1">
                      <Text className="font-bold text-white text-base mb-0.5">
                        {item.name}
                      </Text>
                      <View className="flex-row items-center gap-2 mt-1 flex-wrap">
                        <Text style={TABULAR_NUMS} className="text-sm text-zinc-400">
                          {formatConsumerServingLine(
                            item.data.calories,
                            item.data.servingSize,
                            item.data.unit,
                          )}
                        </Text>
                        {item.data.source === "custom" && (
                          <View className="bg-zinc-800 px-2 py-0.5 rounded">
                            <Text className="text-[11px] text-zinc-400 font-medium">
                              Custom
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() => handleToggleFavorite(item.data)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={isFav ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
                    className="p-2 ml-2"
                  >
                    <Feather
                      name="star"
                      size={18}
                      color={isFav ? "#facc15" : "#52525b"}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky Footer */}
      <View
        className="absolute bottom-0 left-0 right-0 px-4 pt-4"
        style={{
          paddingBottom: Math.max(insets.bottom, 24),
          backgroundColor: Platform.select({
            ios: "transparent",
            android: "black",
          }),
        }}
      >
        <View className="flex-col gap-3">
          {isMultiSelectMode && selectedItems.length > 0 && !singleSelectOnly && (
            <Animated.View entering={FadeInDown.duration(300)}>
              <Pressable
                onPress={handleContinue}
                style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.98 : 1 }] }]}
                className="w-full bg-green-500 rounded-2xl px-6 py-4 shadow-lg shadow-green-900/40 items-center justify-center flex-row"
              >
                <Text className="text-black font-bold text-base">
                  Continue with {selectedItems.length} item
                  {selectedItems.length > 1 ? "s" : ""}
                </Text>
              </Pressable>
            </Animated.View>
          )}

          <Pressable
            onPress={onCustomFood}
            style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
            className="w-full py-3 items-center justify-center flex-row"
          >
            <Text className="text-zinc-400 text-sm">Can&apos;t find your food? </Text>
            <Text className="text-green-500 font-medium text-sm underline">
              Add custom food
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
