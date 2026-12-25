import { Alert as LabelAlert } from 'react-native';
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
import { ImageWithFallback } from "./ImageWithFallback";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TABULAR_NUMS } from "../lib/motion";
import type { LabelData, MealType } from "../lib/types";

export type { LabelData };

const MEAL_TYPE_OPTIONS: { id: MealType; label: string }[] = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "snack", label: "Snack" },
];

interface LabelResultViewProps {
  onBack: () => void;
  onConfirm: (data: LabelData, servings: number) => void | Promise<void>;
  initialData: LabelData;
  capturedImage?: string;
}

export function LabelResultView({
  onBack,
  onConfirm,
  initialData,
  capturedImage,
}: LabelResultViewProps) {
  const [servings, setServings] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const [showDetailsEditor, setShowDetailsEditor] = useState(
    !!initialData.reviewLabel || !(parseFloat(initialData.calories) > 0),
  );
  const [editedData, setEditedData] = useState<LabelData>({
    ...initialData,
    productName: initialData.productName ?? "",
    mealType: initialData.mealType ?? "snack",
  });
  const insets = useSafeAreaInsets();

  const handleFieldChange = <K extends keyof LabelData>(field: K, value: LabelData[K]) => {
    setEditedData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async () => {
    if (isSaving) return;
    if (editedData.reviewLabel && [editedData.calories, editedData.protein, editedData.carbs, editedData.fat]
      .some(v => !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0)) {
      LabelAlert.alert("Check nutrition", "Enter calories, protein, carbs and fat per serving. Use 0 only when the label says zero.");
      setShowDetailsEditor(true);
      return;
    }
    setIsSaving(true);
    try {
      await onConfirm(editedData, servings);
    } finally {
      setIsSaving(false);
    }
  };

  const incrementServings = () => setServings((s) => s + 1);
  const decrementServings = () => setServings((s) => Math.max(1, s - 1));

  // Calculate totals based on servings
  const calculateTotal = (baseValue: string): string => {
    const num = parseFloat(baseValue) || 0;
    return (num * servings).toFixed(1);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-black w-full"
    >
      {/* Header */}
      <View
        className="p-4 flex-row items-center justify-between z-10 border-b border-zinc-900"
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
        <Text className="text-base font-semibold text-white">
          Packaged Food
        </Text>
        <View className="w-10" />
      </View>

      {/* Scrollable Content */}
      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 160 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Captured Label Preview */}
        {capturedImage && (
          <View className="mt-4 mb-4">
            <View className="w-full h-40 rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-900">
              <ImageWithFallback
                source={{ uri: capturedImage }}
                style={{ width: "100%", height: "100%", resizeMode: "contain" }}
              />
            </View>
          </View>
        )}

        {initialData.per100Calories && (
          <Text className="text-zinc-300 mb-2">Label reference · {initialData.per100Calories} kcal per 100 {initialData.servingSize.includes("ml") ? "ml" : "g"}</Text>
        )}
        {initialData.reviewLabel && (
          <Text className="text-amber-300 mb-3">Check serving size and macros against the pack. Fill missing values below before saving.</Text>
        )}
        {/* Combined Live Nutrition Summary + Servings Counter */}
        <View className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 mb-4 mt-4">
          <View className="flex-row items-start justify-between mb-4">
            <View className="flex-1 pr-3">
              <Text className="text-lg font-bold text-white" numberOfLines={1}>
                {editedData.productName?.trim() || "Packaged Food"}
              </Text>
              <Text className="text-xs text-zinc-400 mt-0.5">
                {editedData.servingSize || "1 serving"} per serving
              </Text>
            </View>
            <View className="items-end">
              <Text style={TABULAR_NUMS} className="text-2xl font-bold text-green-400">
                {Math.round(parseFloat(calculateTotal(editedData.calories)))} cal
              </Text>
              <Text className="text-[11px] text-zinc-400">Total</Text>
            </View>
          </View>

          <View className="flex-row justify-between gap-2 mb-4">
            <View className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl py-2 items-center">
              <Text style={TABULAR_NUMS} className="text-xs font-semibold text-cyan-400">
                P {calculateTotal(editedData.protein)}g
              </Text>
            </View>
            <View className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl py-2 items-center">
              <Text style={TABULAR_NUMS} className="text-xs font-semibold text-yellow-400">
                C {calculateTotal(editedData.carbs)}g
              </Text>
            </View>
            <View className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl py-2 items-center">
              <Text style={TABULAR_NUMS} className="text-xs font-semibold text-blue-400">
                F {calculateTotal(editedData.fat)}g
              </Text>
            </View>
            <View className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl py-2 items-center">
              <Text style={TABULAR_NUMS} className="text-xs font-semibold text-emerald-400">
                S {calculateTotal(editedData.sugar)}g
              </Text>
            </View>
          </View>

          <View className="flex-row items-center justify-between gap-4 h-14 bg-zinc-950/60 border border-zinc-800 rounded-2xl px-2">
            <Pressable
              onPress={decrementServings}
              accessibilityRole="button"
              accessibilityLabel="Decrease servings"
              style={({ pressed }) => [
                { transform: [{ scale: pressed ? 0.95 : 1 }] },
              ]}
              className="w-10 h-10 items-center justify-center rounded-xl bg-zinc-800"
            >
              <Feather name="minus" size={18} color="#d4d4d8" />
            </Pressable>

            <Text style={TABULAR_NUMS} className="text-lg font-semibold text-center text-white">
              {servings} {servings === 1 ? "serving" : "servings"}
            </Text>

            <Pressable
              onPress={incrementServings}
              accessibilityRole="button"
              accessibilityLabel="Increase servings"
              style={({ pressed }) => [
                {
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                  shadowColor: "#22c55e",
                  shadowOffset: { width: 0, height: 0 },
                  shadowOpacity: 0.4,
                  shadowRadius: 12,
                  elevation: 6,
                },
              ]}
              className="w-10 h-10 items-center justify-center rounded-xl bg-green-500"
            >
              <Feather name="plus" size={18} color="black" />
            </Pressable>
          </View>
        </View>

        {/* Meal Type Selector */}
        <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-4">
          <Text className="text-xs text-zinc-400 font-medium mb-2.5">
            Add to meal
          </Text>
          <View className="flex-row gap-2">
            {MEAL_TYPE_OPTIONS.map((opt) => {
              const active = (editedData.mealType ?? "snack") === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => handleFieldChange("mealType", opt.id)}
                  className={`flex-1 py-2 rounded-full border items-center ${
                    active
                      ? "bg-green-500/20 border-green-500"
                      : "bg-zinc-950 border-zinc-800"
                  }`}
                >
                  <Text
                    className={`text-xs font-medium ${
                      active ? "text-green-400" : "text-zinc-400"
                    }`}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Expandable Details Editor */}
        <Pressable
          onPress={() => setShowDetailsEditor((v) => !v)}
          className="bg-zinc-900/70 border border-zinc-800 rounded-2xl px-4 py-3.5 flex-row items-center justify-between mb-4"
        >
          <Text className="text-sm font-medium text-zinc-300">
            Adjust calories or pack details
          </Text>
          <Feather
            name={showDetailsEditor ? "chevron-up" : "chevron-down"}
            size={18}
            color="#a1a1aa"
          />
        </Pressable>

        {showDetailsEditor && (
        <View className="mb-6">
          {/* Product Name */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium mb-2">
              Product Name
            </Text>
            <TextInput
              value={editedData.productName ?? ""}
              onChangeText={(val) => handleFieldChange("productName", val)}
              placeholder="e.g., Masala Oats"
              placeholderTextColor="#52525b"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Serving Size */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium mb-2">
              Serving Size
            </Text>
            <TextInput
              value={editedData.servingSize}
              onChangeText={(val) => handleFieldChange("servingSize", val)}
              placeholder="e.g., 1 cup (240ml)"
              placeholderTextColor="#52525b"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Calories */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Calories
              </Text>
              <Text className="text-sm text-green-400 font-bold">
                {calculateTotal(editedData.calories)} cal total
              </Text>
            </View>
            <TextInput
              value={editedData.calories}
              onChangeText={(val) => handleFieldChange("calories", val)}
              placeholder="e.g., 200"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Protein */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Protein (g)
              </Text>
              <Text className="text-sm text-zinc-400 font-medium">
                {calculateTotal(editedData.protein)}g
              </Text>
            </View>
            <TextInput
              value={editedData.protein}
              onChangeText={(val) => handleFieldChange("protein", val)}
              placeholder="e.g., 8"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Carbs */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Carbs (g)
              </Text>
              <Text className="text-sm text-zinc-400 font-medium">
                {calculateTotal(editedData.carbs)}g
              </Text>
            </View>
            <TextInput
              value={editedData.carbs}
              onChangeText={(val) => handleFieldChange("carbs", val)}
              placeholder="e.g., 24"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Fat */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Fat (g)
              </Text>
              <Text className="text-sm text-zinc-400 font-medium">
                {calculateTotal(editedData.fat)}g
              </Text>
            </View>
            <TextInput
              value={editedData.fat}
              onChangeText={(val) => handleFieldChange("fat", val)}
              placeholder="e.g., 8"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Sodium */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Sodium (mg)
              </Text>
              <Text className="text-sm text-zinc-400 font-medium">
                {calculateTotal(editedData.sodium)}mg
              </Text>
            </View>
            <TextInput
              value={editedData.sodium}
              onChangeText={(val) => handleFieldChange("sodium", val)}
              placeholder="e.g., 140"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>

          {/* Sugar */}
          <View className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-xs text-zinc-400 uppercase tracking-wider font-medium">
                Sugar (g)
              </Text>
              <Text className="text-sm text-zinc-400 font-medium">
                {calculateTotal(editedData.sugar)}g
              </Text>
            </View>
            <TextInput
              value={editedData.sugar}
              onChangeText={(val) => handleFieldChange("sugar", val)}
              placeholder="e.g., 12"
              placeholderTextColor="#52525b"
              keyboardType="numeric"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white"
            />
          </View>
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
            android: "rgba(0,0,0,0.8)",
          }),
        }}
      >
        <Pressable
          onPress={handleSubmit}
          disabled={isSaving}
          style={({ pressed }) => [
            {
              transform: [{ scale: pressed && !isSaving ? 0.98 : 1 }],
              opacity: isSaving ? 0.7 : 1,
              shadowColor: "#22c55e",
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.4,
              shadowRadius: 20,
              elevation: 8,
            },
          ]}
          className="w-full bg-green-500 py-4 rounded-full items-center justify-center"
        >
          <Text className="text-black text-lg font-bold">
            {isSaving
              ? "Saving..."
              : `Add ${MEAL_TYPE_OPTIONS.find((m) => m.id === (editedData.mealType ?? "snack"))?.label ?? "Meal"} (${Math.round(parseFloat(calculateTotal(editedData.calories)))} cal)`}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
