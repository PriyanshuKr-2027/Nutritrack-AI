import { localMealType } from './lib/dateUtils';
import { PasswordRecovery, usePasswordRecovery } from './components/PasswordRecovery';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, View, Text, ActivityIndicator, StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

import { supabase, SessionProvider, useSession, isSupabaseConfigured } from './lib/supabase';
import {
  queryClient,
  asyncStoragePersister,
  clearPersistedQueryCache,
} from './lib/queryPersistence';
import { clearOfflineQueue, type QueuedMealItem } from './lib/offlineQueue';
import { useAppNavigation } from './lib/useAppNavigation';
import { useMealLogger } from './lib/useMealLogger';
import {
  scheduleRemindersFromPrefs,
  subscribeNotificationResponses,
} from './lib/notifications';
import type { YesterdayMealGroup } from './lib/favorites';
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
import { ErrorBoundary } from './components/ErrorBoundary';
import { MedicalDisclaimerModal } from './components/MedicalDisclaimerModal';
import { syncMealPatterns, checkMealCache, clearMealCache } from './lib/mealCache';
import type { NutritionPlan } from './lib/nutritionCalc';
import { consumedGrams, createUniqueFoodId, getFoodImage } from './lib/nutritionLookup';
import type { FoodItem } from './lib/nutritionLookup';
import type { LabelData, MealType } from './lib/types';
import { hasAcceptedDisclaimer, setDisclaimerAccepted } from './lib/compliance';

const LEGACY_ONBOARDING_KEY = 'onboarding_complete';
const getOnboardingKey = (userId: string) => `onboarding_complete_v2:${userId}`;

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
  const unitLabel =
    data.unit && data.unit !== 'g'
      ? `1 ${data.unit} (${unitWeight}g)`
      : `${unitWeight}g`;

  return {
    id: createUniqueFoodId('manual'),
    name: data.name,
    image: getFoodImage(data.name),
    quantity: 1,
    calories: caloriesPerUnit,
    caloriesPerUnit,
    unit: unitLabel,
    servingUnit: data.unit || 'g',
    protein_per_100g: parseFloat(data.protein) || 0,
    carbs_per_100g: parseFloat(data.carbs) || 0,
    fat_per_100g: parseFloat(data.fat) || 0,
    fiber_per_100g: parseFloat(data.fiber) || 0,
    calories_per_100g: calPer100,
    defaultWeight: unitWeight,
    food_source: data.source || 'custom',
  };
}

function AppShell() {
  const recovery = usePasswordRecovery();
  const { session, user, loading } = useSession();
  const toastRef = useRef<ErrorToastRef>(null);

  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean | null>(null);
  const [disclaimerAccepted, setDisclaimerAcceptedState] = useState<boolean | null>(null);

  const nav = useAppNavigation(!!session);

  const notifyMessage = useCallback((msg: string) => {
    toastRef.current?.show(msg);
  }, []);

  const logger = useMealLogger(user?.id, notifyMessage);

  // Sync notifications & tap deep links for authenticated sessions
  useEffect(() => {
    if (!user?.id) return;
    let active = true;

    AsyncStorage.getItem(`user_prefs:${user.id}`)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.notificationSettings) {
          scheduleRemindersFromPrefs(parsed.notificationSettings, false).catch(() => {});
        }
      })
      .catch(() => {});

    const unsub = subscribeNotificationResponses((screen) => {
      if (screen === 'camera') {
        nav.setCurrentFlow('camera');
        nav.setCurrentView('camera');
      } else if (screen === 'search') {
        nav.setCurrentFlow('manual');
        nav.setCurrentView('search');
      } else if (screen === 'trends') {
        nav.setActiveTab('trends');
        nav.setCurrentView('trends');
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [user?.id, nav.setActiveTab, nav.setCurrentFlow, nav.setCurrentView]);

  // Resolve onboarding & medical disclaimer per user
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
        .select('onboarding_completed')
        .eq('id', user.id)
        .maybeSingle();

      if (cancelled) return;
      if (error) {
        console.warn('[App] Could not fetch profile onboarding status:', error.message);
      }

      const done = data?.onboarding_completed === true;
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

  const handleOnboardingComplete = async (
    plan: NutritionPlan,
    rawStats: OnboardingRawStats,
  ) => {
    if (!user) return;
    try {
      const { error } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          name: rawStats.name || null,
          onboarding_completed: true,
          calorie_goal: plan.goalCalories,
          protein_goal_g: plan.protein,
          carbs_goal_g: plan.carbs,
          fat_goal_g: plan.fat,
          bmr: plan.bmr,
          tdee: plan.tdee,
          weight_kg: rawStats.weight_kg,
          height_cm: rawStats.height_cm,
          age: rawStats.age,
          gender: rawStats.gender,
          activity_level: rawStats.activity_level,
          goal: plan.goal,
          target_weight_kg: plan.targetWeight ?? null,
          goal_weeks: plan.inputWeeks ?? null,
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

  const handleCopyYesterdayMeal = useCallback(
    (meal: YesterdayMealGroup) => {
      nav.setDetectedFoods(meal.items);
      nav.setDetectedMealType((meal.mealType?.toLowerCase() as MealType) || 'snack');
      nav.setCurrentCacheMatch(null);
      nav.setCapturedImageUri(null);
      nav.setCurrentFlow('manual');
      nav.setCurrentView('multiConfirm');
    },
    [nav],
  );

  const handleLogFood = async (entry: {
    foodData: FoodItemData;
    quantity: number;
    mealType: string;
    totalWeightProcessed: number;
    calculatedCalories: number;
    calculatedProtein: number;
    calculatedCarbs: number;
    calculatedFat: number;
    calculatedFiber?: number;
  }) => {
    if (!user) return;
    try {
      const { queued } = await logger.persistMealWithOfflineFallback(entry.mealType, 'manual', [
        {
          food_name: entry.foodData.name,
          food_source: entry.foodData.source || 'custom',
          quantity: entry.quantity,
          weight_g: entry.totalWeightProcessed,
          calories: entry.calculatedCalories,
          protein_g: entry.calculatedProtein,
          carbs_g: entry.calculatedCarbs,
          fat_g: entry.calculatedFat,
          fiber_g: entry.calculatedFiber ?? 0,
        },
      ]);

      if (queued) {
        toastRef.current?.show('Saved on device. Check pending meals on the dashboard.');
      } else {
        syncMealPatterns(user.id).catch(() => {});
      }

      nav.setCurrentView('dashboard');
      nav.setActiveTab('home');
      nav.setSelectedFood(null);
      nav.setCurrentFlow(null);
    } catch (err: any) {
      console.error('Error logging food:', err);
      toastRef.current?.show(err?.message || 'Failed to save meal');
    }
  };

  const handleConfirmMeal = async (confirmedItems: FoodItem[]) => {
    if (!user || confirmedItems.length === 0) return;
    try {
      const mealType = nav.detectedMealType || 'snack';
      const source: 'photo' | 'voice' | 'manual' =
        nav.currentFlow === 'voice'
          ? 'voice'
          : nav.currentFlow === 'manual'
          ? 'manual'
          : 'photo';

      const payload: QueuedMealItem[] = confirmedItems.map((item) => {
        const sw = consumedGrams(item);
        return {
          detected: item.detected,
          provider: item.provider,
          candidate: item.estimate === 'AI estimate' || item.food_source === 'openfoodfacts' ? {
            calories_per_100g: item.calories_per_100g, protein_per_100g: item.protein_per_100g,
            carbs_per_100g: item.carbs_per_100g, fat_per_100g: item.fat_per_100g,
            fiber_per_100g: item.fiber_per_100g ?? 0,
          } : undefined,
          food_name: item.name,
          food_source: item.food_source ?? 'ai_generated',
          quantity: item.quantity,
          weight_g: sw,
          sugar_g: item.sugar_per_100g == null ? null : sw / 100 * item.sugar_per_100g,
          sodium_mg: item.sodium_mg_per_100g == null ? null : sw / 100 * item.sodium_mg_per_100g,
          calories: item.calories,
          protein_g: Math.round((sw / 100) * item.protein_per_100g * 10) / 10,
          carbs_g: Math.round((sw / 100) * item.carbs_per_100g * 10) / 10,
          fat_g: Math.round((sw / 100) * item.fat_per_100g * 10) / 10,
          fiber_g: Math.round((sw / 100) * (item.fiber_per_100g || 0) * 10) / 10,
        };
      });

      const { queued } = await logger.persistMealWithOfflineFallback(mealType, source, payload);
      if (queued) {
        toastRef.current?.show('Saved on device. Check pending meals on the dashboard.');
      } else {
        syncMealPatterns(user.id).catch(() => {});
      }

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

      nav.setFinalResultData({
        name: confirmedItems.length === 1 ? confirmedItems[0].name : `${confirmedItems.length} items`,
        mealType: mealLabel,
        timestamp: timeStr,
        image: nav.capturedImageUri || confirmedItems[0]?.image || '',
        calories: totalCalories,
        macros: {
          protein: { label: 'Protein', value: totalProtein, unit: 'g', color: 'bg-cyan-400' },
          carbs: { label: 'Carbs', value: totalCarbs, unit: 'g', color: 'bg-yellow-500' },
          fat: { label: 'Fat', value: totalFat, unit: 'g', color: 'bg-blue-500' },
        },
        ingredients: confirmedItems.map((i) => ({
          name: i.name,
          amount: `${consumedGrams(i)}g`,
        })),
      });
      nav.setCurrentView('finalResults');
    } catch (err: any) {
      console.error('Error saving meal:', err);
      toastRef.current?.show(err?.message || 'Failed to save meal');
    }
  };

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
      const totalSugar = Math.round(getNum(data.sugar) * servings * 10) / 10;
      const totalSodium = Math.round(getNum(data.sodium) * servings * 10) / 10;
      const productName = (data.productName || '').trim() || 'Packaged Food';
      const mealType = (data.mealType || 'snack').toLowerCase() as MealType;

      const { queued } = await logger.persistMealWithOfflineFallback(
        mealType,
        'label',
        [
          {
            food_name: productName,
            food_source: nav.labelScanSource === 'ocr' ? 'ocr_label' : 'openfoodfacts',
            quantity: servings,
            weight_g: totalWeight,
            calories: totalCal,
            protein_g: totalP,
            carbs_g: totalC,
            fat_g: totalF,
            fiber_g: 0,
            sugar_g: totalSugar,
            sodium_mg: totalSodium,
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

      if (queued) {
        toastRef.current?.show('Saved on device. Check pending meals on the dashboard.');
      } else {
        syncMealPatterns(user.id).catch(() => {});
      }

      const now = new Date();
      const timeStr = `Today, ${now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
      const mealLabel = mealType.charAt(0).toUpperCase() + mealType.slice(1);

      nav.setFinalResultData({
        name: productName,
        mealType: mealLabel,
        timestamp: timeStr,
        image: nav.capturedImageUri || '',
        calories: totalCal,
        macros: {
          protein: { label: 'Protein', value: Math.round(totalP), unit: 'g', color: 'bg-cyan-400' },
          carbs: { label: 'Carbs', value: Math.round(totalC), unit: 'g', color: 'bg-yellow-500' },
          fat: { label: 'Fat', value: Math.round(totalF), unit: 'g', color: 'bg-blue-500' },
        },
        ingredients: [{ name: productName, amount: `${servings} serving(s) • ${totalWeight}g` }],
      });
      nav.setCurrentFlow('label');
      nav.setCurrentView('finalResults');
    } catch (err: any) {
      console.error('[handleConfirmLabel] Error:', err);
      toastRef.current?.show(err?.message || 'Failed to log packaged food');
      throw err;
    }
  };

  const handleLogout = async (deleted = false) => {
    if (!deleted) {
      try {
        const pending = await logger.refreshPendingCount();
        if (pending.length) {
          const message = `${pending.length} pending meal(s) will stay on this device for your next sign-in.`;
          if (Platform.OS === 'web') {
            if (window.confirm(`${message} Log out?`)) await finishLogout();
            return;
          }
          Alert.alert('Pending meals', message, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sync now', onPress: logger.reviewPendingMeals },
            { text: 'Log out', onPress: () => finishLogout() },
          ]);
          return;
        }
      } catch {
        toastRef.current?.show('Could not check pending meals. Local meals will be retained.');
      }
    }
    await finishLogout(deleted);
  };

  const finishLogout = async (deleted = false) => {
    const uid = user?.id;
    try {
      await supabase.auth.signOut();
    } finally {
      await clearPersistedQueryCache();
      await clearMealCache(uid);
      if (deleted && uid) await clearOfflineQueue(uid);
      await scheduleRemindersFromPrefs({
        dailyReminders: false,
        mealAlerts: false,
        goalUpdates: false,
      }).catch(() => {});
      await AsyncStorage.removeItem(LEGACY_ONBOARDING_KEY);
      if (uid) {
        await AsyncStorage.removeItem(getOnboardingKey(uid));
      }
      nav.resetToDashboard();
      nav.setSelectedFood(null);
      nav.setScannedLabelData(null);
    }
  };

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

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <ActivityIndicator size="large" color="#22c55e" />
        <Text style={{ color: '#a1a1aa', fontSize: 13, marginTop: 16 }}>NutriTrack AI</Text>
      </View>
    );
  }

  if (recovery.state) return <PasswordRecovery {...recovery} />;

  if (!session) {
    return (
      <>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        {nav.authScreen === 'login' && (
          <LoginView
            onSignUp={() => nav.setAuthScreen('signup')}
            onForgotPassword={() => nav.setAuthScreen('forgotPassword')}
          />
        )}
        {nav.authScreen === 'signup' && (
          <SignUpView
            onLogin={() => nav.setAuthScreen('login')}
            onBack={() => nav.setAuthScreen('login')}
          />
        )}
        {nav.authScreen === 'forgotPassword' && (
          <ForgotPasswordView onBack={() => nav.setAuthScreen('login')} />
        )}
        <ErrorToast ref={toastRef} />
      </>
    );
  }

  if (hasCompletedOnboarding === null || disclaimerAccepted === null) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <ActivityIndicator size="large" color="#22c55e" />
      </View>
    );
  }

  if (!hasCompletedOnboarding) {
    return (
      <>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <CombinedOnboardingFlow onComplete={handleOnboardingComplete} />
        <ErrorToast ref={toastRef} />
      </>
    );
  }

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
        {nav.currentView === 'dashboard' && (
          <DashboardView
            pendingOfflineCount={logger.pendingCount}
            onSyncPending={logger.reviewPendingMeals}
            onCopyYesterdayMeal={handleCopyYesterdayMeal}
            onOpenSearch={() => {
              nav.setIsAddingToMultiConfirm(false);
              nav.setReplaceTargetId(null);
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
            onOpenCam={() => {
              nav.setCurrentFlow('camera');
              nav.setCurrentView('camera');
            }}
            onOpenVoice={() => {
              nav.setCurrentFlow('voice');
              nav.setCurrentView('voice');
            }}
            onOpenScanLabel={() => {
              nav.setCurrentFlow('label');
              nav.setCurrentView('scanLabel');
            }}
            onOpenHistory={() => {
              nav.setCurrentView('history');
              nav.setActiveTab('history');
            }}
            onOpenProfile={() => {
              nav.setCurrentView('profile');
              nav.setActiveTab('profile');
            }}
            onOpenDayDetail={(date) => nav.openDayDetail(date, 'dashboard')}
            onOpenMealDetail={(id) => nav.openMealDetail(id, 'dashboard')}
          />
        )}

        {nav.currentView === 'search' && (
          <SearchFoodView
            titleOverride={nav.replaceTargetId ? 'Replace food' : undefined}
            singleSelectOnly={!!nav.replaceTargetId}
            onCopyYesterdayMeal={handleCopyYesterdayMeal}
            onBack={() => {
              if (nav.isAddingToMultiConfirm || nav.replaceTargetId) {
                nav.setIsAddingToMultiConfirm(false);
                nav.setReplaceTargetId(null);
                nav.setCurrentView('multiConfirm');
              } else {
                nav.setCurrentView('dashboard');
              }
            }}
            onSelect={(data) => {
              if (data.length === 0) return;

              if (nav.replaceTargetId) {
                const replacement = foodItemDataToFoodItem(data[0]);
                const targetId = nav.replaceTargetId;
                nav.setDetectedFoods((prev) =>
                  prev.map((item) => (item.id === targetId ? { ...replacement, detected: item.detected, provider: item.provider } : item)),
                );
                nav.setReplaceTargetId(null);
                nav.setCurrentCacheMatch(null);
                nav.setCurrentView('multiConfirm');
                return;
              }

              if (nav.isAddingToMultiConfirm) {
                const appended = data.map(foodItemDataToFoodItem);
                nav.setDetectedFoods((prev) => [...prev, ...appended]);
                nav.setCurrentCacheMatch(null);
                nav.setIsAddingToMultiConfirm(false);
                nav.setCurrentView('multiConfirm');
                return;
              }

              if (data.length > 1) {
                nav.setDetectedFoods(data.map(foodItemDataToFoodItem));
                nav.setDetectedMealType(localMealType());
                nav.setCurrentCacheMatch(null);
                nav.setCurrentFlow('manual');
                nav.setCurrentView('multiConfirm');
                return;
              }

              nav.setSelectedFood(data[0]);
              nav.setCurrentFlow('manual');
              nav.setCurrentView('editEntry');
            }}
            onCustomFood={() => nav.setCurrentView('customFood')}
          />
        )}

        {nav.currentView === 'customFood' && (
          <CreateCustomFoodView
            onBack={() => nav.setCurrentView('search')}
            onComplete={(food) => {
              const converted = foodItemDataToFoodItem(food);
              if (nav.replaceTargetId) {
                const targetId = nav.replaceTargetId;
                nav.setDetectedFoods((prev) =>
                  prev.map((item) => (item.id === targetId ? { ...converted, detected: item.detected, provider: item.provider } : item)),
                );
                nav.setReplaceTargetId(null);
                nav.setCurrentView('multiConfirm');
              } else if (nav.isAddingToMultiConfirm) {
                nav.setDetectedFoods((prev) => [...prev, converted]);
                nav.setIsAddingToMultiConfirm(false);
                nav.setCurrentView('multiConfirm');
              } else {
                nav.setSelectedFood(food);
                nav.setCurrentFlow('manual');
                nav.setCurrentView('editEntry');
              }
            }}
          />
        )}

        {nav.currentView === 'editEntry' && nav.selectedFood && (
          <EditEntryView
            initialData={nav.selectedFood}
            onBack={() => {
              nav.setSelectedFood(null);
              nav.setCurrentView('search');
            }}
            onAddIngredient={() => nav.setCurrentView('search')}
            onConfirm={handleLogFood}
          />
        )}

        {nav.currentView === 'camera' && (
          <CameraView
            onClose={() => nav.setCurrentView('dashboard')}
            onCapture={(uri) => {
              nav.setCapturedImageUri(uri);
              nav.setCurrentFlow('camera');
              nav.setCurrentView('scanning');
            }}
            onSwitchToLabel={() => {
              nav.setCurrentFlow('label');
              nav.setCurrentView('scanLabel');
            }}
          />
        )}

        {nav.currentView === 'scanning' && nav.capturedImageUri && (
          <ScanningView
            capturedImage={nav.capturedImageUri}
            onClose={() => {
              nav.setCapturedImageUri(null);
              nav.setCurrentView('dashboard');
            }}
            onComplete={async (foods, review) => {
              nav.setPhotoReview(review);
              nav.setDetectedFoods(foods);
              nav.setDetectedMealType(localMealType());
              nav.setCurrentFlow('camera');
              const match = user ? await checkMealCache(user.id, foods) : null;
              nav.setCurrentCacheMatch(match);
              nav.setCurrentView('multiConfirm');
            }}
            onManualFallback={() => {
              nav.setCapturedImageUri(null);
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
          />
        )}

        {nav.currentView === 'multiConfirm' && (
          <MultiItemConfirmView
            review={nav.currentFlow === 'camera' ? nav.photoReview : undefined}
            mealType={nav.detectedMealType}
            onMealTypeChange={nav.setDetectedMealType}
            items={nav.detectedFoods}
            setItems={nav.setDetectedFoods}
            onDismissCache={() => nav.setCurrentCacheMatch(null)}
            capturedImage={nav.capturedImageUri ?? undefined}
            cacheMatch={nav.currentCacheMatch}
            onBack={() => {
              if (nav.currentFlow === 'camera') nav.setCurrentView('camera');
              else if (nav.currentFlow === 'voice') nav.setCurrentView('voice');
              else if (nav.currentFlow === 'manual') nav.setCurrentView('search');
              else nav.setCurrentView('dashboard');
            }}
            onConfirm={handleConfirmMeal}
            onAddItem={() => {
              nav.setReplaceTargetId(null);
              nav.setIsAddingToMultiConfirm(true);
              nav.setCurrentView('search');
            }}
            onReplaceItem={(itemId) => {
              nav.setIsAddingToMultiConfirm(false);
              nav.setReplaceTargetId(itemId);
              nav.setCurrentView('search');
            }}
          />
        )}

        {nav.currentView === 'finalResults' && nav.finalResultData && (
          <FinalResultsView
            data={nav.finalResultData}
            onBack={nav.resetToDashboard}
            onDone={nav.resetToDashboard}
          />
        )}

        {nav.currentView === 'voice' && (
          <VoiceRecordView
            onClose={() => nav.setCurrentView('dashboard')}
            onManualFallback={() => {
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
            onComplete={async (foods) => {
              nav.setDetectedFoods(foods);
              nav.setDetectedMealType(localMealType());
              nav.setCurrentFlow('voice');
              const match = user ? await checkMealCache(user.id, foods) : null;
              nav.setCurrentCacheMatch(match);
              nav.setCurrentView('multiConfirm');
            }}
          />
        )}

        {nav.currentView === 'scanLabel' && (
          <ScanLabelView
            onClose={() => nav.setCurrentView('dashboard')}
            onSearchFallback={() => {
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
            onComplete={(data, source, uri) => {
              nav.setScannedLabelData(data);
              nav.setLabelScanSource(source);
              nav.setCapturedImageUri(uri || null);
              nav.setCurrentFlow('label');
              nav.setCurrentView('labelResult');
            }}
          />
        )}

        {nav.currentView === 'labelResult' && nav.scannedLabelData && (
          <LabelResultView
            initialData={nav.scannedLabelData}
            capturedImage={nav.capturedImageUri ?? undefined}
            onBack={() => {
              nav.setScannedLabelData(null);
              nav.setCapturedImageUri(null);
              nav.setCurrentView('scanLabel');
            }}
            onConfirm={handleConfirmLabel}
          />
        )}

        {nav.currentView === 'trends' && (
          <TrendsView
            onLogMeal={() => {
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
          />
        )}

        {nav.currentView === 'history' && (
          <HistoryView
            onBack={() => {
              nav.setCurrentView('dashboard');
              nav.setActiveTab('home');
            }}
            onLogMeal={() => {
              nav.setCurrentFlow('manual');
              nav.setCurrentView('search');
            }}
            onOpenMealDetail={(id: string) => nav.openMealDetail(id, 'history')}
            onOpenDayDetail={(date: string) => nav.openDayDetail(date, 'history')}
          />
        )}

        {nav.currentView === 'mealDetail' && nav.selectedMealId && (
          <MealDetailView
            mealId={nav.selectedMealId}
            onBack={nav.navigateBack}
          />
        )}

        {nav.currentView === 'dayDetail' && nav.selectedDate && (
          <DayDetailView
            initialDate={nav.selectedDate}
            onBack={nav.navigateBack}
            onOpenMealDetail={(id: string) => nav.openMealDetail(id, 'dayDetail')}
          />
        )}

        {nav.currentView === 'profile' && (
          <ProfileView
            onBack={() => {
              nav.setCurrentView('dashboard');
              nav.setActiveTab('home');
            }}
            onLogout={handleLogout}
          />
        )}

        {['dashboard', 'history', 'trends', 'profile'].includes(nav.currentView) && (
          <BottomNav
            activeTab={nav.activeTab}
            setActiveTab={(tab) => {
              nav.setActiveTab(tab);
              if (tab === 'home') nav.setCurrentView('dashboard');
              else if (tab === 'history') nav.setCurrentView('history');
              else if (tab === 'trends') nav.setCurrentView('trends');
              else if (tab === 'profile') nav.setCurrentView('profile');
            }}
          />
        )}
      </View>
      <ErrorToast ref={toastRef} />
    </>
  );
}

export default function App() {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister: asyncStoragePersister }}
    >
      <SessionProvider>
        <SafeAreaProvider>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <ErrorBoundary>
              <AppShell />
            </ErrorBoundary>
          </GestureHandlerRootView>
        </SafeAreaProvider>
      </SessionProvider>
    </PersistQueryClientProvider>
  );
}
