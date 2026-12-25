import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, Layout } from 'react-native-reanimated';
import { ImageWithFallback } from './ImageWithFallback';
import { StateView } from './StateView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TABULAR_NUMS, hapticSelection, hapticLight } from '../lib/motion';
import { replaceDetection, consumedGrams, parseGramInput, withGramPortion, type FoodItem } from '../lib/nutritionLookup';
import type { CachedMealPattern } from '../lib/mealCache';

import type { MealType } from '../lib/types';

export type { FoodItem };

interface MultiItemConfirmViewProps {
  review?: { missing: FoodItem[]; unresolved: string[] };
  onBack: () => void;
  onConfirm: (items: FoodItem[]) => void | Promise<void>;
  mealType: MealType;
  onMealTypeChange: (type: MealType) => void;
  items: FoodItem[];
  setItems: React.Dispatch<React.SetStateAction<FoodItem[]>>;
  onDismissCache: () => void;
  capturedImage?: string;
  onAddItem?: () => void;
  onReplaceItem?: (itemId: string) => void;
  cacheMatch?: CachedMealPattern | null;
}

type InputMode = 'serving' | 'grams';

export function MultiItemConfirmView({
  review,
  onBack,
  onConfirm,
  items,
  mealType,
  onMealTypeChange,
  setItems,
  onDismissCache,
  capturedImage,
  onAddItem,
  onReplaceItem,
  cacheMatch,
}: MultiItemConfirmViewProps) {
  const [saving, setSaving] = useState(false);
  const submitting = React.useRef(false);
  const submit = async (selection: FoodItem[]) => {
    if (submitting.current || !selection.length) return;
    submitting.current = true;
    setSaving(true);
    try {
      await onConfirm(selection);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };
  const [itemModes, setItemModes] = useState<Record<string, InputMode>>({});
  const [gramInputs, setGramInputs] = useState<Record<string, string>>({});
  const insets = useSafeAreaInsets();

  const invalidGrams = items.some(item =>
    itemModes[item.id] === 'grams' && parseGramInput(gramInputs[item.id] ?? '') === null
  );
  const disabled = saving || invalidGrams || !items.length;

  const recalcFromWeight = (item: FoodItem, nextQty: number, nextUnitWeight = item.defaultWeight): FoodItem => {
    const totalGrams = nextUnitWeight * nextQty;
    const calories = Math.round((totalGrams / 100) * item.calories_per_100g);
    const caloriesPerUnit = Math.round((nextUnitWeight / 100) * item.calories_per_100g);
    return {
      ...item,
      enteredGrams: undefined,
      quantity: nextQty,
      defaultWeight: nextUnitWeight,
      calories,
      caloriesPerUnit,
      unit:
        item.servingUnit && item.servingUnit !== 'g'
          ? `${nextQty} ${item.servingUnit} (${Math.round(totalGrams)}g)`
          : `${Math.round(totalGrams)}g`,
    };
  };

  const handleQuantityChange = (id: string, newQuantity: number) => {
    const clamped = Math.min(20, Math.max(0.5, Math.round(newQuantity * 2) / 2));
    setItems((prevItems) => {
      const target = prevItems.find((i) => i.id === id);
      if (target && target.quantity !== clamped) {
        hapticSelection();
      }
      return prevItems.map((item) =>
        item.id === id ? recalcFromWeight(item, clamped) : item,
      );
    });
  };

  const handleGramChange = (id: string, rawText: string) => {
    setGramInputs((prev) => ({ ...prev, [id]: rawText }));
    const grams = parseGramInput(rawText);
    if (grams === null) return;
    setItems(previous => previous.map(item => item.id === id ? withGramPortion(item, grams) : item));
  };

  const toggleItemMode = (item: FoodItem) => {
    hapticLight();
    const current = itemModes[item.id] ?? 'serving';
    const next: InputMode = current === 'serving' ? 'grams' : 'serving';
    if (next === 'grams') {
      const totalG = consumedGrams(item);
      setGramInputs((prev) => ({ ...prev, [item.id]: String(totalG) }));
    }
    setItemModes((prev) => ({ ...prev, [item.id]: next }));
  };

  const handleRemoveItem = (id: string) => {
    setItems((prevItems) => prevItems.filter((item) => item.id !== id));
  };

  const totalCalories = items.reduce((sum, item) => sum + item.calories, 0);
  const totalProtein = Math.round(
    items.reduce((sum, i) => sum + (consumedGrams(i) / 100) * i.protein_per_100g, 0),
  );
  const totalCarbs = Math.round(
    items.reduce((sum, i) => sum + (consumedGrams(i) / 100) * i.carbs_per_100g, 0),
  );
  const totalFat = Math.round(
    items.reduce((sum, i) => sum + (consumedGrams(i) / 100) * i.fat_per_100g, 0),
  );
  const totalFiber = Math.round(
    items.reduce((sum, i) => sum + (consumedGrams(i) / 100) * (i.fiber_per_100g || 0), 0),
  );

  const mealPicker = (
    <View className="w-full">
      <Text className="text-sm font-semibold text-zinc-300">Meal type</Text>
      <View className="flex-row gap-1 mt-2 mb-4">
        {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map(type => (
          <Pressable
            key={type}
            accessibilityRole="button"
            accessibilityState={{ selected: type === mealType }}
            onPress={() => onMealTypeChange(type)}
            className={`flex-1 rounded-full py-3 items-center ${type === mealType ? 'bg-green-500' : 'bg-zinc-800'}`}
          >
            <Text className={`capitalize text-xs font-semibold ${type === mealType ? 'text-black' : 'text-white'}`}>{type}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  if (cacheMatch) {
    const cachedCalories = cacheMatch.items.reduce((sum, item) => sum + item.calories, 0);
    return (
      <ScrollView className="flex-1 bg-black" contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 16 }}>
        <Animated.View
          entering={FadeIn.duration(300)}
          className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full items-center"
        >
          <View className="w-16 h-16 rounded-full bg-green-500/20 items-center justify-center mb-4">
            <Feather name="clock" size={32} color="#22c55e" />
          </View>

          <Text className="text-xl font-bold text-white mb-2 text-center">
            Looks like your usual meal!
          </Text>

          <View className="bg-zinc-950 w-full rounded-2xl p-4 my-4">
            {cacheMatch.items.map((item, idx) => (
              <View
                key={item.id || idx}
                className={`flex-row justify-between ${idx < cacheMatch.items.length - 1 ? 'mb-2' : ''}`}
              >
                <Text className="text-zinc-300 text-base">{item.quantity}x {item.name}</Text>
                <Text style={TABULAR_NUMS} className="text-zinc-400">{item.calories} cal</Text>
              </View>
            ))}
            <View className="border-t border-zinc-800 mt-2 pt-2 flex-row justify-between">
              <Text className="text-white font-bold">Total</Text>
              <Text style={TABULAR_NUMS} className="text-green-400 font-bold">{cachedCalories} cal</Text>
            </View>
          </View>

          {mealPicker}
          <Pressable
            disabled={saving}
            onPress={() => submit(cacheMatch.items)}
            style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.95 : 1 }] }]}
            className="w-full bg-green-500 py-4 rounded-full items-center justify-center mb-3"
          >
            <Text className="text-black font-bold text-lg">Yes, save this!</Text>
          </Pressable>

          <Pressable disabled={saving} onPress={onDismissCache} className="py-3">
            <Text className="text-zinc-400 font-medium">Not quite →</Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    );
  }

  return (
    <View pointerEvents={saving ? 'none' : 'auto'} className="flex-1 bg-black w-full">
      {/* Header */}
      <View
        className="p-4 flex-row items-center justify-between z-10 border-b border-zinc-900"
        style={{ paddingTop: Math.max(insets.top, 16) }}
      >
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.9 : 1 }] }]}
          className="w-10 h-10 rounded-full bg-zinc-900 items-center justify-center"
        >
          <Feather name="arrow-left" size={20} color="white" />
        </Pressable>
        <Text className="text-base font-semibold text-white">
          Your Meal
        </Text>
        <View className="w-10" />
      </View>

      {/* Scrollable Content */}
      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 160 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {capturedImage && (
          <View className="mt-6 mb-6">
            <View className="w-full h-48 rounded-3xl overflow-hidden border-2 border-zinc-800 bg-zinc-900">
              <ImageWithFallback
                source={{ uri: capturedImage }}
                style={{ width: '100%', height: '100%', resizeMode: 'cover' }}
              />
            </View>
          </View>
        )}

        {mealPicker}
        {/* Total Meal Summary Card */}
        <View className="bg-green-500/10 border border-green-500/30 rounded-3xl p-6 mb-6 mt-4">
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-sm text-green-400 font-medium mb-1">Total Meal</Text>
              <Text
                style={[TABULAR_NUMS, { letterSpacing: -1, lineHeight: 44 }]}
                className="text-4xl font-bold text-white"
              >
                {totalCalories}
              </Text>
            </View>
            <View className="items-end">
              <Text className="text-xs text-green-400 font-medium uppercase tracking-wider">
                cal
              </Text>
              <Text className="text-xs text-green-400/80 mt-1">
                {items.length} item{items.length !== 1 ? 's' : ''}
              </Text>
            </View>
          </View>

          <View className="mt-4 pt-4 border-t border-green-500/20 flex-row justify-between">
            <Text style={TABULAR_NUMS} className="text-xs text-cyan-300 font-medium">P: {totalProtein}g</Text>
            <Text style={TABULAR_NUMS} className="text-xs text-yellow-300 font-medium">C: {totalCarbs}g</Text>
            <Text style={TABULAR_NUMS} className="text-xs text-blue-300 font-medium">F: {totalFat}g</Text>
            <Text style={TABULAR_NUMS} className="text-xs text-emerald-300 font-medium">Fib: {totalFiber}g</Text>
          </View>
        </View>

        {/* Food Items List */}
        <View className="mb-6">
          <Text className="text-sm font-semibold text-zinc-400 mb-3">
            Dishes on your plate
          </Text>

          {review && (review.missing.length > 0 || review.unresolved.length > 0) && (
            <View className="mb-4">
              <Text className="text-zinc-300 text-sm mb-2">Anything missing? Tap to add</Text>
              <View className="flex-row flex-wrap gap-2">
                {review.missing.filter(d => !items.some(i => i.name === d.name)).map(d => (
                  <Pressable accessibilityRole="button" key={d.name} disabled={saving}
                    onPress={() => setItems(prev => prev.some(i => i.name === d.name) ? prev : [...prev, d])}
                    className="rounded-full border border-green-700 px-3 py-3">
                    <Text className="text-green-300">+ {d.name}</Text>
                  </Pressable>
                ))}
              </View>
              {review.unresolved.length > 0 && (
                <Pressable onPress={onAddItem} className="py-3" accessibilityRole="button">
                  <Text className="text-amber-300">Search for uncounted items · {review.unresolved.join(', ')}</Text>
                </Pressable>
              )}
            </View>
          )}
          {items.length === 0 && (
            <StateView
              card
              dashed
              compact
              icon="inbox"
              tone="neutral"
              title="No dishes on your plate"
              description="Add at least one food to save this meal."
              primaryLabel="Add food"
              primaryIcon="plus"
              onPrimary={onAddItem}
            />
          )}

          {items.map((item) => {
            const mode = itemModes[item.id] ?? 'serving';
            const totalGrams = consumedGrams(item);
            const unitLabel = item.servingUnit && item.servingUnit !== 'g' ? item.servingUnit : 'serving';

            return (
              <Animated.View
                key={item.id}
                layout={Layout.duration(220)}
                entering={FadeIn.duration(220)}
                exiting={FadeOut.duration(180)}
                className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 relative overflow-hidden mb-4"
              >
                {/* Top-right Swap + Delete */}
                <View className="absolute top-4 right-4 flex-row gap-2 z-10">
                  {onReplaceItem && (
                    <Pressable
                      disabled={invalidGrams}
                      onPress={() => {
                        hapticLight();
                        onReplaceItem(item.id);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Replace ${item.name}`}
                      style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
                      className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 items-center justify-center"
                    >
                      <Feather name="refresh-cw" size={14} color="#a1a1aa" />
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => handleRemoveItem(item.id)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.name}`}
                    style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
                    className="w-8 h-8 rounded-full bg-zinc-800 items-center justify-center"
                  >
                    <Feather name="trash-2" size={15} color="#71717a" />
                  </Pressable>
                </View>

                {/* Item Header */}
                <View className="flex-row items-center gap-4 mb-4">
                  <View className="w-16 h-16 rounded-2xl overflow-hidden bg-zinc-800 border border-zinc-700">
                    <ImageWithFallback
                      source={{ uri: item.image }}
                      foodName={item.name}
                      style={{ width: '100%', height: '100%', resizeMode: 'cover' }}
                    />
                  </View>
                  <View className="flex-1 pr-20">
                    <Text className="font-semibold text-base text-white mb-0.5">{item.name}</Text>
                    <Text className="text-xs text-zinc-400">
                      {item.unit} • {totalGrams}g total
                    </Text>
                  </View>
                </View>

                {item.uncertain && !item.suggestions?.length && (
                  <Text className="text-amber-300 mb-2">Check this dish before saving</Text>
                )}
                {item.estimate && <Text className="text-amber-300 mb-2">{item.estimate} · Check nutrition</Text>}
                {!!item.suggestions?.length && (
                  <View className="mb-4">
                    <Text className="text-zinc-400 text-xs mb-2">{item.uncertain ? 'Check this dish' : 'Swap dish'}</Text>
                    <View className="flex-row flex-wrap gap-2">
                      {item.suggestions.map(option => (
                        <Pressable key={option.name} accessibilityRole="button"
                          accessibilityLabel={`Replace ${item.name} with ${option.name}`}
                          disabled={saving || invalidGrams}
                          onPress={() => {
                            hapticSelection();
                            setItems(prev => prev.map(i => i.id === item.id ? replaceDetection(i, option) : i));
                          }}
                          className="rounded-full bg-zinc-800 px-3 py-3">
                          <Text className="text-green-300 text-sm">{option.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}
                {/* Unit Toggle Pill + Inline Stepper & Calories */}
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row bg-zinc-950 rounded-full p-1 border border-zinc-800">
                    <Pressable
                      onPress={() => mode !== 'serving' && toggleItemMode(item)}
                      className={`px-3 py-1 rounded-full ${mode === 'serving' ? 'bg-zinc-800' : ''}`}
                    >
                      <Text className={`text-xs font-medium capitalize ${mode === 'serving' ? 'text-white' : 'text-zinc-400'}`}>
                        {unitLabel}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => mode !== 'grams' && toggleItemMode(item)}
                      className={`px-3 py-1 rounded-full ${mode === 'grams' ? 'bg-zinc-800' : ''}`}
                    >
                      <Text className={`text-xs font-medium ${mode === 'grams' ? 'text-white' : 'text-zinc-400'}`}>
                        Grams (g)
                      </Text>
                    </Pressable>
                  </View>

                  {mode === 'serving' ? (
                    <View className="flex-row items-center gap-3">
                      <View className="flex-row items-center gap-2">
                        <Pressable
                          onPress={() => handleQuantityChange(item.id, item.quantity - 0.5)}
                          disabled={item.quantity <= 0.5}
                          accessibilityRole="button"
                          accessibilityLabel={`Decrease ${item.name} quantity`}
                          accessibilityState={{ disabled: item.quantity <= 0.5 }}
                          className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 items-center justify-center"
                        >
                          <Feather name="minus" size={14} color={item.quantity <= 0.5 ? '#52525b' : 'white'} />
                        </Pressable>
                        <Text style={TABULAR_NUMS} className="text-base font-bold text-green-400 min-w-[30px] text-center">
                          {Number(item.quantity.toFixed(4))}
                        </Text>
                        <Pressable
                          onPress={() => handleQuantityChange(item.id, item.quantity + 0.5)}
                          accessibilityRole="button"
                          accessibilityLabel={`Increase ${item.name} quantity`}
                          className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 items-center justify-center"
                        >
                          <Feather name="plus" size={14} color="white" />
                        </Pressable>
                      </View>
                      <Text style={TABULAR_NUMS} className="text-sm font-bold text-white min-w-[60px] text-right">
                        {item.calories} cal
                      </Text>
                    </View>
                  ) : (
                    <Text style={TABULAR_NUMS} className="text-sm font-bold text-white">
                      {item.calories} cal
                    </Text>
                  )}
                </View>

                {/* Direct Gram Input (when switched to Grams mode) */}
                {mode === 'grams' && (
                  <View className="mt-3 flex-row items-center gap-3">
                    <TextInput
                      value={gramInputs[item.id] ?? String(totalGrams)}
                      onChangeText={(txt) => handleGramChange(item.id, txt)}
                      keyboardType="decimal-pad"
                      placeholder="100"
                      placeholderTextColor="#52525b"
                      className="flex-1 bg-zinc-950 border border-zinc-700 rounded-2xl px-4 py-2 text-white font-bold text-base"
                      style={TABULAR_NUMS}
                    />
                    <Text className="text-sm text-zinc-400 font-medium">grams</Text>
                  </View>
                )}
              </Animated.View>
            );
          })}
        </View>

        {/* Add Another Item Button */}
        <Pressable
          disabled={invalidGrams}
          onPress={onAddItem}
          style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          className="w-full py-4 mb-4 border-2 border-dashed border-zinc-800 rounded-3xl items-center justify-center flex-row gap-2"
        >
          <Feather name="plus" size={18} color="#71717a" />
          <Text className="text-zinc-400 text-sm font-medium">Add another item</Text>
        </Pressable>
      </ScrollView>

      {/* Footer Action */}
      <View
        className="absolute bottom-0 left-0 right-0 p-6 pt-12 z-20"
        style={{
          paddingBottom: Math.max(insets.bottom, 24),
          backgroundColor: Platform.select({
            ios: 'transparent',
            android: 'rgba(0,0,0,0.85)',
          }),
        }}
      >
        <Pressable
          onPress={() => submit(items)}
          disabled={disabled}
          style={({ pressed }) => [
            {
              transform: [{ scale: pressed ? 0.98 : 1 }],
              shadowColor: '#22c55e',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: items.length === 0 ? 0 : 0.4,
              shadowRadius: 20,
              elevation: 8,
            },
          ]}
          className={`w-full py-4 rounded-full items-center justify-center ${
            disabled ? 'bg-zinc-900' : 'bg-green-500'
          }`}
        >
          <Text
            className={`text-lg font-bold ${
              disabled ? 'text-zinc-400' : 'text-black'
            }`}
          >
            {saving ? 'Saving…' : invalidGrams ? 'Enter a weight above 0 and up to 5000 g' : `Confirm Meal (${totalCalories} cal)`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
