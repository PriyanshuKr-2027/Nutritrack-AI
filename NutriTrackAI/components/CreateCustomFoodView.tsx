import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
  Alert,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { FoodItemData } from "./SearchFoodView";
import { supabase } from "../lib/supabase";
import { validateMacroValue } from "../lib/validation";

interface CreateCustomFoodViewProps {
  onBack: () => void;
  onComplete: (data: FoodItemData) => void;
}

const CATEGORIES = ["Snack", "Meal", "Drink", "Fruit"];

export function CreateCustomFoodView({
  onBack,
  onComplete,
}: CreateCustomFoodViewProps) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [portionType, setPortionType] = useState<"quantity" | "size" | null>(
    null
  );
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  
  // Nutrition States
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const isValid =
    name.trim().length > 0 && 
    category !== "" && 
    portionType !== null &&
    calories.trim().length > 0;

  const handleAddIngredient = () => {
    setIngredients([...ingredients, ""]);
  };

  const updateIngredient = (index: number, val: string) => {
    const newIngs = [...ingredients];
    newIngs[index] = val;
    setIngredients(newIngs);
  };

  const removeIngredient = (index: number) => {
    setIngredients(ingredients.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (!isValid) return;

    const checks = [
      validateMacroValue(calories, "Calories", true),
      validateMacroValue(protein, "Protein"),
      validateMacroValue(carbs, "Carbs"),
      validateMacroValue(fat, "Fat"),
    ];
    const invalid = checks.find((c) => !c.valid);
    if (invalid) {
      Alert.alert("Invalid value", invalid.error || "Check your nutrition values.");
      return;
    }

    setIsSaving(true);
    try {
      const cals = parseFloat(calories) || 0;
      const p = parseFloat(protein) || 0;
      const c = parseFloat(carbs) || 0;
      const f = parseFloat(fat) || 0;
      const cleanIngredients = ingredients.map((i) => i.trim()).filter(Boolean);
      const servingUnit = portionType === "quantity" ? "pieces" : "serving";
      const servingWeightG = portionType === "size" ? 250 : 100;

      const {
        data: { user },
      } = await supabase.auth.getUser();

      let savedId: string | undefined;
      if (user) {
        const basePayload = {
          user_id: user.id,
          name: name.trim(),
          calories_per_100g: cals,
          protein_per_100g: p,
          carbs_per_100g: c,
          fat_per_100g: f,
        };

        let { data: inserted, error } = await supabase
          .from("custom_foods")
          .insert({
            ...basePayload,
            ingredients: cleanIngredients,
            serving_unit: servingUnit,
            serving_weight_g: servingWeightG,
          })
          .select("id")
          .single();

        // Fallback if remote schema hasn't run 0001_schema.sql for the new columns yet
        if (error && (error.code === "PGRST204" || error.code === "42703")) {
          const retry = await supabase
            .from("custom_foods")
            .insert(basePayload)
            .select("id")
            .single();
          inserted = retry.data;
          error = retry.error;
        }

        if (error) {
          Alert.alert("Could not save custom food", error.message);
          return;
        }
        savedId = inserted?.id;
      }

      const data: FoodItemData = {
        id: savedId,
        name: name.trim(),
        mealType: category,
        calories: String(cals),
        protein: String(p),
        carbs: String(c),
        fat: String(f),
        fiber: "0",
        sugar: "0",
        servingSize: String(servingWeightG),
        unit: servingUnit,
        portionType: portionType === "quantity" ? "quantity" : "size",
        source: "custom",
      };

      onComplete(data);
    } catch (err: any) {
      Alert.alert("Error", err?.message || "Could not create custom food.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-black w-full"
    >
      {/* Header */}
      <View
        className="p-4 flex-row items-center gap-4 z-10 shrink-0"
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
        <Text className="text-lg font-bold flex-1 text-center pr-8 text-white">
          Add custom food
        </Text>
      </View>

      {/* Form Content */}
      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Food Name */}
        <View className="mb-6 mt-4">
          <Text className="text-sm font-medium text-zinc-300 mb-2">
            Food Name
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g., Homemade Paratha"
            placeholderTextColor="#71717a"
            className="w-full bg-zinc-900 rounded-2xl px-4 py-4 text-white border border-transparent"
          />
        </View>

        {/* Category Dropdown */}
        <View className="mb-8 relative z-50">
          <Text className="text-sm font-medium text-zinc-300 mb-2">
            Category
          </Text>
          <Pressable
            onPress={() => setIsDropdownOpen(!isDropdownOpen)}
            className={`w-full bg-zinc-900 rounded-2xl px-4 py-4 flex-row items-center justify-between border ${
              isDropdownOpen ? "border-green-500" : "border-transparent"
            }`}
          >
            <Text className={category ? "text-white" : "text-zinc-400"}>
              {category || "Select category"}
            </Text>
            <Feather
              name={isDropdownOpen ? "chevron-up" : "chevron-down"}
              size={20}
              color="#71717a"
            />
          </Pressable>

          {isDropdownOpen && (
            <Animated.View
              entering={FadeIn.duration(200)}
              exiting={FadeOut.duration(200)}
              className="mt-2 bg-zinc-900 rounded-2xl border border-zinc-800 overflow-hidden shadow-xl"
            >
              {CATEGORIES.map((cat, index) => (
                <Pressable
                  key={cat}
                  onPress={() => {
                    setCategory(cat);
                    setIsDropdownOpen(false);
                  }}
                  style={({ pressed }) => [
                    { backgroundColor: pressed ? "#27272a" : "transparent" },
                  ]}
                  className={`w-full flex-row items-center justify-between px-4 py-4 ${
                    index < CATEGORIES.length - 1
                      ? "border-b border-zinc-800/50"
                      : ""
                  }`}
                >
                  <Text className="text-zinc-300">{cat}</Text>
                  {category === cat && (
                    <Feather name="check" size={16} color="#22c55e" />
                  )}
                </Pressable>
              ))}
            </Animated.View>
          )}
        </View>

        {/* Portion Type */}
        <View className="mb-8 z-10">
          <Text className="text-sm font-medium text-white mb-4">
            How is this food usually eaten?
          </Text>

          <View className="flex-col gap-3">
            {/* Quantity Option */}
            <Pressable
              onPress={() => setPortionType("quantity")}
              className={`p-4 rounded-2xl border flex-row items-center justify-between ${
                portionType === "quantity"
                  ? "bg-green-500/10 border-green-500"
                  : "bg-zinc-900/50 border-zinc-800"
              }`}
            >
              <View>
                <Text className="font-bold text-white mb-0.5">Quantity</Text>
                <Text className="text-xs text-zinc-400">pieces / plates</Text>
              </View>
              <View
                className={`w-6 h-6 rounded-full border items-center justify-center ${
                  portionType === "quantity"
                    ? "border-green-500"
                    : "border-zinc-600"
                }`}
              >
                {portionType === "quantity" && (
                  <View className="w-3 h-3 rounded-full bg-green-500" />
                )}
              </View>
            </Pressable>

            {/* Size Option */}
            <Pressable
              onPress={() => setPortionType("size")}
              className={`p-4 rounded-2xl border flex-row items-center justify-between ${
                portionType === "size"
                  ? "bg-green-500/10 border-green-500"
                  : "bg-zinc-900/50 border-zinc-800"
              }`}
            >
              <View>
                <Text className="font-bold text-white mb-0.5">Size</Text>
                <Text className="text-xs text-zinc-400">
                  small / medium / large
                </Text>
              </View>
              <View
                className={`w-6 h-6 rounded-full border items-center justify-center ${
                  portionType === "size"
                    ? "border-green-500"
                    : "border-zinc-600"
                }`}
              >
                {portionType === "size" && (
                  <View className="w-3 h-3 rounded-full bg-green-500" />
                )}
              </View>
            </Pressable>
          </View>

          <Text className="text-xs text-zinc-400 mt-3">
            This helps us choose the right portion controls later.
          </Text>
        </View>

        {/* Nutrition Inputs */}
        <View className="mb-8 z-10">
          <Text className="text-sm font-medium text-white mb-4">
            {portionType === "size" ? "Nutrition per 100 g · Medium portion 250 g" : "Nutrition per piece (100 g)"}
          </Text>
          
          <View className="flex-row gap-4 mb-4">
            <View className="flex-1">
              <Text className="text-sm font-medium text-zinc-400 mb-2">Calories (cal) *</Text>
              <TextInput
                value={calories}
                onChangeText={setCalories}
                placeholder="0"
                placeholderTextColor="#71717a"
                keyboardType="numeric"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-4 text-white text-base"
              />
            </View>
            <View className="flex-1">
              <Text className="text-sm font-medium text-zinc-400 mb-2">Protein (g)</Text>
              <TextInput
                value={protein}
                onChangeText={setProtein}
                placeholder="0"
                placeholderTextColor="#71717a"
                keyboardType="numeric"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-4 text-white text-base"
              />
            </View>
          </View>
          
          <View className="flex-row gap-4">
            <View className="flex-1">
              <Text className="text-sm font-medium text-zinc-400 mb-2">Carbs (g)</Text>
              <TextInput
                value={carbs}
                onChangeText={setCarbs}
                placeholder="0"
                placeholderTextColor="#71717a"
                keyboardType="numeric"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-4 text-white text-base"
              />
            </View>
            <View className="flex-1">
              <Text className="text-sm font-medium text-zinc-400 mb-2">Fat (g)</Text>
              <TextInput
                value={fat}
                onChangeText={setFat}
                placeholder="0"
                placeholderTextColor="#71717a"
                keyboardType="numeric"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-4 text-white text-base"
              />
            </View>
          </View>
        </View>

        {/* Ingredient Template */}
        <View className="z-10">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-sm font-medium text-white">
              Ingredient template{" "}
              <Text className="text-zinc-400 font-normal">(optional)</Text>
            </Text>
          </View>

          <View className="flex-col gap-3 mb-4">
            {ingredients.map((ing, idx) => (
              <View key={idx} className="flex-row items-center gap-3">
                <TextInput
                  value={ing}
                  onChangeText={(val) => updateIngredient(idx, val)}
                  placeholder="Ingredient name"
                  placeholderTextColor="#71717a"
                  autoFocus={ing === ""}
                  className="flex-1 bg-zinc-900 rounded-xl px-4 py-3 text-white border border-zinc-800 text-sm"
                />
                <Pressable
                  onPress={() => removeIngredient(idx)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ingredient ${ing || idx + 1}`}
                  className="w-10 h-10 items-center justify-center"
                >
                  <Feather name="trash-2" size={18} color="#71717a" />
                </Pressable>
              </View>
            ))}
          </View>

          <Pressable
            onPress={handleAddIngredient}
            style={({ pressed }) => [
              { backgroundColor: pressed ? "#27272a" : "rgba(24, 24, 27, 0.5)" },
            ]}
            className="w-full py-4 rounded-2xl border border-zinc-800 flex-row items-center justify-center gap-2"
          >
            <Feather name="plus" size={18} color="#22c55e" />
            <Text className="text-green-500 font-medium">Add ingredient</Text>
          </Pressable>
        </View>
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
          onPress={handleSubmit}
          disabled={!isValid || isSaving}
          style={({ pressed }) => [
            { transform: [{ scale: pressed && isValid && !isSaving ? 0.98 : 1 }] },
          ]}
          className={`w-full py-4 rounded-full flex-row items-center justify-center gap-2 ${
            isValid
              ? "bg-green-800 shadow-lg shadow-green-900/50"
              : "bg-zinc-800"
          }`}
        >
          <Text
            className={`text-lg font-bold ${
              isValid ? "text-white" : "text-zinc-400"
            }`}
          >
            {isSaving ? "Saving..." : "Create & Continue"}
          </Text>
          {isValid && !isSaving && (
            <Feather
              name="arrow-right"
              size={20}
              color="white"
              style={{ marginTop: 2 }}
            />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
