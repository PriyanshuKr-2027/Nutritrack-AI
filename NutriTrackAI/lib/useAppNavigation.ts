// lib/useAppNavigation.ts
// Navigation, flow state, replacement target, and Android BackHandler hook.

import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import type { FoodItemData } from '../components/SearchFoodView';
import type { FinalResultData } from '../components/FinalResultsView';
import type { CachedMealPattern } from './mealCache';
import type { FoodItem } from './nutritionLookup';
import type { LabelData, MealType } from './types';

export type AuthScreen = 'login' | 'signup' | 'forgotPassword';
export type LogFlow = 'camera' | 'voice' | 'label' | 'manual' | null;

export type AppView =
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

export function useAppNavigation(hasSession: boolean) {
  const [authScreen, setAuthScreen] = useState<AuthScreen>('login');
  const [currentFlow, setCurrentFlow] = useState<LogFlow>(null);
  const [isAddingToMultiConfirm, setIsAddingToMultiConfirm] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [currentCacheMatch, setCurrentCacheMatch] = useState<CachedMealPattern | null>(null);

  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [currentView, setCurrentView] = useState<AppView>('dashboard');
  const [activeTab, setActiveTab] = useState<string>('home');
  const [selectedFood, setSelectedFood] = useState<FoodItemData | null>(null);

  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);
  const [detectedFoods, setDetectedFoods] = useState<FoodItem[]>([]);
  const [detectedMealType, setDetectedMealType] = useState<MealType>('snack');
  const [finalResultData, setFinalResultData] = useState<FinalResultData | null>(null);

  const [scannedLabelData, setScannedLabelData] = useState<LabelData | null>(null);
  const [labelScanSource, setLabelScanSource] = useState<'openfoodfacts' | 'ocr'>('openfoodfacts');

  const navigateBack = useCallback((): boolean => {
    switch (currentView) {
      case 'dashboard':
        return false;
      case 'history':
      case 'trends':
      case 'profile':
        setCurrentView('dashboard');
        setActiveTab('home');
        return true;
      case 'search':
        if (isAddingToMultiConfirm || replaceTargetId) {
          setIsAddingToMultiConfirm(false);
          setReplaceTargetId(null);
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
      case 'dayDetail':
        setCurrentView('history');
        setActiveTab('history');
        return true;
      default:
        setCurrentView('dashboard');
        setActiveTab('home');
        return true;
    }
  }, [currentView, currentFlow, isAddingToMultiConfirm, replaceTargetId]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!hasSession) {
        if (authScreen !== 'login') {
          setAuthScreen('login');
          return true;
        }
        return false;
      }
      return navigateBack();
    });
    return () => sub.remove();
  }, [hasSession, authScreen, navigateBack]);

  const resetToDashboard = useCallback(() => {
    setCapturedImageUri(null);
    setDetectedFoods([]);
    setFinalResultData(null);
    setCurrentCacheMatch(null);
    setIsAddingToMultiConfirm(false);
    setReplaceTargetId(null);
    setCurrentFlow(null);
    setCurrentView('dashboard');
    setActiveTab('home');
  }, []);

  return {
    authScreen,
    setAuthScreen,
    currentFlow,
    setCurrentFlow,
    isAddingToMultiConfirm,
    setIsAddingToMultiConfirm,
    replaceTargetId,
    setReplaceTargetId,
    currentCacheMatch,
    setCurrentCacheMatch,
    selectedMealId,
    setSelectedMealId,
    selectedDate,
    setSelectedDate,
    currentView,
    setCurrentView,
    activeTab,
    setActiveTab,
    selectedFood,
    setSelectedFood,
    capturedImageUri,
    setCapturedImageUri,
    detectedFoods,
    setDetectedFoods,
    detectedMealType,
    setDetectedMealType,
    finalResultData,
    setFinalResultData,
    scannedLabelData,
    setScannedLabelData,
    labelScanSource,
    setLabelScanSource,
    navigateBack,
    resetToDashboard,
  };
}
