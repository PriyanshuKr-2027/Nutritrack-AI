import { localMealLabel } from '../lib/dateUtils';
import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInUp } from "react-native-reanimated";
import { ImageWithFallback } from "./ImageWithFallback";
import { getFoodCategoryUri } from "../lib/foodVisuals";
import { FoodItemData } from "./SearchFoodView";
import { TABULAR_NUMS, hapticSelection } from "../lib/motion";

const FALLBACK_FOOD_DATA: FoodItemData = {
  name: "Unknown Food",
  calories: "0",
  protein: "0",
  carbs: "0",
  fat: "0",
  fiber: "0",
  sugar: "0",
  servingSize: "1",
  mealType: "Meal",
};

export type PortionType = "quantity" | "size";

export interface Ingredient {
  id: string;
  name: string;
  detail: string;
  amount: string;
  iconType?: "wheat" | "egg" | "utensils" | "color";
  iconColor?: string;
}

export interface EditEntryViewProps {
  onBack: () => void;
  onConfirm: (entry: {
    foodData: FoodItemData;
    quantity: number;
    mealType: string;
    totalWeightProcessed: number;
    calculatedCalories: number;
    calculatedProtein: number;
    calculatedCarbs: number;
    calculatedFat: number;
    calculatedFiber: number;
  }) => void;
  onAddIngredient: () => void;
  initialData?: FoodItemData;
  addedIngredients?: Ingredient[];
  mockIngredients?: Ingredient[];
}

export function EditEntryView({
  onBack,
  onConfirm,
  onAddIngredient,
  initialData = FALLBACK_FOOD_DATA,
  addedIngredients = [],
  mockIngredients = [],
}: EditEntryViewProps) {
  const insets = useSafeAreaInsets();

  const unitLower = (initialData.unit || "").toLowerCase();
  const isWeightMode =
    initialData.portionType === "weight" ||
    (!initialData.portionType && (unitLower === "g" || unitLower === "ml"));
  const isSizeType =
    initialData.portionType === "size" ||
    (!initialData.portionType &&
      !isWeightMode &&
      (unitLower.includes("bowl") || unitLower.includes("serve") || unitLower.includes("plate")));

  const initialWeightG = Math.max(1, parseFloat(initialData.servingSize) || 100);
  const [grams, setGrams] = useState(initialWeightG);
  const [quantity, setQuantity] = useState(1);
  const [selectedSize, setSelectedSize] = useState("Medium");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualWeight, setManualWeight] = useState("");
  const [deletedIds, setDeletedIds] = useState<string[]>([]);

  const handleDecrement = () => {
    setManualWeight("");
    if (isWeightMode) {
      setGrams((g) => Math.max(10, g - 25));
    } else {
      setQuantity((q) => Math.max(0.5, Math.round((q - 0.5) * 10) / 10));
    }
  };

  const handleIncrement = () => {
    setManualWeight("");
    if (isWeightMode) {
      setGrams((g) => Math.min(2000, g + 25));
    } else {
      setQuantity((q) => Math.round((q + 0.5) * 10) / 10);
    }
  };

  const handleDeleteIngredient = (id: string) => {
    setDeletedIds((prev) => [...prev, id]);
  };

  const sizes = ["Small", "Medium", "Large"];

  const MEAL_TYPES = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const [selectedMealType, setSelectedMealType] = useState(
    MEAL_TYPES.includes(initialData.mealType) ? initialData.mealType : localMealLabel()
  );

  const [isSaving, setIsSaving] = useState(false);

  // Derived weight (fixes the 100x bug where servingSize="100" set quantity=100 * 100g = 10,000g)
  const parsedManualWeight = parseFloat(manualWeight);
  const hasManualWeight = manualWeight.trim().length > 0 && Number.isFinite(parsedManualWeight) && parsedManualWeight >= 0;

  const calculatedWeight = hasManualWeight
    ? parsedManualWeight
    : isWeightMode
    ? grams
    : isSizeType
    ? (selectedSize === "Small" ? 150 : selectedSize === "Large" ? 350 : 250) * quantity
    : initialWeightG * quantity;

  const effectiveQuantity = isWeightMode
    ? Math.max(0.01, Math.round((calculatedWeight / 100) * 100) / 100)
    : quantity;

  // Macros per 1g
  const calPerG = (parseFloat(initialData.calories) || 0) / 100;
  const pPerG = (parseFloat(initialData.protein) || 0) / 100;
  const cPerG = (parseFloat(initialData.carbs) || 0) / 100;
  const fPerG = (parseFloat(initialData.fat) || 0) / 100;
  const fibPerG = (parseFloat(initialData.fiber) || 0) / 100;

  // Live calculated macros
  const displayCalories = Math.round(calPerG * calculatedWeight);
  const displayProtein = Math.round(pPerG * calculatedWeight * 10) / 10;
  const displayCarbs = Math.round(cPerG * calculatedWeight * 10) / 10;
  const displayFat = Math.round(fPerG * calculatedWeight * 10) / 10;
  const displayFiber = Math.round(fibPerG * calculatedWeight * 10) / 10;

  const handleConfirm = async () => {
    setIsSaving(true);
    try {
      await onConfirm({
        foodData: initialData,
        quantity: effectiveQuantity,
        mealType: selectedMealType,
        totalWeightProcessed: Math.round(calculatedWeight * 10) / 10,
        calculatedCalories: displayCalories,
        calculatedProtein: displayProtein,
        calculatedCarbs: displayCarbs,
        calculatedFat: displayFat,
        calculatedFiber: displayFiber,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const renderIcon = (ing: Ingredient) => {
    if (ing.iconType === "wheat") {
      return <Feather name="wind" size={16} color="#ca8a04" />; // Closest to wheat
    }
    if (ing.iconType === "color" && ing.iconColor) {
      return (
        <View
          style={{ backgroundColor: ing.iconColor }}
          className="w-3 h-3 rounded-full"
        />
      );
    }
    return <Feather name="coffee" size={16} color="#a1a1aa" />;
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-black w-full"
    >
      {/* Header */}
      <View
        className="p-4 flex-row items-center justify-between z-10"
        style={{ paddingTop: Math.max(insets.top, 16) }}
      >
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            { transform: [{ scale: pressed ? 0.9 : 1 }] },
          ]}
          className="w-10 h-10 rounded-full bg-zinc-900 items-center justify-center"
        >
          <Feather name="arrow-left" size={20} color="white" />
        </Pressable>
        <Text className="text-sm font-semibold tracking-wide text-zinc-400 uppercase">
          Review & Adjust
        </Text>
        <View className="w-10" />
      </View>

      {/* Scrollable Content */}
      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Food Image */}
        <View className="items-center justify-center mb-6 mt-2">
          <View className="w-40 h-40 rounded-full overflow-hidden border-2 border-zinc-800 bg-zinc-900 shadow-2xl">
             <ImageWithFallback
                source={{ uri: getFoodCategoryUri(initialData.name) }}
                foodName={initialData.name}
                className="w-full h-full"
              />
          </View>
        </View>

        {/* Title Section */}
        <View className="items-center mb-6">
          <Text className="text-3xl font-bold text-white text-center mb-2">
            {initialData.name}
          </Text>
          {/* Total Calories Live Display */}
          <View className="flex-row items-baseline gap-1 mb-4">
            <Text style={[TABULAR_NUMS, { letterSpacing: -0.8 }]} className="text-3xl font-bold text-white">
              {displayCalories}
            </Text>
            <Text className="text-sm text-zinc-400">cal</Text>
          </View>

          {/* Meal Type Selection */}
          <View className="flex-row items-center justify-center gap-2 flex-wrap">
            {MEAL_TYPES.map((type) => {
              const isActive = selectedMealType === type;
              return (
                <Pressable
                  key={type}
                  onPress={() => {
                    hapticSelection();
                    setSelectedMealType(type);
                  }}
                  className={`flex-row items-center gap-1.5 px-3 py-1.5 justify-center rounded-full border border-transparent ${
                    isActive ? "bg-zinc-800 border-zinc-700" : ""
                  }`}
                >
                  <Text
                    className={`text-sm ${
                      isActive ? "text-white font-medium" : "text-zinc-400"
                    }`}
                  >
                    {type}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View className="mt-4 flex-row items-center justify-center gap-6">
            <View className="flex-col items-center">
              <Text className="text-sm font-bold text-zinc-300">{displayProtein}g</Text>
              <Text className="text-[11px] text-zinc-400 uppercase tracking-wider">Protein</Text>
            </View>
            <View className="flex-col items-center">
              <Text className="text-sm font-bold text-zinc-300">{displayCarbs}g</Text>
              <Text className="text-[11px] text-zinc-400 uppercase tracking-wider">Carbs</Text>
            </View>
            <View className="flex-col items-center">
              <Text className="text-sm font-bold text-zinc-300">{displayFat}g</Text>
              <Text className="text-[11px] text-zinc-400 uppercase tracking-wider">Fat</Text>
            </View>
          </View>
        </View>

        {/* Portion Card */}
        <View className="bg-zinc-900 rounded-3xl p-6 mb-8 border border-zinc-800">
          {/* Size Selector (Conditional) */}
          {isSizeType && (
            <View className="mb-6">
              <Text className="text-sm text-zinc-400 font-medium mb-3 uppercase tracking-wider">
                Serving Size
              </Text>
              <View className="flex-row bg-zinc-800/50 p-1 rounded-full">
                {sizes.map((size) => {
                  const isSelected = selectedSize === size;
                  return (
                    <Pressable
                      key={size}
                      onPress={() => setSelectedSize(size)}
                      className={`flex-1 py-2 items-center justify-center rounded-full ${
                        isSelected
                          ? "bg-green-800/30 border border-green-700/50"
                          : ""
                      }`}
                    >
                      <Text
                        className={`text-sm font-medium ${
                          isSelected ? "text-green-400" : "text-zinc-400"
                        }`}
                      >
                        {size}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* Quantity / Weight Control */}
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-base font-medium text-white">
              {isWeightMode ? "Weight" : "Quantity"}
            </Text>
            <Text className="text-sm text-zinc-400">
              {isWeightMode ? `${Math.round(calculatedWeight)} g` : initialData.unit || "serving"}
            </Text>
          </View>

          <View className="flex-row items-center justify-between gap-4 h-16 bg-zinc-950/50 rounded-2xl px-2 border border-zinc-800/50">
            <Pressable
              onPress={handleDecrement}
              accessibilityRole="button"
              accessibilityLabel="Decrease portion"
              style={({ pressed }) => [
                { transform: [{ scale: pressed ? 0.95 : 1 }] },
              ]}
              className="w-12 h-12 items-center justify-center rounded-xl bg-zinc-800"
            >
              <Feather name="minus" size={20} color="#d4d4d8" />
            </Pressable>

            <Text className="text-3xl font-semibold min-w-[80px] text-center text-white tabular-nums">
              {isWeightMode ? `${Math.round(calculatedWeight)}g` : quantity}
            </Text>

            <Pressable
              onPress={handleIncrement}
              accessibilityRole="button"
              accessibilityLabel="Increase portion"
              style={({ pressed }) => [
                { transform: [{ scale: pressed ? 0.95 : 1 }] },
                {
                  shadowColor: "#22c55e",
                  shadowOffset: { width: 0, height: 0 },
                  shadowOpacity: 0.4,
                  shadowRadius: 15,
                  elevation: 8,
                },
              ]}
              className="w-12 h-12 items-center justify-center rounded-xl bg-green-500"
            >
              <Feather name="plus" size={20} color="black" />
            </Pressable>
          </View>

          {/* Advanced / Precise Adjustment */}
          <View className="mt-6 items-center">
            <Pressable
              onPress={() => setShowAdvanced(!showAdvanced)}
              className="flex-row items-center gap-1"
            >
              <Text className="text-sm text-green-500 font-medium">
                Adjust precisely
              </Text>
              <Feather
                name={showAdvanced ? "chevron-up" : "chevron-down"}
                size={16}
                color="#22c55e"
              />
            </Pressable>

            {showAdvanced && (
              <Animated.View
                entering={FadeInUp.duration(200)}
                className="w-full mt-4 pt-4 border-t border-zinc-800"
              >
                <Text className="text-xs text-zinc-400 mb-2 uppercase tracking-wider">
                  Manual Weight (g)
                </Text>
                <TextInput
                  value={manualWeight}
                  onChangeText={setManualWeight}
                  placeholder="e.g. 150"
                  placeholderTextColor="#71717a"
                  keyboardType="numeric"
                  className="w-full bg-black border border-zinc-700 rounded-xl px-4 py-3 text-white"
                />
              </Animated.View>
            )}
          </View>
        </View>

        {/* Ingredients Section (only shown when food has ingredients) */}
        {[...mockIngredients, ...addedIngredients].filter((ing) => !deletedIds.includes(ing.id)).length > 0 && (
          <View className="mb-4">
            <Text className="text-base font-medium text-white mb-4">
              Ingredients
            </Text>
            <View className="flex-col gap-3">
              {[...mockIngredients, ...addedIngredients]
                .filter((ing) => !deletedIds.includes(ing.id))
                .map((ing) => (
                  <View
                    key={ing.id}
                    className="bg-zinc-900 border border-zinc-800 p-4 rounded-2xl flex-row items-center justify-between"
                  >
                    <View className="flex-row items-center gap-4 flex-1 pr-4">
                      <View className="w-10 h-10 rounded-full bg-zinc-800 items-center justify-center">
                        {renderIcon(ing)}
                      </View>
                      <View className="flex-1">
                        <Text className="font-medium text-white mb-0.5">
                          {ing.name}
                        </Text>
                        <Text className="text-xs text-zinc-400">
                          {ing.detail}
                        </Text>
                      </View>
                    </View>
                    <View className="flex-row items-center gap-3">
                      <Text className="text-sm text-zinc-300 font-medium">
                        {ing.amount}
                      </Text>
                      <Pressable
                        onPress={() => handleDeleteIngredient(ing.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${ing.name}`}
                        style={({ pressed }) => [
                          { opacity: pressed ? 0.5 : 1 },
                        ]}
                        className="w-8 h-8 items-center justify-center rounded-full bg-zinc-800/50"
                      >
                        <Feather name="trash-2" size={16} color="#71717a" />
                      </Pressable>
                    </View>
                  </View>
                ))}
            </View>

            <Pressable
              onPress={onAddIngredient}
              style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
              className="w-full py-4 mt-2 flex-row items-center justify-center gap-2"
            >
              <Feather name="plus" size={16} color="#71717a" />
              <Text className="text-zinc-400 text-sm font-medium">
                Add another item
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {/* Footer Action */}
      <View
        className="absolute bottom-0 left-0 right-0 p-6 pt-12 z-20"
        style={{
          paddingBottom: Math.max(insets.bottom, 24),
          backgroundColor: Platform.select({
            ios: "transparent",
            android: "black",
          }),
        }}
      >
        <Pressable
          onPress={handleConfirm}
          disabled={isSaving}
          style={({ pressed }) => [
            { transform: [{ scale: pressed && !isSaving ? 0.98 : 1 }] },
            { opacity: isSaving ? 0.7 : 1 }
          ]}
          className="w-full bg-green-500 py-4 rounded-full items-center shadow-lg shadow-green-900/30 flex-row justify-center"
        >
          <Text className="text-black text-lg font-bold">
            {isSaving ? "Saving..." : "Log Food"}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
