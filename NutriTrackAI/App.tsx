import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  StatusBar,
  BackHandler,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { supabase, SessionProvider, useSession, isSupabaseConfigured } from './lib/supabase';
import { LoginView } from './components/LoginView';
import { SignUpView } from './components/SignUpView';
import { ForgotPasswordView } from './components/ForgotPasswordView';
import { CombinedOnboardingFlow } from './components/CombinedOnboardingFlow';
import type { OnboardingRawStats } from './components/CombinedOnboardingFlow';
import { DashboardView } from './components/DashboardView';
import { SearchFoodView } from './components/SearchFoodView';
import type { FoodItemData } from './components/SearchFoodView';
import { EditEntryView } from './components/EditEntryView';
import { CreateCustomFoodView } from './components/CreateCustomFoodView';
import { CameraView } from './components/CameraView';
import { ScanningView } from './components/ScanningView';
import { MultiItemConfirmView } from './components/MultiItemConfirmView';
import { FinalResultsView } from './components/FinalResultsView';
import { VoiceRecordView } from './components/VoiceRecordView';
import { ScanLabelView } from './components/ScanLabelView';
import { LabelResultView } from './components/LabelResultView';
import { HistoryView } from './components/HistoryView';
import { TrendsView } from './components/TrendsView';
import { BottomNav } from './components/BottomNav';
import { MealDetailView } from './components/MealDetailView';
import { DayDetailView } from './components/DayDetailView';
import { ProfileView } from './components/ProfileView';
import { ErrorToast } from './components/ErrorToast';
import type { ErrorToastRef } from './components/ErrorToast';
import { MedicalDisclaimerModal } from './components/MedicalDisclaimerModal';
import { syncMealPatterns, checkMealCache, clearMealCache } from './lib/mealCache';
import type { CachedMealPattern } from './lib/mealCache';
import type { FinalResultData } from './components/FinalResultsView';
import type { NutritionPlan } from './lib/nutritionCalc';
import { createUniqueFoodId, getFoodImage } from './lib/nutritionLookup';
import type { FoodItem } from './lib/nutritionLookup';
import type { LabelData, MealType } from './lib/types';
import { getLocalDateString, getLocalDayRangeUtc } from './lib/dateUtils';
import { invalidateMealQueries } from './lib/queryKeys';
import { hasAcceptedDisclaimer, setDisclaimerAccepted } from './lib/compliance';

// ─── Storage key helpers ──────────────────────────────────────────────────────

const LEGACY_ONBOARDING_KEY = 'onboarding_complete';
const getOnboardingKey = (userId: string) => `onboarding_complete:${userId}`;

type AuthScreen = 'login' | 'signup' | 'forgotPassword';
type LogFlow = 'camera' | 'voice' | 'label' | 'manual' | null;

type AppView =
  | 'dashboard'
  | 'search'
  | 'customFood'
  | 'editEntry'
  | 'camera'
  | 'scanning'
  | 'multiConfirm'
  | 'finalResults'
  | 'voice'
  | 'scanLabel'
  | 'labelResult'
  | 'history'
  | 'trends'
  | 'mealDetail'
  | 'dayDetail'
  | 'profile';

const queryClient = new QueryClient();

function parseServingWeightGrams(servingSize?: string): number {
  if (!servingSize) return 100;
  const match = servingSize.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams?|ml)\b/i);
  if (match) {
    const val = parseFloat(match[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return 100;
}

function foodItemDataToFoodItem(data: FoodItemData): FoodItem {
  const unitWeight = Math.max(1, parseFloat(data.servingSize) || 100);
  const calPer100 = parseFloat(data.calories) || 0;
  const caloriesPerUnit = Math.round((unitWeight / 100) * calPer100);

  return {
    id: createUniqueFoodId('manual'),
    name: data.name,
    image: getFoodImage(data.name),
    quantity: 1,
    calories: caloriesPerUnit,
    caloriesPerUnit,
    unit: data.unit === 'pieces' ? `1 piece (${unitWeight}g)` : `${unitWeight}g`,
    protein_per_100g: parseFloat(data.protein) || 0,
    carbs_per_100g: parseFloat(data.carbs) || 0,
    fat_per_100g: parseFloat(data.fat) || 0,
    calories_per_100g: calPer100,
    defaultWeight: unitWeight,
    food_source: data.source || 'custom',
  };
}

interface MealItemPayload {
  food_name: string;
  food_source: string;
  quantity: number;
  weight_g: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

interface LabelPayload {
  energy_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  sodium_mg: number;
  sugar_g: number;
  serving_size: string | null;
  raw_ocr_text: string | null;
}

/**
 * Atomic meal logger using `log_meal_with_items` RPC when available, with a
 * backwards-compatible client fallback that also recalculates `meals.total_*`.
 */
async function persistMeal(
  userId: string,
  mealTypeRaw: string,
  detectionSource: 'manual' | 'photo' | 'voice' | 'label',
  items: MealItemPayload[],
  labelPayload: LabelPayload | null = null,
): Promise<void> {
  const mealType = mealTypeRaw.toLowerCase();
  const nowIso = new Date().toISOString();
  const { startIso, endIso } = getLocalDayRangeUtc(getLocalDateString());

  const { error: rpcError } = await supabase.rpc('log_meal_with_items', {
    p_meal_type: mealType,
    p_logged_at: nowIso,
    p_day_start: startIso,
    p_day_end: endIso,
    p_detection_source: detectionSource,
    p_items: items as any,
    p_label: labelPayload as any,
  });

  if (!rpcError) return;

  // Fall back only when the RPC hasn't been deployed yet on the target Supabase project.
  if (rpcError.code !== 'PGRST202') {
    throw rpcError;
  }

  let { data: meal, error: mealError } = await supabase
    .from('meals')
    .select('id')
    .eq('user_id', userId)
    .gte('logged_at', startIso)
    .lte('logged_at', endIso)
    .eq('meal_type', mealType)
    .order('logged_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (mealError && mealError.code !== 'PGRST116') throw mealError;

  if (!meal) {
    const { data: newMeal, error: insertMealErr } = await supabase
      .from('meals')
      .insert({
        user_id: userId,
        logged_at: nowIso,
        meal_type: mealType,
        detection_source: detectionSource,
      })
      .select('id')
      .single();
    if (insertMealErr) throw insertMealErr;
    meal = newMeal;
  }

  const insertedItemsPayload = items.map((i) => ({ ...i, meal_id: meal!.id }));
  const { data: insertedItems, error: itemsErr } = await supabase
    .from('meal_items')
    .insert(insertedItemsPayload)
    .select('id');
  if (itemsErr) throw itemsErr;

  if (labelPayload && insertedItems && insertedItems[0]) {
    const { error: lnErr } = await supabase.from('label_nutrients').insert({
      meal_item_id: insertedItems[0].id,
      ...labelPayload,
    });
    if (lnErr) throw lnErr;
  }

  // Recompute and store meals.total_* so History/DayDetail/MealDetail/Profile stay accurate.
  const { data: allItems } = await supabase
    .from('meal_items')
    .select('calories, protein_g, carbs_g, fat_g')
    .eq('meal_id', meal.id);

  if (allItems) {
    const totals = allItems.reduce(
      (acc, curr) => {
        acc.cal += Number(curr.calories || 0);
        acc.p += Number(curr.protein_g || 0);
        acc.c += Number(curr.carbs_g || 0);
        acc.f += Number(curr.fat_g || 0);
        return acc;
      },
      { cal: 0, p: 0, c: 0, f: 0 },
    );

    await supabase
      .from('meals')
      .update({
        total_calories: Math.round(totals.cal),
        total_protein_g: Math.round(totals.p * 10) / 10,
        total_carbs_g: Math.round(totals.c * 10) / 10,
        total_fat_g: Math.round(totals.f * 10) / 10,
      })
      .eq('id', meal.id);
  }
}

// ─── Main App Shell (inside providers) ────────────────────────────────────────

function AppShell() {
  const { session, user, loading } = useSession();
  const [authScreen, setAuthScreen] = useState<AuthScreen>('login');
  const toastRef = useRef<ErrorToastRef>(null);

  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean | null>(null);
  const [disclaimerAccepted, setDisclaimerAcceptedState] = useState<boolean | null>(null);

  // Flow & cache state
  const [currentFlow, setCurrentFlow] = useState<LogFlow>(null);
  const [isAddingToMultiConfirm, setIsAddingToMultiConfirm] = useState(false);
  const [currentCacheMatch, setCurrentCacheMatch] = useState<CachedMealPattern | null>(null);

  // History flow state
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Navigation state
  const [currentView, setCurrentView] = useState<AppView>('dashboard');
  const [activeTab, setActiveTab] = useState<string>('home');
  const [selectedFood, setSelectedFood] = useState<FoodItemData | null>(null);

  // Photo / voice / multi-confirm state
  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);
  const [detectedFoods, setDetectedFoods] = useState<FoodItem[]>([]);
  const [detectedMealType, setDetectedMealType] = useState<MealType>('snack');
  const [finalResultData, setFinalResultData] = useState<FinalResultData | null>(null);

  // Label scan flow state
  const [scannedLabelData, setScannedLabelData] = useState<LabelData | null>(null);
  const [labelScanSource, setLabelScanSource] = useState<'openfoodfacts' | 'ocr'>('openfoodfacts');

  // ── Resolve onboarding & medical disclaimer per user ──────────────────────
  useEffect(() => {
    if (!user) {
      setHasCompletedOnboarding(null);
      setDisclaimerAcceptedState(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const onboardingKey = getOnboardingKey(user.id);
      const [flag, accepted] = await Promise.all([
        AsyncStorage.getItem(onboardingKey),
        hasAcceptedDisclaimer(user.id),
      ]);

      if (cancelled) return;
      setDisclaimerAcceptedState(accepted);

      if (flag === 'true') {
        setHasCompletedOnboarding(true);
        syncMealPatterns(user.id).catch(() => {});
        return;
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('calorie_goal')
        .eq('id', user.id)
        .maybeSingle();

      if (cancelled) return;
      if (error) {
        console.warn('[App] Could not fetch profile onboarding status:', error.message);
      }

      const done = data?.calorie_goal != null;
      if (done) {
        await AsyncStorage.setItem(onboardingKey, 'true');
        syncMealPatterns(user.id).catch(() => {});
      }
      setHasCompletedOnboarding(done);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const navigateBack = useCallback((): boolean => {
    switch (currentView) {
      case 'dashboard':
        return false; // Let OS exit app from root home tab
      case 'history':
      case 'trends':
      case 'profile':
        setCurrentView('dashboard');
        setActiveTab('home');
        return true;
      case 'search':
        if (isAddingToMultiConfirm) {
          setIsAddingToMultiConfirm(false);
          setCurrentView('multiConfirm');
        } else {
          setCurrentView('dashboard');
        }
        return true;
      case 'customFood':
        setCurrentView('search');
        return true;
      case 'editEntry':
        setSelectedFood(null);
        setCurrentView('search');
        return true;
      case 'camera':
      case 'voice':
      case 'scanLabel':
      case 'scanning':
        setCurrentView('dashboard');
        return true;
      case 'multiConfirm':
        if (currentFlow === 'camera') setCurrentView('camera');
        else if (currentFlow === 'voice') setCurrentView('voice');
        else if (currentFlow === 'manual') setCurrentView('search');
        else setCurrentView('dashboard');
        return true;
      case 'labelResult':
        setScannedLabelData(null);
        setCapturedImageUri(null);
        setCurrentView('scanLabel');
        return true;
      case 'finalResults':
        if (currentFlow === 'camera' || currentFlow === 'voice' || currentFlow === 'manual') {
          setCurrentView('multiConfirm');
        } else if (currentFlow === 'label') {
          setCurrentView('labelResult');
        } else {
          setCurrentView('dashboard');
        }
        return true;
      case 'mealDetail':
        setCurrentView('history');
        setActiveTab('history');
        return true;
      case 'dayDetail':
        setCurrentView('history');
        setActiveTab('history');
        return true;
      default:
        setCurrentView('dashboard');
        setActiveTab('home');
        return true;
    }
  }, [currentView, currentFlow, isAddingToMultiConfirm]);

  // ── Android hardware back button ──────────────────────────────────────────
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!session) {
        if (authScreen !== 'login') {
          setAuthScreen('login');
          return true;
        }
        return false;
      }
      return navigateBack();
    });
    return () => sub.remove();
  }, [session, authScreen, navigateBack]);

  // ── Onboarding complete handler (upsert + error handling) ─────────────────
  const handleOnboardingComplete = async (
    plan: NutritionPlan,
    rawStats: OnboardingRawStats,
  ) => {
    if (!user) return;

    try {
      const { error } = await supabase
        .from('profiles')
        .upsert(
          {
            id:               user.id,
            name:             rawStats.name || null,
            calorie_goal:     plan.goalCalories,
            protein_goal_g:   plan.protein,
            carbs_goal_g:     plan.carbs,
            fat_goal_g:       plan.fat,
            bmr:              plan.bmr,
            tdee:             plan.tdee,
            weight_kg:        rawStats.weight_kg,
            height_cm:        rawStats.height_cm,
            age:              rawStats.age,
            gender:           rawStats.gender,
            activity_level:   rawStats.activity_level,
            goal:             plan.goal,
            target_weight_kg: plan.targetWeight ?? null,
            goal_weeks:       plan.inputWeeks ?? null,
          },
          { onConflict: 'id' },
        );

      if (error) throw error;

      await AsyncStorage.setItem(getOnboardingKey(user.id), 'true');
      setHasCompletedOnboarding(true);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      syncMealPatterns(user.id).catch(() => {});
    } catch (err: any) {
      console.error('[App] Failed to save onboarding profile:', err);
      toastRef.current?.show(
        err?.message || 'Could not save your profile. Please try again.',
        () => handleOnboardingComplete(plan, rawStats),
      );
    }
  };

  // ── Manual food logging handler (search → editEntry flow) ─────────────────
  const handleLogFood = async (entry: {
    foodData: FoodItemData;
    quantity: number;
    mealType: string;
    totalWeightProcessed: number;
    calculatedCalories: number;
    calculatedProtein: number;
    calculatedCarbs: number;
    calculatedFat: number;
  }) => {
    if (!user) return;

    try {
      await persistMeal(user.id, entry.mealType, 'manual', [
        {
          food_name: entry.foodData.name,
          food_source: entry.foodData.source || 'custom',
          quantity: entry.quantity,
          weight_g: entry.totalWeightProcessed,
          calories: entry.calculatedCalories,
          protein_g: entry.calculatedProtein,
          carbs_g: entry.calculatedCarbs,
          fat_g: entry.calculatedFat,
        },
      ]);

      await invalidateMealQueries(queryClient);
      syncMealPatterns(user.id).catch(() => {});
      setCurrentView('dashboard');
      setActiveTab('home');
      setSelectedFood(null);
      setCurrentFlow(null);
    } catch (err: any) {
      console.error('Error logging food:', err);
      toastRef.current?.show(
        err?.message || 'Failed to save meal',
        () => handleLogFood(entry),
      );
    }
  };

  // ── Photo / voice / multi-select confirmation handler ─────────────────────
  const handleConfirmMeal = async (confirmedItems: FoodItem[]) => {
    if (!user || confirmedItems.length === 0) return;

    try {
      const mealType = detectedMealType || 'snack';
      const source: 'photo' | 'voice' | 'manual' =
        currentFlow === 'voice'
          ? 'voice'
          : currentFlow === 'manual'
          ? 'manual'
          : 'photo';

      const payload: MealItemPayload[] = confirmedItems.map((item) => {
        const sw = item.defaultWeight * item.quantity;
        return {
          food_name: item.name,
          food_source: item.food_source ?? 'ai_generated',
          quantity: item.quantity,
          weight_g: Math.round(sw * 10) / 10,
          calories: item.calories,
          protein_g: Math.round((sw / 100) * item.protein_per_100g * 10) / 10,
          carbs_g: Math.round((sw / 100) * item.carbs_per_100g * 10) / 10,
          fat_g: Math.round((sw / 100) * item.fat_per_100g * 10) / 10,
        };
      });

      await persistMeal(user.id, mealType, source, payload);
      await invalidateMealQueries(queryClient);

      const totalCalories = confirmedItems.reduce((s, i) => s + i.calories, 0);
      const totalProtein = Math.round(payload.reduce((s, i) => s + i.protein_g, 0));
      const totalCarbs = Math.round(payload.reduce((s, i) => s + i.carbs_g, 0));
      const totalFat = Math.round(payload.reduce((s, i) => s + i.fat_g, 0));

      const mealLabel = mealType.charAt(0).toUpperCase() + mealType.slice(1);
      const now = new Date();
      const timeStr = `Today, ${now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })}`;

      setFinalResultData({
        name: confirmedItems.length === 1 ? confirmedItems[0].name : `${confirmedItems.length} items`,
        mealType: mealLabel,
        timestamp: timeStr,
        image: capturedImageUri || confirmedItems[0]?.image || '',
        calories: totalCalories,
        macros: {
          protein: { label: 'Protein', value: totalProtein, unit: 'g', color: 'bg-green-500' },
          carbs: { label: 'Carbs', value: totalCarbs, unit: 'g', color: 'bg-yellow-500' },
          fat: { label: 'Fat', value: totalFat, unit: 'g', color: 'bg-blue-500' },
        },
        ingredients: confirmedItems.map((i) => ({
          name: i.name,
          amount: `${Math.round(i.defaultWeight * i.quantity)}g`,
        })),
      });
      setCurrentView('finalResults');

      syncMealPatterns(user.id).catch(() => {});
    } catch (err: any) {
      console.error('Error saving meal:', err);
      toastRef.current?.show(
        err?.message || 'Failed to save meal',
        () => handleConfirmMeal(confirmedItems),
      );
    }
  };

  // ── Handle confirm label result (atomic RPC + raw_ocr_text + productName) ─
  const handleConfirmLabel = async (data: LabelData, servings: number) => {
    if (!user) return;
    try {
      const getNum = (str: string) => {
        const n = parseFloat(str);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };
      const baseWeight = parseServingWeightGrams(data.servingSize);
      const totalWeight = Math.round(baseWeight * servings * 10) / 10;
      const totalCal = Math.round(getNum(data.calories) * servings);
      const totalP = Math.round(getNum(data.protein) * servings * 10) / 10;
      const totalC = Math.round(getNum(data.carbs) * servings * 10) / 10;
      const totalF = Math.round(getNum(data.fat) * servings * 10) / 10;
      const productName = (data.productName || '').trim() || 'Packaged Food';
      const mealType = (data.mealType || 'snack').toLowerCase() as MealType;

      await persistMeal(
        user.id,
        mealType,
        'label',
        [
          {
            food_name: productName,
            food_source: labelScanSource === 'ocr' ? 'ocr_label' : 'openfoodfacts',
            quantity: servings,
            weight_g: totalWeight,
            calories: totalCal,
            protein_g: totalP,
            carbs_g: totalC,
            fat_g: totalF,
          },
        ],
        {
          serving_size: data.servingSize || null,
          energy_kcal: getNum(data.calories),
          protein_g: getNum(data.protein),
          carbs_g: getNum(data.carbs),
          fat_g: getNum(data.fat),
          sodium_mg: getNum(data.sodium),
          sugar_g: getNum(data.sugar),
          raw_ocr_text: data.rawOcrText || null,
        },
      );

      await invalidateMealQueries(queryClient);

      const now = new Date();
      const timeStr = `Today, ${now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
      const mealLabel = mealType.charAt(0).toUpperCase() + mealType.slice(1);

      setFinalResultData({
        name: productName,
        mealType: mealLabel,
        timestamp: timeStr,
        image: capturedImageUri || '',
        calories: totalCal,
        macros: {
          protein: { label: 'Protein', value: Math.round(totalP), unit: 'g', color: 'bg-green-500' },
          carbs: { label: 'Carbs', value: Math.round(totalC), unit: 'g', color: 'bg-yellow-500' },
          fat: { label: 'Fat', value: Math.round(totalF), unit: 'g', color: 'bg-blue-500' },
        },
        ingredients: [{ name: productName, amount: `${servings} serving(s) • ${totalWeight}g` }],
      });
      setCurrentFlow('label');
      setCurrentView('finalResults');

      syncMealPatterns(user.id).catch(() => {});
    } catch (err: any) {
      console.error('[handleConfirmLabel] Error:', err);
      toastRef.current?.show(err?.message || 'Failed to log packaged food');
      throw err;
    }
  };

  // ── Full logout & per-user storage cleanup ────────────────────────────────
  const handleLogout = async () => {
    const uid = user?.id;
    try {
      await supabase.auth.signOut();
    } finally {
      queryClient.clear();
      await clearMealCache(uid);
      await AsyncStorage.removeItem(LEGACY_ONBOARDING_KEY);
      if (uid) {
        await AsyncStorage.removeItem(getOnboardingKey(uid));
      }
      setCurrentView('dashboard');
      setActiveTab('home');
      setCurrentFlow(null);
      setIsAddingToMultiConfirm(false);
      setDetectedFoods([]);
      setCapturedImageUri(null);
      setScannedLabelData(null);
      setSelectedFood(null);
      setCurrentCacheMatch(null);
    }
  };

  // ── Missing .env configuration guard ──────────────────────────────────────
  if (!isSupabaseConfigured) {
    return (
      <View className="flex-1 bg-black items-center justify-center px-8">
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <Text className="text-white text-xl font-bold mb-3 text-center">
          Supabase Not Configured
        </Text>
        <Text className="text-zinc-400 text-sm text-center leading-6">
          Copy NutriTrackAI/.env.example to NutriTrackAI/.env and set
          EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY before launching.
        </Text>
      </View>
    );
  }

  // ── Loading ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <ActivityIndicator size="large" color="#22c55e" />
        <Text style={{ color: '#3f3f46', fontSize: 13, marginTop: 16 }}>NutriTrack AI</Text>
      </View>
    );
  }

  // ── Not authenticated ─────────────────────────────────────────────────────
  if (!session) {
    return (
      <>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        {authScreen === 'login' && (
          <LoginView
            onSignUp={() => setAuthScreen('signup')}
            onForgotPassword={() => setAuthScreen('forgotPassword')}
          />
        )}
        {authScreen === 'signup' && (
          <SignUpView
            onLogin={() => setAuthScreen('login')}
            onBack={() => setAuthScreen('login')}
          />
        )}
        {authScreen === 'forgotPassword' && (
          <ForgotPasswordView onBack={() => setAuthScreen('login')} />
        )}
        <ErrorToast ref={toastRef} />
      </>
    );
  }

  // ── Resolving onboarding ──────────────────────────────────────────────────
  if (hasCompletedOnboarding === null || disclaimerAccepted === null) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <ActivityIndicator size="large" color="#22c55e" />
      </View>
    );
  }

  // ── Onboarding ────────────────────────────────────────────────────────────
  if (!hasCompletedOnboarding) {
    return (
      <>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <CombinedOnboardingFlow onComplete={handleOnboardingComplete} />
        <ErrorToast ref={toastRef} />
      </>
    );
  }

  // ── Main App Views ────────────────────────────────────────────────────────
  return (
    <>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      <MedicalDisclaimerModal
        visible={!disclaimerAccepted}
        onAccept={async () => {
          if (user) {
            await setDisclaimerAccepted(user.id);
          }
          setDisclaimerAcceptedState(true);
        }}
      />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {/* ── Dashboard ─────────────────────────────────────────────────── */}
        {currentView === 'dashboard' && (
          <DashboardView
            onOpenSearch={() => {
              setIsAddingToMultiConfirm(false);
              setCurrentFlow('manual');
              setCurrentView('search');
            }}
            onOpenCam={() => {
              setCurrentFlow('camera');
              setCurrentView('camera');
            }}
            onOpenVoice={() => {
              setCurrentFlow('voice');
              setCurrentView('voice');
            }}
            onOpenScanLabel={() => {
              setCurrentFlow('label');
              setCurrentView('scanLabel');
            }}
            onOpenHistory={() => {
              setCurrentView('history');
              setActiveTab('history');
            }}
            onOpenProfile={() => {
              setCurrentView('profile');
              setActiveTab('profile');
            }}
            onOpenDayDetail={(date) => {
              setSelectedDate(date);
              setCurrentView('dayDetail');
            }}
            onOpenMealDetail={(id) => {
              setSelectedMealId(id);
              setCurrentView('mealDetail');
            }}
          />
        )}

        {/* ── Manual search flow ────────────────────────────────────────── */}
        {currentView === 'search' && (
          <SearchFoodView
            onBack={() => {
              if (isAddingToMultiConfirm) {
                setIsAddingToMultiConfirm(false);
                setCurrentView('multiConfirm');
              } else {
                setCurrentView('dashboard');
              }
            }}
            onSelect={(data) => {
              if (data.length === 0) return;

              if (isAddingToMultiConfirm) {
                const appended = data.map(foodItemDataToFoodItem);
                setDetectedFoods((prev) => [...prev, ...appended]);
                setCurrentCacheMatch(null);
                setIsAddingToMultiConfirm(false);
                setCurrentView('multiConfirm');
                return;
              }

              if (data.length > 1) {
                setDetectedFoods(data.map(foodItemDataToFoodItem));
                setCurrentCacheMatch(null);
                setCurrentFlow('manual');
                setCurrentView('multiConfirm');
                return;
              }

              setSelectedFood(data[0]);
              setCurrentFlow('manual');
              setCurrentView('editEntry');
            }}
            onCustomFood={() => setCurrentView('customFood')}
          />
        )}

        {currentView === 'customFood' && (
          <CreateCustomFoodView
            onBack={() => setCurrentView('search')}
            onComplete={(food) => {
              if (isAddingToMultiConfirm) {
                setDetectedFoods((prev) => [...prev, foodItemDataToFoodItem(food)]);
                setIsAddingToMultiConfirm(false);
                setCurrentView('multiConfirm');
              } else {
                setSelectedFood(food);
                setCurrentFlow('manual');
                setCurrentView('editEntry');
              }
            }}
          />
        )}

        {currentView === 'editEntry' && selectedFood && (
          <EditEntryView
            initialData={selectedFood}
            onBack={() => {
              setSelectedFood(null);
              setCurrentView('search');
            }}
            onAddIngredient={() => setCurrentView('search')}
            onConfirm={handleLogFood}
          />
        )}

        {/* ── Photo flow ────────────────────────────────────────────────── */}
        {currentView === 'camera' && (
          <CameraView
            onClose={() => setCurrentView('dashboard')}
            onCapture={(uri) => {
              setCapturedImageUri(uri);
              setCurrentFlow('camera');
              setCurrentView('scanning');
            }}
          />
        )}

        {currentView === 'scanning' && capturedImageUri && (
          <ScanningView
            capturedImage={capturedImageUri}
            onClose={() => {
              setCapturedImageUri(null);
              setCurrentView('dashboard');
            }}
            onComplete={async (foods, mealType) => {
              setDetectedFoods(foods);
              setDetectedMealType((mealType?.toLowerCase() as MealType) || 'snack');
              setCurrentFlow('camera');
              const match = user ? await checkMealCache(user.id, foods) : null;
              setCurrentCacheMatch(match);
              setCurrentView('multiConfirm');
            }}
            onTimeout={() => {
              setCapturedImageUri(null);
              setCurrentFlow('manual');
              setCurrentView('search');
            }}
            onManualFallback={() => {
              setCapturedImageUri(null);
              setCurrentFlow('manual');
              setCurrentView('search');
            }}
          />
        )}

        {currentView === 'multiConfirm' && (
          <MultiItemConfirmView
            initialItems={detectedFoods}
            capturedImage={capturedImageUri ?? undefined}
            cacheMatch={currentCacheMatch}
            onBack={() => {
              if (currentFlow === 'camera') setCurrentView('camera');
              else if (currentFlow === 'voice') setCurrentView('voice');
              else if (currentFlow === 'manual') setCurrentView('search');
              else setCurrentView('dashboard');
            }}
            onConfirm={handleConfirmMeal}
            onAddItem={() => {
              setIsAddingToMultiConfirm(true);
              setCurrentView('search');
            }}
          />
        )}

        {currentView === 'finalResults' && finalResultData && (
          <FinalResultsView
            data={finalResultData}
            onBack={() => {
              if (currentFlow === 'camera' || currentFlow === 'voice' || currentFlow === 'manual') {
                setCurrentView('multiConfirm');
              } else if (currentFlow === 'label') {
                setCurrentView('labelResult');
              } else {
                setCurrentView('dashboard');
              }
            }}
            onDone={() => {
              setCapturedImageUri(null);
              setDetectedFoods([]);
              setFinalResultData(null);
              setCurrentCacheMatch(null);
              setCurrentFlow(null);
              setCurrentView('dashboard');
              setActiveTab('home');
            }}
          />
        )}

        {currentView === 'voice' && (
          <VoiceRecordView
            onClose={() => setCurrentView('dashboard')}
            onComplete={async (foods, mealType) => {
              setDetectedFoods(foods);
              setDetectedMealType((mealType?.toLowerCase() as MealType) || 'snack');
              setCurrentFlow('voice');
              const match = user ? await checkMealCache(user.id, foods) : null;
              setCurrentCacheMatch(match);
              setCurrentView('multiConfirm');
            }}
          />
        )}

        {/* ── Scan Label Flow ───────────────────────────────────────────── */}
        {currentView === 'scanLabel' && (
          <ScanLabelView
            onClose={() => setCurrentView('dashboard')}
            onComplete={(data, source, uri) => {
              setScannedLabelData(data);
              setLabelScanSource(source);
              setCapturedImageUri(uri || null);
              setCurrentFlow('label');
              setCurrentView('labelResult');
            }}
          />
        )}

        {currentView === 'labelResult' && scannedLabelData && (
          <LabelResultView
            initialData={scannedLabelData}
            capturedImage={capturedImageUri ?? undefined}
            onBack={() => {
              setScannedLabelData(null);
              setCapturedImageUri(null);
              setCurrentView('scanLabel');
            }}
            onConfirm={handleConfirmLabel}
          />
        )}

        {currentView === 'trends' && (
          <TrendsView
            onLogMeal={() => {
              setCurrentFlow('manual');
              setCurrentView('search');
            }}
          />
        )}

        {currentView === 'history' && (
          <HistoryView
            onBack={() => {
              setCurrentView('dashboard');
              setActiveTab('home');
            }}
            onLogMeal={() => {
              setCurrentFlow('manual');
              setCurrentView('search');
            }}
            onOpenMealDetail={(id: string) => {
              setSelectedMealId(id);
              setCurrentView('mealDetail');
            }}
            onOpenDayDetail={(date: string) => {
              setSelectedDate(date);
              setCurrentView('dayDetail');
            }}
          />
        )}

        {currentView === 'mealDetail' && selectedMealId && (
          <MealDetailView
            mealId={selectedMealId}
            onBack={() => {
              setCurrentView('history');
              setActiveTab('history');
            }}
          />
        )}

        {currentView === 'dayDetail' && selectedDate && (
          <DayDetailView
            initialDate={selectedDate}
            onBack={() => {
              setCurrentView('history');
              setActiveTab('history');
            }}
            onOpenMealDetail={(id: string) => {
              setSelectedMealId(id);
              setCurrentView('mealDetail');
            }}
          />
        )}

        {currentView === 'profile' && (
          <ProfileView
            onBack={() => {
              setCurrentView('dashboard');
              setActiveTab('home');
            }}
            onLogout={handleLogout}
          />
        )}

        {['dashboard', 'history', 'trends', 'profile'].includes(currentView) && (
          <BottomNav
            activeTab={activeTab}
            setActiveTab={(tab) => {
              setActiveTab(tab);
              if (tab === 'home') setCurrentView('dashboard');
              else if (tab === 'history') setCurrentView('history');
              else if (tab === 'trends') setCurrentView('trends');
              else if (tab === 'profile') setCurrentView('profile');
            }}
          />
        )}
      </View>
      <ErrorToast ref={toastRef} />
    </>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <SafeAreaProvider>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <AppShell />
          </GestureHandlerRootView>
        </SafeAreaProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
